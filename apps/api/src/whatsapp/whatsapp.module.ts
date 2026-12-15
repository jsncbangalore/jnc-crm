import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { WhatsAppController } from './whatsapp.controller';
import { WhatsAppService } from './whatsapp.service';

@Module({ imports: [PrismaModule, AuthModule, AuditModule], controllers: [WhatsAppController], providers: [WhatsAppService], exports: [WhatsAppService] })
export class WhatsAppModule {}
