import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { SupportAccessModule } from '../support-access/support-access.module';
import { AccessRequestsController, PlatformAccessRequestsController } from './access-requests.controller';

@Module({ imports: [PrismaModule, AuthModule, SupportAccessModule], controllers: [AccessRequestsController, PlatformAccessRequestsController] })
export class AccessRequestsModule {}
