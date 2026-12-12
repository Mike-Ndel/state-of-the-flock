import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ChurchServicesService } from './church-services.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireAnyPermission } from '../../common/decorators/require-any-permission.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

@Controller('services')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ChurchServicesController {
  constructor(private readonly churchServicesService: ChurchServicesService) {}

  @Post()
  @RequirePermissions('service:manage')
  create(@Body() dto: CreateServiceDto, @CurrentUser() user: AuthenticatedUser) {
    return this.churchServicesService.create(dto, user.userId);
  }

  @Get()
  @RequireAnyPermission('service:manage', 'governor:view:own', 'attendance:record')
  findAll() {
    return this.churchServicesService.findAll();
  }

  @Get('admin-directory')
  @RequirePermissions('service:manage')
  adminDirectory(@CurrentUser() user: AuthenticatedUser) {
    return this.churchServicesService.findAdminDirectory(user);
  }

  @Patch(':id')
  @RequirePermissions('service:manage')
  update(@Param('id') id: string, @Body() dto: UpdateServiceDto, @CurrentUser() user: AuthenticatedUser) {
    return this.churchServicesService.update(id, dto, user.userId);
  }

  @Post(':id/deactivate')
  @RequirePermissions('service:manage')
  deactivate(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.churchServicesService.deactivate(id, user.userId);
  }
}
