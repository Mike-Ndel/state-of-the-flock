import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AreasService } from './areas.service';
import { CreateAreaDto } from './dto/create-area.dto';
import { UpdateAreaDto } from './dto/update-area.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireAnyPermission } from '../../common/decorators/require-any-permission.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

@Controller('areas')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AreasController {
  constructor(private readonly areasService: AreasService) {}

  @Post()
  @RequirePermissions('area:create')
  create(@Body() dto: CreateAreaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.areasService.create(dto, user.userId);
  }

  @Get()
  @RequireAnyPermission('area:view:all', 'area:view:own')
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.areasService.findAllForUser(user);
  }

  @Get('admin-directory')
  @RequirePermissions('area:view:all')
  adminDirectory(@CurrentUser() user: AuthenticatedUser) {
    return this.areasService.findAdminDirectory(user);
  }

  @Patch(':id')
  @RequirePermissions('area:manage')
  update(@Param('id') id: string, @Body() dto: UpdateAreaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.areasService.update(id, dto, user.userId);
  }

  @Post(':id/deactivate')
  @RequirePermissions('area:manage')
  deactivate(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.areasService.deactivate(id, user.userId);
  }

  @Delete(':id')
  @RequirePermissions('area:manage')
  delete(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.areasService.delete(id, user.userId);
  }
}
