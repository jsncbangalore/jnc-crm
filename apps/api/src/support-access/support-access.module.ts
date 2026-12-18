import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { InsideController, SupportAccessController } from './support-access.controller';
import { SupportAccessService } from './support-access.service';

@Module({ imports: [PrismaModule, AuthModule], controllers: [SupportAccessController, InsideController], providers: [SupportAccessService], exports: [SupportAccessService] })
export class SupportAccessModule {}
