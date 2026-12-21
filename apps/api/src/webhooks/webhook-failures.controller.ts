import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { PageAccess } from '../auth/page-access.decorator';
import { PlatformNeeds, PlatformOwnerGuard } from '../platform/platform-owner.guard';
import { WebhooksService } from './webhooks.service';

/** Platform Errors page: deliveries from Meta, IndiaMART or websites that failed every try, and a Retry */
@Controller('platform/webhook-failures')
@UseGuards(AuthGuard('jwt'), RolesGuard, PlatformOwnerGuard)
@PlatformNeeds('errors')
@Roles('platform_super_admin')
@PageAccess('platform_errors')
export class WebhookFailuresController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Get()
  list() {
    return this.webhooks.failedDeliveries();
  }

  @Post(':id/retry')
  @HttpCode(200)
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.webhooks.retryDelivery(id);
  }
}
