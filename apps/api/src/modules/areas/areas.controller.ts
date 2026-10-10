import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AreasService } from './areas.service';
import { CreateAreaDto } from './dto/create-area.dto';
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
}
