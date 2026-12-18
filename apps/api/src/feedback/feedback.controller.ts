import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { AuthOnly, PageAccess } from '../auth/page-access.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { FeedbackListDto, FeedbackStatusDto, FeedbackTextDto, PlatformMessageDto, SendFeedbackDto } from './feedback.dto';
import { FeedbackService } from './feedback.service';
import { PlatformNeeds, PlatformOwnerGuard } from '../platform/platform-owner.guard';

const few = { default: { limit: process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging' ? 10 : 200, ttl: 600000 } };

/** Everyone who can sign in may write to us and read their own. No page right is needed. */
@Controller('feedback')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@AuthOnly()
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  mine(@CurrentUser() user: any) {
    return this.feedback.mine(user);
  }

  @Get('unread')
  unread(@CurrentUser() user: any) {
    return this.feedback.unread(user);
  }

  @Get(':id')
  open(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.feedback.open(id, user);
  }

  @Throttle(few)
  @Post()
  send(@Body() dto: SendFeedbackDto, @CurrentUser() user: any, @Headers('user-agent') agent?: string) {
    return this.feedback.send(dto, user, agent);
  }

  @Throttle(few)
  @Post(':id/messages')
  answer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FeedbackTextDto, @CurrentUser() user: any) {
    return this.feedback.answer(id, dto.text, user);
  }
}

/** All feedback of all companies, for the platform team only */
@Controller('platform/feedback')
@UseGuards(AuthGuard('jwt'), RolesGuard, PlatformOwnerGuard)
@PlatformNeeds('feedback')
@Roles('platform_super_admin')
@PageAccess('platform_feedback')
export class PlatformFeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  list(@Query() q: FeedbackListDto) {
    return this.feedback.list(q);
  }

  @Get('new-count')
  newCount() {
    return this.feedback.newCount();
  }

  @Get(':id')
  read(@Param('id', ParseUUIDPipe) id: string) {
    return this.feedback.read(id);
  }

  @Post(':id/messages')
  write(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PlatformMessageDto, @CurrentUser() user: any) {
    return this.feedback.write(id, dto.text, Boolean(dto.internal), user);
  }

  @Patch(':id')
  setStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FeedbackStatusDto) {
    return this.feedback.setStatus(id, dto.status);
  }
}
