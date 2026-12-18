import {
  BadRequestException,
  Controller,
  Post,
  Get,
  Delete,
  Body,
  Req,
  Res,
  UsePipes,
  UseGuards,
  ValidationPipe,
  ForbiddenException,
  UnauthorizedException,
  ConflictException,
  HttpCode,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '@nestjs/passport';
import { AuthService, formatAuthUser } from './auth.service';
import {
  PlatformLoginDto,
  RefreshTokenDto,
  VerifyTwoFactorDto,
  SendTwoFactorEmailDto,
  SetupTwoFactorDto,
  EnableTwoFactorDto,
  SendSetupEmailCodeDto,
  VerifySetupEmailCodeDto,
} from './dto/login.dto';
import { Response, Request } from 'express';
import { isAllowedOrigin } from '../common/cors-config';
import { CurrentUser } from './current-user.decorator';
import { Public, AuthOnly } from './page-access.decorator';
import {
  AUTH_COOKIE_PATH,
  PLATFORM_AUTH_COOKIE_PATH,
  REFRESH_COOKIE_NAME,
  PLATFORM_REFRESH_COOKIE_NAME,
  PLATFORM_SESSION_ACTIVE_COOKIE_NAME,
  TRUSTED_DEVICE_COOKIE_NAME,
  getRefreshCookieOptions,
  getClearRefreshCookieOptions,
  getSessionIndicatorCookieOptions,
  getClearSessionIndicatorCookieOptions,
  isSecureCookie,
} from '../common/cookie.util';
import { PlatformAuditService, maskEmail } from '../platform/platform-audit.service';

function enforceCsrf(req: Request) {
  const xRequestedWith = req.headers['x-requested-with'];
  if (!xRequestedWith || xRequestedWith !== 'XMLHttpRequest') {
    throw new ForbiddenException('CSRF validation failed: Missing or invalid X-Requested-With header.');
  }

  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin, process.env.FRONTEND_URL)) {
    throw new ForbiddenException(`CSRF validation failed: Origin '${origin}' is not permitted.`);
  }
}

@Controller('platform-auth')
@AuthOnly()
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
export class PlatformAuthController {
  private readonly logger = new Logger(PlatformAuthController.name);

  constructor(
    private authService: AuthService,
    private auditService: PlatformAuditService,
  ) {}

  /** Platform super-admin only — rate limit: 10 attempts / 15 min in production & staging (relaxed in dev/test) */
  @Throttle({ default: { limit: (process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging') ? 10 : 100, ttl: 900000 } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  @Public()
  async login(
    @Body() dto: PlatformLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      const ip = req.ip || req.socket?.remoteAddress;
      const userAgent = req.headers['user-agent'] as string | undefined;
      const trustedDeviceToken = (req as any).cookies?.[TRUSTED_DEVICE_COOKIE_NAME] || (req.headers['x-trusted-device'] as string | undefined);
      // Platform super-admins NEVER get keepSignedIn (enforced false)
      const result: any = await this.authService.platformLogin({ ...dto, keepSignedIn: false }, ip, userAgent, trustedDeviceToken);

      if (result && result.refreshToken) {
        res.cookie(PLATFORM_REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions(PLATFORM_AUTH_COOKIE_PATH, false, req));
        res.cookie(PLATFORM_SESSION_ACTIVE_COOKIE_NAME, '1', getSessionIndicatorCookieOptions(false, req));
      }
      const code = result?.requires2FA ? 'REQUIRES_2FA' : 'LOGIN_SUCCESS';
      this.logger.log(`[AUTH] POST /platform-auth/login - status: 200, code: ${code}`);

      await this.auditService.recordLog(null, {
        actor: {
          id: result?.user?.id,
          name: result?.user?.name,
          email: dto.email,
          role: 'platform_super_admin',
        },
        action: 'PLATFORM_LOGIN_SUCCESS',
        targetType: 'PlatformAuth',
        targetId: result?.user?.id,
        summary: `Platform super admin signed in successfully (${maskEmail(dto.email)})`,
        details: { requires2FA: Boolean(result?.requires2FA) },
        outcome: 'success',
        ipAddress: ip,
        userAgent,
      }).catch(() => {});

      return result;
    } catch (err: any) {
      const status = err?.status || err?.getStatus?.() || 401;
      const reasonCode = err?.response?.code || err?.response?.message || err?.message || 'LOGIN_FAILED';
      this.logger.warn(`[AUTH] POST /platform-auth/login - status: ${status}, code: ${reasonCode}`);

      await this.auditService.recordLog(null, {
        actor: {
          name: maskEmail(dto.email),
          email: dto.email,
          role: 'platform_super_admin',
        },
        action: 'PLATFORM_LOGIN_FAILED',
        targetType: 'PlatformAuth',
        summary: `Platform super admin sign in failed for ${maskEmail(dto.email)}`,
        details: { reason: reasonCode, statusCode: status },
        outcome: 'failed',
        ipAddress: req.ip || req.socket?.remoteAddress,
        userAgent: req.headers['user-agent'] as string | undefined,
      }).catch(() => {});

      throw err;
    }
  }

  /** Platform 2FA Verification — single-use ticket */
  @Throttle({ default: { limit: 15, ttl: 900000 } })
  @HttpCode(HttpStatus.OK)
  @Post('verify-2fa')
  @Public()
  async verifyTwoFactor(
    @Body() dto: VerifyTwoFactorDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ip = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers['user-agent'] as string | undefined;
    const result: any = await this.authService.verifyTwoFactor(dto, ip, userAgent);

    if (result && result.refreshToken) {
      res.cookie(PLATFORM_REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions(PLATFORM_AUTH_COOKIE_PATH, false, req));
      res.cookie(PLATFORM_SESSION_ACTIVE_COOKIE_NAME, '1', getSessionIndicatorCookieOptions(false, req));
    }
    if (result && result.trustedDeviceCookie) {
      res.cookie(
        result.trustedDeviceCookie.name,
        result.trustedDeviceCookie.value,
        result.trustedDeviceCookie.options,
      );
      delete result.trustedDeviceCookie;
    }

    if (result && result.user) {
      await this.auditService.recordLog(null, {
        actor: {
          id: result.user.id,
          name: result.user.name,
          email: result.user.email,
          role: 'platform_super_admin',
        },
        action: 'PLATFORM_2FA_VERIFY',
        targetType: 'PlatformAuth',
        targetId: result.user.id,
        summary: `Platform 2FA verification successful for ${result.user.name || 'admin'}`,
        details: { method: 'totp' },
        outcome: 'success',
        ipAddress: ip,
        userAgent,
      }).catch(() => {});
    }

    return result;
  }

  /** Platform 2FA email code resend (for normal users; rejects for admins) */
  @Throttle({ default: { limit: 10, ttl: 900000 } })
  @HttpCode(HttpStatus.OK)
  @Post('send-2fa-email')
  @Public()
  async sendTwoFactorEmail(
    @Body() dto: SendTwoFactorEmailDto,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers['user-agent'] as string | undefined;
    const res = await this.authService.sendTwoFactorEmail(dto.loginTicket, ip, userAgent);

    await this.auditService.recordLog(null, {
      action: 'PLATFORM_2FA_CODE_SENT',
      targetType: 'PlatformAuth',
      summary: 'Platform 2FA email verification code dispatched',
      outcome: 'success',
      ipAddress: ip,
      userAgent,
    }).catch(() => {});

    return res;
  }

  private async resolvePlatformSetupContext(req: Request, dto?: any) {
    let currentUser = (req as any).user;
    if (!currentUser) {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7).trim();
        currentUser = await this.authService.validateAccessToken(token).catch(() => null);
      }
    }
    const setupToken = (req.headers['x-setup-token'] as string) || dto?.setupToken;
    return this.authService.resolveSetupContext(currentUser, setupToken, 'platform');
  }

  /** Platform 2FA Status */
  @Get('2fa/status')
  @Public()
  async getTwoFactorStatus(@Req() req: Request) {
    const authContext = await this.resolvePlatformSetupContext(req);
    return this.authService.getTwoFactorStatus(authContext.userId);
  }

  /** Platform Forced 2FA Setup: send 6-digit email code */
  @HttpCode(HttpStatus.OK)
  @Post('2fa/setup/send-email-code')
  @Public()
  async sendSetupEmailCode(@Body() dto: SendSetupEmailCodeDto, @Req() req: Request) {
    const setupToken = (req.headers['x-setup-token'] as string) || dto?.setupToken;
    const ip = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers['user-agent'] as string | undefined;
    const res = await this.authService.sendForcedSetupEmailOtp(setupToken, ip, userAgent);

    await this.auditService.recordLog(null, {
      action: 'PLATFORM_2FA_SETUP_INITIATED',
      targetType: 'PlatformAuth',
      summary: 'Platform 2FA setup email OTP code dispatched',
      outcome: 'success',
      ipAddress: ip,
      userAgent,
    }).catch(() => {});

    return res;
  }

  /** Platform Forced 2FA Setup: verify 6-digit email code before showing QR */
  @HttpCode(HttpStatus.OK)
  @Post('2fa/setup/verify-email-code')
  @Public()
  async verifySetupEmailCode(@Body() dto: VerifySetupEmailCodeDto, @Req() req: Request) {
    const setupToken = (req.headers['x-setup-token'] as string) || dto?.setupToken;
    const ip = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers['user-agent'] as string | undefined;
    return this.authService.verifyForcedSetupEmailOtp(setupToken, dto.code, ip, userAgent);
  }

  /** Platform 2FA Setup: generates TOTP secret and otpauth URI */
  @HttpCode(HttpStatus.OK)
  @Post('2fa/setup')
  @Public()
  async setupTwoFactor(@Body() dto: SetupTwoFactorDto, @Req() req: Request) {
    const authContext = await this.resolvePlatformSetupContext(req, dto);
    return this.authService.setupTwoFactor(
      authContext.userId,
      dto?.currentPassword || dto?.password,
      authContext.isSetupToken,
      authContext.emailVerified,
    );
  }

  /** Platform 2FA Enable: verifies code, enables TOTP, and issues 10 backup codes once */
  @HttpCode(HttpStatus.OK)
  @Post('2fa/enable')
  @Public()
  async enableTwoFactor(
    @Body() dto: EnableTwoFactorDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const authContext = await this.resolvePlatformSetupContext(req, dto);
    const ip = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers['user-agent'] as string | undefined;
    const result: any = await this.authService.enableTwoFactor(
      authContext.userId,
      dto.code,
      ip,
      userAgent,
      authContext.jti,
      dto.trustDevice,
    );

    if (result && result.refreshToken) {
      res.cookie(PLATFORM_REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions(PLATFORM_AUTH_COOKIE_PATH, false, req));
      res.cookie(PLATFORM_SESSION_ACTIVE_COOKIE_NAME, '1', getSessionIndicatorCookieOptions(false, req));
    }
    if (result && result.trustedDeviceCookie) {
      res.cookie(
        result.trustedDeviceCookie.name,
        result.trustedDeviceCookie.value,
        result.trustedDeviceCookie.options,
      );
      delete result.trustedDeviceCookie;
    }

    await this.auditService.recordLog(null, {
      actor: { id: authContext.userId, role: 'platform_super_admin' },
      action: 'PLATFORM_2FA_ENABLED',
      targetType: 'PlatformAuth',
      targetId: authContext.userId,
      summary: 'Platform 2FA (TOTP) enabled successfully',
      details: { trustDevice: Boolean(dto.trustDevice) },
      outcome: 'success',
      ipAddress: ip,
      userAgent,
    }).catch(() => {});

    return result;
  }

  /** Platform refresh token rotation with CSRF protection */
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  @Public()
  async refresh(
    @Body() refreshDto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      enforceCsrf(req);

      const legacyPlatformRefresh = process.env.LEGACY_PLATFORM_REFRESH_COOKIE || 'legacy_platform_refresh';
      const tokenFromCookie = (req as any).cookies?.[PLATFORM_REFRESH_COOKIE_NAME] || (req as any).cookies?.[legacyPlatformRefresh];
      const rawRefreshToken = tokenFromCookie || refreshDto.refreshToken;

      const ip = req.ip || req.socket?.remoteAddress;
      const userAgent = req.headers['user-agent'] as string | undefined;
      const expectedUserId = (req.headers['x-expected-user-id'] as string) || refreshDto.expectedUserId;
      const result = await this.authService.refreshPlatformToken(rawRefreshToken, ip, userAgent, expectedUserId);

      if (result && result.refreshToken) {
        res.cookie(PLATFORM_REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions(PLATFORM_AUTH_COOKIE_PATH, false, req));
        res.cookie(PLATFORM_SESSION_ACTIVE_COOKIE_NAME, '1', getSessionIndicatorCookieOptions(false, req));
      }
      this.logger.log('[AUTH] POST /platform-auth/refresh - status: 200, code: REFRESH_SUCCESS');
      return result;
    } catch (err: any) {
      const status = err?.status || err?.getStatus?.() || 401;
      const reasonCode = err?.response?.code || err?.response?.message || err?.message || 'REFRESH_FAILED';
      this.logger.warn(`[AUTH] POST /platform-auth/refresh - status: ${status}, code: ${reasonCode}`);
      throw err;
    }
  }

  /** Read-only platform session probe returning strictly {signedIn, displayName, portal} — rate limited */
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('session-probe')
  @Public()
  async sessionProbe(@Req() req: Request) {
    const legacyPlatformRefresh = process.env.LEGACY_PLATFORM_REFRESH_COOKIE || 'legacy_platform_refresh';
    const legacyRefresh = process.env.LEGACY_REFRESH_COOKIE || 'legacy_refresh_token';
    const tokenFromCookie =
      (req as any).cookies?.[PLATFORM_REFRESH_COOKIE_NAME] ||
      (req as any).cookies?.[REFRESH_COOKIE_NAME] ||
      (req as any).cookies?.[legacyPlatformRefresh] ||
      (req as any).cookies?.[legacyRefresh];

    if (!tokenFromCookie) {
      return { signedIn: false, displayName: null, portal: null };
    }

    const sessionUser = await this.authService.validateSessionFromCookie(tokenFromCookie);
    if (!sessionUser) {
      return { signedIn: false, displayName: null, portal: null };
    }

    return {
      signedIn: true,
      displayName: sessionUser.name,
      portal: 'platform',
    };
  }

  /** Read platform profile — protected endpoint */
  @UseGuards(AuthGuard('jwt'))
  @Get('me')
  async getProfile(@Req() req: Request, @CurrentUser() user?: any) {
    let currentUser = user;
    if (!currentUser) {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7).trim();
        currentUser = await this.authService.validateAccessToken(token);
      }
    }
    if (!currentUser) {
      throw new UnauthorizedException('Not authenticated');
    }
    return {
      user: formatAuthUser(currentUser),
    };
  }

  /** My account: where this administrator is signed in. Here and not under /auth, because only this address gets the platform cookie */
  @UseGuards(AuthGuard('jwt'))
  @Get('sessions')
  async getSessions(@CurrentUser() user: any, @Req() req: Request) {
    return this.authService.getUserSessions(user.id, (req as any).cookies?.[PLATFORM_REFRESH_COOKIE_NAME]);
  }

  /** Signs out every other device and keeps this one */
  @UseGuards(AuthGuard('jwt'))
  @Delete('sessions')
  async revokeOtherSessions(@CurrentUser() user: any, @Req() req: Request) {
    enforceCsrf(req);
    return this.authService.revokeOtherSessions(user.id, (req as any).cookies?.[PLATFORM_REFRESH_COOKIE_NAME], req.ip || req.socket?.remoteAddress);
  }

  /** Platform logout — revokes server-side refresh token and clears cookie */
  @HttpCode(HttpStatus.OK)
  @Post('logout')
  @Public()
  async logout(
    @Body() body: any,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    enforceCsrf(req);

    const legacyPlatformRefresh = process.env.LEGACY_PLATFORM_REFRESH_COOKIE || 'legacy_platform_refresh';
    const tokenFromCookie = (req as any).cookies?.[PLATFORM_REFRESH_COOKIE_NAME] || (req as any).cookies?.[legacyPlatformRefresh];
    const ip = req.ip || req.socket?.remoteAddress;
    const expectedUserId = body?.expectedUserId;
    await this.authService.logout(tokenFromCookie, expectedUserId, ip);

    await this.auditService.recordLog(null, {
      actor: { id: expectedUserId, role: 'platform_super_admin' },
      action: 'PLATFORM_LOGOUT',
      targetType: 'PlatformAuth',
      summary: 'Platform super admin signed out',
      outcome: 'success',
      ipAddress: ip,
    }).catch(() => {});

    res.clearCookie(PLATFORM_REFRESH_COOKIE_NAME, getClearRefreshCookieOptions(PLATFORM_AUTH_COOKIE_PATH));
    res.clearCookie(legacyPlatformRefresh, getClearRefreshCookieOptions(PLATFORM_AUTH_COOKIE_PATH));
    res.clearCookie(PLATFORM_REFRESH_COOKIE_NAME, getClearRefreshCookieOptions('/api/v1'));
    res.clearCookie(legacyPlatformRefresh, getClearRefreshCookieOptions('/api/v1'));
    res.clearCookie(PLATFORM_SESSION_ACTIVE_COOKIE_NAME, getClearSessionIndicatorCookieOptions());
    const legacyPlatformSession = process.env.LEGACY_PLATFORM_SESSION_COOKIE || 'legacy_platform_session_active';
    res.clearCookie(legacyPlatformSession, getClearSessionIndicatorCookieOptions());
    res.clearCookie(TRUSTED_DEVICE_COOKIE_NAME, { path: '/' });
    const legacyTrustedDevice = process.env.LEGACY_TRUSTED_DEVICE_COOKIE || 'legacy_trusted_device';
    res.clearCookie(legacyTrustedDevice, { path: '/' });
    res.setHeader('Clear-Site-Data', '"cache", "storage"');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    return { success: true, message: 'Platform super-admin logged out successfully' };
  }

  /** Platform logout all devices */
  @Post('logout-all')
  @Public()
  async logoutAll(
    @Body() body: any,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    enforceCsrf(req);

    let targetUserId: string | null = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7).trim();
      const currentUser = await this.authService.validateAccessToken(token);
      if (currentUser?.id) {
        targetUserId = currentUser.id;
      }
    }

    const legacyPlatformRefresh = process.env.LEGACY_PLATFORM_REFRESH_COOKIE || 'legacy_platform_refresh';
    const tokenFromCookie = (req as any).cookies?.[PLATFORM_REFRESH_COOKIE_NAME] || (req as any).cookies?.[legacyPlatformRefresh];
    if (tokenFromCookie) {
      const sessionUser = await this.authService.validateSessionFromCookie(tokenFromCookie);
      if (sessionUser?.id) {
        if (targetUserId && targetUserId !== sessionUser.id) {
          throw new ConflictException({
            statusCode: HttpStatus.CONFLICT,
            error: 'Conflict',
            code: 'SESSION_CHANGED',
            message: 'Session changed in another tab or window.',
          });
        }
        targetUserId = sessionUser.id;
      }
    }

    if (!targetUserId) {
      throw new UnauthorizedException('Not authenticated');
    }

    const ip = req.ip || req.socket?.remoteAddress;
    const expectedUserId = body?.expectedUserId;
    await this.authService.logoutAll(targetUserId, expectedUserId, ip);

    await this.auditService.recordLog(null, {
      actor: { id: targetUserId, role: 'platform_super_admin' },
      action: 'PLATFORM_LOGOUT_ALL',
      targetType: 'PlatformAuth',
      summary: 'Platform super admin signed out of all devices',
      outcome: 'success',
      ipAddress: ip,
    }).catch(() => {});

    res.clearCookie(PLATFORM_REFRESH_COOKIE_NAME, getClearRefreshCookieOptions(PLATFORM_AUTH_COOKIE_PATH));
    res.clearCookie(PLATFORM_SESSION_ACTIVE_COOKIE_NAME, getClearSessionIndicatorCookieOptions());
    res.setHeader('Clear-Site-Data', '"cache", "storage"');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    return { success: true, message: 'Platform super-admin signed out of all devices successfully' };
  }

  /** Platform step-up authentication endpoint (re-enter password to receive 5-minute step-up token) */
  @Throttle({ default: { limit: process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging' ? 10 : 100, ttl: 900000 } })
  @UseGuards(AuthGuard('jwt'))
  @HttpCode(HttpStatus.OK)
  @Post('step-up')
  async stepUp(
    @CurrentUser() user: any,
    @Body() body: { password?: string },
  ) {
    if (user.role !== 'platform_super_admin') {
      throw new ForbiddenException('Step-up authentication is only valid for platform administrators.');
    }
    if (!body?.password || typeof body.password !== 'string' || body.password.trim().length === 0) {
      throw new BadRequestException('Enter your password.');
    }
    try {
      const res = await this.authService.verifyPlatformStepUp(user.id, body.password);
      await this.auditService.recordLog(null, {
        actor: user,
        action: 'PLATFORM_STEP_UP_SUCCESS',
        targetType: 'PlatformAuth',
        targetId: user.id,
        summary: `Platform step-up authentication successful for ${user.name || user.email}`,
        outcome: 'success',
      }).catch(() => {});
      return res;
    } catch (err: any) {
      await this.auditService.recordLog(null, {
        actor: user,
        action: 'PLATFORM_STEP_UP_FAILED',
        targetType: 'PlatformAuth',
        targetId: user.id,
        summary: `Platform step-up authentication failed for ${user.name || user.email}`,
        details: { error: err?.message },
        outcome: 'failed',
      }).catch(() => {});
      throw err;
    }
  }
}

