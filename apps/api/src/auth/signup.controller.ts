import { Body, Controller, HttpCode, HttpStatus, Post, Req, UsePipes, ValidationPipe } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { AuthOnly, Public } from './page-access.decorator';
import { SignupService } from './signup.service';
import { IdentifyEmailDto, SignupCompleteDto, SignupRequestCodeDto, SignupVerifyCodeDto } from './dto/signup.dto';

const PROD = process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging';
const FIFTEEN_MIN = 15 * 60 * 1000;

/** Public sign-in / sign-up entry: email check and self sign-up (7-day trial). Limits are per IP. */
@Controller('auth')
@AuthOnly()
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
export class SignupController {
  constructor(private signupService: SignupService) {}

  @Throttle({ default: { limit: PROD ? 20 : 200, ttl: FIFTEEN_MIN } })
  @HttpCode(HttpStatus.OK)
  @Post('identify')
  @Public()
  identify(@Body() dto: IdentifyEmailDto) {
    return this.signupService.identify(dto.email, dto.website);
  }

  @Throttle({ default: { limit: PROD ? 10 : 100, ttl: FIFTEEN_MIN } })
  @HttpCode(HttpStatus.OK)
  @Post('signup/request-code')
  @Public()
  requestCode(@Body() dto: SignupRequestCodeDto, @Req() req: Request) {
    return this.signupService.requestCode(dto.email, req.ip || req.socket?.remoteAddress, req.headers['user-agent'] as string | undefined, dto.website);
  }

  @Throttle({ default: { limit: PROD ? 15 : 150, ttl: FIFTEEN_MIN } })
  @HttpCode(HttpStatus.OK)
  @Post('signup/verify-code')
  @Public()
  verifyCode(@Body() dto: SignupVerifyCodeDto) {
    return this.signupService.verifyCode(dto.email, dto.code, dto.website);
  }

  @Throttle({ default: { limit: PROD ? 5 : 50, ttl: FIFTEEN_MIN } })
  @HttpCode(HttpStatus.CREATED)
  @Post('signup')
  @Public()
  complete(@Body() dto: SignupCompleteDto, @Req() req: Request) {
    return this.signupService.complete(dto, req.ip || req.socket?.remoteAddress);
  }
}
