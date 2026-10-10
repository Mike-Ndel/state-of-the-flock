import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { BacentasService } from './bacentas.service';
import { CreateBacentaDto } from './dto/create-bacenta.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

@Controller('bacentas')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class BacentasController {
  constructor(private readonly bacentasService: BacentasService) {}

  @Post()
  @RequirePermissions('bacenta:create')
  create(@Body() dto: CreateBacentaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.bacentasService.create(dto, user.userId);
  }

  @Get()
  @RequirePermissions('bacenta:view:own')
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.bacentasService.findAllForUser(user);
  }

  @Get(':id')
  @RequirePermissions('bacenta:view:own')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.bacentasService.findOneForUser(id, user);
  }
}
