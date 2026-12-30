import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { BacentasService } from './bacentas.service';
import { CreateBacentaDto } from './dto/create-bacenta.dto';
import { UpdateBacentaDto } from './dto/update-bacenta.dto';
import { DeactivateBacentaDto } from './dto/deactivate-bacenta.dto';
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

  @Get('admin-directory')
  @RequirePermissions('bacenta:manage')
  adminDirectory(@CurrentUser() user: AuthenticatedUser) {
    return this.bacentasService.findAdminDirectory(user);
  }

  @Get(':id')
  @RequirePermissions('bacenta:view:own')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.bacentasService.findOneForUser(id, user);
  }

  @Get(':id/closure-preview')
  @RequirePermissions('bacenta:manage')
  closurePreview(@Param('id') id: string) {
    return this.bacentasService.closurePreview(id);
  }

  @Patch(':id')
  @RequirePermissions('bacenta:manage')
  update(@Param('id') id: string, @Body() dto: UpdateBacentaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.bacentasService.update(id, dto, user.userId);
  }

  @Post(':id/deactivate')
  @RequirePermissions('bacenta:manage')
  deactivate(@Param('id') id: string, @Body() dto: DeactivateBacentaDto, @CurrentUser() user: AuthenticatedUser) {
    return this.bacentasService.deactivate(id, user.userId, dto);
  }
}
