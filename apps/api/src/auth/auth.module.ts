/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Module, forwardRef } from '@nestjs/common';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { PlatformAuthController } from './platform-auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { RolesGuard } from './roles.guard';
import { ScopingService } from './scoping.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { SignupController } from './signup.controller';
import { SignupService } from './signup.service';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({
      secret: process.env.JWT_SECRET,
      signOptions: { expiresIn: (process.env.JWT_EXPIRATION || '1d') as JwtSignOptions['expiresIn'] },
    }),
    forwardRef(() => NotificationsModule),
  ],
  controllers: [AuthController, PlatformAuthController, SignupController],
  providers: [AuthService, JwtStrategy, RolesGuard, ScopingService, SignupService],
  exports: [AuthService, JwtStrategy, RolesGuard, ScopingService, PassportModule, JwtModule],
})
export class AuthModule {}
