import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString } from 'class-validator';
import { PageAccess } from '../auth/page-access.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PlatformNeeds, PlatformOwnerGuard } from '../platform/platform-owner.guard';
import { AUTOMATIONS, AutomationKey, AutomationsService } from './automations.service';
import { RuleInput, RulesService } from './rules.service';

class AutomationDto {
  @IsBoolean()
  enabled: boolean;

  @IsOptional()
  @IsObject()
  settings?: Record<string, number>;
}

/** The rule's shape is checked word by word in RulesService.clean, with plain messages */
class RuleBody {
  @IsString()
  name: string;

  @IsIn(['company_created', 'trial_ends_in', 'trial_ended', 'quiet', 'feedback'], { message: 'Choose when the rule runs.' })
  trigger: string;

  @IsOptional()
  @IsInt()
  days?: number | null;

  @IsOptional()
  @IsObject()
  onlyIf?: Record<string, string>;

  @IsArray()
  actions: Record<string, unknown>[];
}

class EnabledBody {
  @IsBoolean()
  enabled: boolean;
}

const known = (key: string): AutomationKey => {
  if (!AUTOMATIONS.some((a) => a.key === key)) throw new BadRequestException('This automation does not exist.');
  return key as AutomationKey;
};

/** Only owners of the platform team see and change automations */
@Controller('platform/automations')
@UseGuards(AuthGuard('jwt'), RolesGuard, PlatformOwnerGuard)
@Roles('platform_super_admin')
@PageAccess('platform_automations')
@PlatformNeeds('owner')
export class AutomationsController {
  constructor(private readonly automations: AutomationsService, private readonly rules: RulesService) {}

  @Get()
  list() {
    return this.automations.overview();
  }

  @Put(':key')
  set(@Param('key') key: string, @Body() dto: AutomationDto, @CurrentUser() user: any) {
    const days = dto.settings?.days;
    if (days !== undefined && (!Number.isInteger(days) || days < 2 || days > 60)) throw new BadRequestException('Days must be a whole number from 2 to 60.');
    return this.automations.set(known(key), dto.enabled, dto.settings, user);
  }

  /** Sends what is due now, instead of waiting for the next check */
  @Post('check-now')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 600000 } })
  async checkNow() {
    const [mails, rules] = await Promise.all([this.automations.tick(), this.rules.tick()]);
    return { ...mails, rules: rules.done };
  }

  // ─── Own rules ────────────────────────────────────────────────────────────

  @Get('rules/all')
  rulesList() {
    return this.rules.list();
  }

  @Post('rules')
  ruleCreate(@Body() body: RuleBody, @CurrentUser() user: any) {
    return this.rules.create(body as unknown as RuleInput, user);
  }

  @Put('rules/:id')
  ruleUpdate(@Param('id', ParseUUIDPipe) id: string, @Body() body: RuleBody, @CurrentUser() user: any) {
    return this.rules.update(id, body as unknown as RuleInput, user);
  }

  @Put('rules/:id/enabled')
  ruleEnabled(@Param('id', ParseUUIDPipe) id: string, @Body() body: EnabledBody, @CurrentUser() user: any) {
    return this.rules.setEnabled(id, body.enabled, user);
  }

  @Delete('rules/:id')
  ruleRemove(@Param('id', ParseUUIDPipe) id: string) {
    return this.rules.remove(id);
  }

  @Post(':key/test')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 600000 } })
  test(@Param('key') key: string, @CurrentUser() user: any) {
    return this.automations.test(known(key), user);
  }
}
