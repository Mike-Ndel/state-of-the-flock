import { Body, Controller, Get, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { PeopleService } from './people.service';
import { CreatePersonDto } from './dto/create-person.dto';
import { UpdatePersonDto } from './dto/update-person.dto';
import { AdminPeopleDirectoryQueryDto, FirstTimerSummaryQueryDto } from './dto/admin-people-directory-query.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequireAnyPermission } from '../../common/decorators/require-any-permission.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

@Controller('people')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PeopleController {
  constructor(private readonly peopleService: PeopleService) {}

  @Post()
  @RequireAnyPermission('person:create', 'person:manage')
  create(@Body() dto: CreatePersonDto, @CurrentUser() user: AuthenticatedUser) {
    return this.peopleService.create(dto, user.userId, user);
  }

  @Get()
  @RequireAnyPermission('person:view:own_unit', 'person:view:all')
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query('search') search?: string,
    @Query('bacentaId') bacentaId?: string,
    @Query('isFirstTimer') isFirstTimer?: string,
  ) {
    return this.peopleService.findAllForUser(user, search, bacentaId, isFirstTimer === undefined ? undefined : isFirstTimer === 'true');
  }

  @Get('admin-directory/first-timers-summary')
  @RequireAnyPermission('person:view:all')
  firstTimerSummary(@CurrentUser() user: AuthenticatedUser, @Query() query: FirstTimerSummaryQueryDto) {
    return this.peopleService.firstTimerSummary(user, query);
  }

  @Get('admin-directory/export')
  @RequireAnyPermission('person:view:all')
  async exportAdminDirectory(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: AdminPeopleDirectoryQueryDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="stf-people-${new Date().toISOString().slice(0, 10)}.csv"`);
    return this.peopleService.exportAdminDirectory(user, query);
  }

  @Get('admin-directory')
  @RequireAnyPermission('person:view:all')
  adminDirectory(@CurrentUser() user: AuthenticatedUser, @Query() query: AdminPeopleDirectoryQueryDto) {
    return this.peopleService.findAdminDirectory(user, query);
  }

  @Get(':id')
  @RequireAnyPermission('person:view:own_unit', 'person:view:all')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.peopleService.findOneForUser(id, user);
  }

  @Patch(':id')
  @RequireAnyPermission('person:manage')
  update(@Param('id') id: string, @Body() dto: UpdatePersonDto, @CurrentUser() user: AuthenticatedUser) {
    return this.peopleService.update(id, dto, user);
  }
}
