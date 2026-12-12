/** How other parts of the CRM point at a project: documents by id, bills and stock by its name. */
import { BadRequestException } from '@nestjs/common';

/** Names older forms use when stock is for no project in particular */
const GENERAL = new Set(['', '-', 'general', 'general inventory', 'general project', 'general stock', 'general catalog', 'several projects']);
export const isGeneralProject = (name?: string | null) => GENERAL.has(String(name ?? '').trim().toLowerCase());

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** "Metro Hub", "Metro-Hub" and "metrohub" look alike */
export const looseName = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export async function findProjectByName(db: any, tenantId: string, name: string): Promise<any | null> {
  // "insensitive" treats _ and % as wildcards, so the match is checked again here
  const near: any[] = await db.project.findMany({ where: { tenantId, name: { equals: name.trim(), mode: 'insensitive' } } });
  return near.find((p) => sameName(p.name, name)) || null;
}

/**
 * The project's own spelling of a name given on a bill or stock form. A new name becomes a project, so nothing
 * is left that only exists as text.
 */
export async function projectNameFor(db: any, tenantId: string, raw: string | null | undefined, userId?: string | null): Promise<string> {
  const name = String(raw ?? '').trim();
  if (isGeneralProject(name)) return name;
  const found = await findProjectByName(db, tenantId, name);
  if (found) return found.name;
  await db.project.createMany({ data: [{ tenantId, name, status: 'active', createdById: userId || null }], skipDuplicates: true });
  return name;
}

/** The project id sent with a lead, quotation, order or invoice. undefined = not sent, '' = take the project off. */
export async function checkProjectId(db: any, tenantId: string, id: string | null | undefined): Promise<string | null | undefined> {
  if (id === undefined) return undefined;
  if (!id) return null;
  const found = await db.project.findFirst({ where: { id, tenantId }, select: { id: true } });
  if (!found) throw new BadRequestException('The chosen project was not found. Refresh the page and choose it again.');
  return found.id;
}
