import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { validateUploadedFile } from '../common/file-validator';
import { ProjectsService, SEE_ALL, hasRole } from './projects.service';

export const MAX_FILE = 10 * 1024 * 1024;
const MAX_FILES = 300;
const MIME: Record<string, string> = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
const fields = { id: true, name: true, mimeType: true, byteSize: true, contentId: true, createdById: true, createdByName: true, createdAt: true };

@Injectable()
export class ProjectFilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
  ) {}

  async list(id: string, user: ScopedUser) {
    await this.projects.find(id, user);
    const files = await this.prisma.projectFile.findMany({ where: { projectId: id, contentId: null }, select: fields, orderBy: { createdAt: 'desc' } });
    const all = hasRole(user, SEE_ALL);
    return files.map((f) => ({ ...f, canRemove: all || f.createdById === user.id }));
  }

  async add(id: string, file: Express.Multer.File | undefined, contentId: string | undefined, user: ScopedUser) {
    const project = await this.projects.find(id, user);
    this.projects.open(project);
    if (!file) throw new BadRequestException('Choose a file.');
    validateUploadedFile(file, 'purchase_document', MAX_FILE);
    if ((await this.prisma.projectFile.count({ where: { projectId: id } })) >= MAX_FILES) throw new BadRequestException(`A project can have ${MAX_FILES} files at most. Delete some first.`);
    const content = contentId ? await this.prisma.contentItem.findFirst({ where: { id: contentId, projectId: id } }) : null;
    if (contentId && !content) throw new BadRequestException('This content is no longer there.');
    // Browsers send the name as latin1
    const name = path.basename(Buffer.from(file.originalname, 'latin1').toString('utf8')).replace(/[\u0000-\u001f<>"]/g, '').slice(0, 200) || 'File';
    const saved = await this.prisma.projectFile.create({
      data: {
        projectId: id, contentId: content?.id || null, name, mimeType: MIME[path.extname(file.originalname).toLowerCase()] || 'application/octet-stream', byteSize: file.buffer.length, data: file.buffer,
        createdById: user.id, createdByName: (user as any).name || user.employeeCode || null,
      },
      select: fields,
    });
    if (content?.status === 'approved') await this.askAgain(content.id);
    return saved;
  }

  /** The customer approved other pictures */
  private askAgain(contentId: string) {
    return this.prisma.contentItem.update({ where: { id: contentId }, data: { status: 'approval', customerNote: null, answeredBy: null, answeredAt: null } });
  }

  async open(id: string, fileId: string, user: ScopedUser) {
    await this.projects.find(id, user);
    const file = await this.prisma.projectFile.findFirst({ where: { id: fileId, projectId: id } });
    if (!file) throw new NotFoundException('This file is not there any more.');
    return file;
  }

  async remove(id: string, fileId: string, user: ScopedUser) {
    const project = await this.projects.find(id, user);
    this.projects.open(project);
    const file = await this.prisma.projectFile.findFirst({ where: { id: fileId, projectId: id }, select: { id: true, name: true, createdById: true, content: { select: { id: true, status: true } } } });
    if (!file) throw new NotFoundException('This file is not there any more.');
    // Pictures of a post belong to whoever works on the post
    if (!file.content && file.createdById !== user.id && !hasRole(user, SEE_ALL)) throw new ForbiddenException('Only the person who added this file, or a manager, can delete it.');
    await this.prisma.projectFile.delete({ where: { id: fileId } });
    if (file.content?.status === 'approved') await this.askAgain(file.content.id);
    await this.projects.log(user, 'PROJECT_FILE_REMOVED', id, null, { name: project.name, file: file.name });
    return { success: true };
  }
}
