import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AttendanceService } from './attendance.service';
import { OpenSessionDto } from './dto/open-session.dto';
import { RecordAttendanceDto } from './dto/record-attendance.dto';
import { ReviewSessionDto } from './dto/review-session.dto';
import { CancelSessionDto } from './dto/cancel-session.dto';
import { AdminAttendanceDirectoryQueryDto } from './dto/admin-attendance-directory-query.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireAnyPermission } from '../../common/decorators/require-any-permission.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

@Controller('attendance-sessions')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Post()
  @RequirePermissions('attendance:record')
  openSession(@Body() dto: OpenSessionDto, @CurrentUser() user: AuthenticatedUser) {
    return this.attendanceService.openSession(dto, user);
  }

  @Get()
  @RequireAnyPermission('attendance:view:own_unit', 'attendance:view:own_area', 'attendance:view:all')
  listSessions(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: string,
    @Query('areaId') areaId?: string,
    @Query('governorId') governorId?: string,
    @Query('bacentaId') bacentaId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.attendanceService.listSessionsForUser(user, { status, areaId, governorId, bacentaId, dateFrom, dateTo });
  }

  @Get('admin-directory')
  @RequirePermissions('attendance:view:all')
  adminDirectory(
    @Query() query: AdminAttendanceDirectoryQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.attendanceService.findAdminDirectory(user, query);
  }

  @Get('admin-directory/summary')
  @RequirePermissions('attendance:view:all')
  adminDirectorySummary(
    @Query() query: AdminAttendanceDirectoryQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.attendanceService.adminDirectorySummary(user, query);
  }

  @Get(':id')
  @RequireAnyPermission('attendance:view:own_unit', 'attendance:view:own_area', 'attendance:view:all')
  getSession(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.attendanceService.findSessionForUser(id, user);
  }

  @Post(':id/records')
  @RequirePermissions('attendance:record')
  recordAttendance(@Param('id') id: string, @Body() dto: RecordAttendanceDto, @CurrentUser() user: AuthenticatedUser) {
    return this.attendanceService.recordAttendance(id, dto, user);
  }

  @Post(':id/submit')
  @RequirePermissions('attendance:submit')
  submit(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.attendanceService.submitSession(id, user);
  }

  @Post(':id/cancel')
  @RequirePermissions('attendance:cancel')
  cancel(@Param('id') id: string, @Body() dto: CancelSessionDto, @CurrentUser() user: AuthenticatedUser) {
    return this.attendanceService.cancelSession(id, dto, user);
  }

  @Post(':id/review')
  @RequirePermissions('attendance:review')
  review(@Param('id') id: string, @Body() dto: ReviewSessionDto, @CurrentUser() user: AuthenticatedUser) {
    return this.attendanceService.reviewSession(id, dto, user);
  }
}
