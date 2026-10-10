import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ChurchServicesService } from './church-services.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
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
  findAll() {
    return this.churchServicesService.findAll();
  }
}
