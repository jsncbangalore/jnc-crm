import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { RememberController } from './remember.controller';

@Module({ imports: [PrismaModule, AuthModule], controllers: [RememberController] })
export class RememberModule {}
