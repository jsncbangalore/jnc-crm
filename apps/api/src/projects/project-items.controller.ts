import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PageAccess } from '../auth/page-access.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ScopedUser } from '../auth/scoping.service';
import { ProjectItemsService } from './project-items.service';
import { RemoveProjectProductDto, SaveProjectItemsDto } from './project-items.dto';

/** Part of the Inventory page, so its rights are the rights of that page */
@Controller('project-items')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@PageAccess('inventory')
export class ProjectItemsController {
  constructor(private readonly service: ProjectItemsService) {}

  @Get()
  list(@CurrentUser() user: ScopedUser) {
    return this.service.list(user);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.service.get(id, user);
  }

  @Post()
  save(@Body() body: SaveProjectItemsDto, @CurrentUser() user: ScopedUser) {
    return this.service.save(body, user);
  }

  @Post(':id/remove')
  remove(@Param('id') id: string, @Body() body: RemoveProjectProductDto, @CurrentUser() user: ScopedUser) {
    return this.service.remove(id, body.product, user);
  }

  @Post(':id/buy')
  buy(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.service.buy(id, user);
  }
}
