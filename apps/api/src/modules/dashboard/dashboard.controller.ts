import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { AdminDashboardQueryDto } from './dto/admin-dashboard-query.dto';

@Controller('dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  getSummary(@CurrentUser() user: AuthenticatedUser) {
    return this.dashboardService.getSummaryForUser(user);
  }

  @Get('admin-summary')
  getAdminSummary(@CurrentUser() user: AuthenticatedUser, @Query() query: AdminDashboardQueryDto) {
    return this.dashboardService.getAdminSummary(user, query);
  }
}
