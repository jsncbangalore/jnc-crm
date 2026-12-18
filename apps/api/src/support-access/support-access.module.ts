import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { SupportAccessController } from './support-access.controller';

@Module({ imports: [PrismaModule, AuthModule], controllers: [SupportAccessController] })
export class SupportAccessModule {}
