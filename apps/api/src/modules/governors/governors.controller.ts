import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { GovernorsService } from './governors.service';
import { CreateGovernorDto } from './dto/create-governor.dto';
import { UpdateGovernorDto } from './dto/update-governor.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireAnyPermission } from '../../common/decorators/require-any-permission.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

@Controller('governors')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class GovernorsController {
  constructor(private readonly governorsService: GovernorsService) {}

  @Post()
  @RequirePermissions('governor:create')
  create(@Body() dto: CreateGovernorDto, @CurrentUser() user: AuthenticatedUser) {
    return this.governorsService.create(dto, user.userId);
  }

  @Get()
  @RequireAnyPermission('governor:view:all', 'governor:view:own')
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.governorsService.findAllForUser(user);
  }

  @Get(':id')
  @RequireAnyPermission('governor:view:all', 'governor:view:own')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.governorsService.findOneForUser(id, user);
  }

  @Patch(':id')
  @RequirePermissions('governor:manage')
  update(@Param('id') id: string, @Body() dto: UpdateGovernorDto, @CurrentUser() user: AuthenticatedUser) {
    return this.governorsService.update(id, dto, user.userId);
  }

  @Post(':id/deactivate')
  @RequirePermissions('governor:manage')
  deactivate(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.governorsService.deactivate(id, user.userId);
  }
}
