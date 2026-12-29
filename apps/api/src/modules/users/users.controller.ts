import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import { AdminLeadershipDirectoryQueryDto } from './dto/admin-leadership-directory-query.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

@Controller('users')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermissions('user:view:all')
  async list(@Query() query: ListUsersQueryDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.usersService.listUsers(actor, query);
  }

  @Get('leadership-directory')
  @RequirePermissions('user:view:all')
  async listLeadershipDirectory(@Query() query: AdminLeadershipDirectoryQueryDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.usersService.listLeadershipDirectory(actor, query);
  }

  @Get(':id')
  @RequirePermissions('user:view:all')
  async getById(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.usersService.getUserById(actor, id);
  }

  @Post()
  @RequirePermissions('user:create')
  async create(@Body() dto: CreateUserDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.usersService.createUser(dto, actor.userId);
  }

  @Patch(':id')
  @RequirePermissions('user:create')
  async update(@Param('id') id: string, @Body() dto: UpdateUserDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.usersService.updateUser(actor, id, dto);
  }

  @Post(':id/deactivate')
  @RequirePermissions('user:deactivate')
  async deactivate(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.usersService.deactivate(id, actor.userId);
  }
}
