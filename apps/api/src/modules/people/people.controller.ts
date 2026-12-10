import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { PeopleService } from './people.service';
import { CreatePersonDto } from './dto/create-person.dto';
import { UpdatePersonDto } from './dto/update-person.dto';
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
