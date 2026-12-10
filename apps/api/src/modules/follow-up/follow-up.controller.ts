import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { FollowUpService } from './follow-up.service';
import { CreateFollowUpDto } from './dto/create-follow-up.dto';
import { CompleteFollowUpDto } from './dto/complete-follow-up.dto';
import { UpdateFollowUpDto } from './dto/update-follow-up.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

@Controller('follow-ups')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class FollowUpController {
  constructor(private readonly followUpService: FollowUpService) {}

  @Post()
  @RequirePermissions('followup:manage:own_unit')
  create(@Body() dto: CreateFollowUpDto, @CurrentUser() user: AuthenticatedUser) {
    return this.followUpService.create(dto, user);
  }

  @Get()
  @RequirePermissions('followup:manage:own_unit')
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: string,
    @Query('personId') personId?: string,
    @Query('dueBefore') dueBefore?: string,
    @Query('dueAfter') dueAfter?: string,
    @Query('areaId') areaId?: string,
    @Query('governorId') governorId?: string,
    @Query('bacentaId') bacentaId?: string,
  ) {
    return this.followUpService.findAllForUser(user, { status, personId, dueBefore, dueAfter, areaId, governorId, bacentaId });
  }

  @Get('assignees')
  @RequirePermissions('followup:manage:own_unit')
  listAssignees(@Query('personId') personId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.followUpService.listAssignees(personId, user);
  }

  @Patch(':id')
  @RequirePermissions('followup:manage:own_unit')
  update(@Param('id') id: string, @Body() dto: UpdateFollowUpDto, @CurrentUser() user: AuthenticatedUser) {
    return this.followUpService.update(id, dto, user);
  }

  @Post(':id/complete')
  @RequirePermissions('followup:manage:own_unit')
  complete(@Param('id') id: string, @Body() dto: CompleteFollowUpDto, @CurrentUser() user: AuthenticatedUser) {
    return this.followUpService.complete(id, dto, user);
  }
}
