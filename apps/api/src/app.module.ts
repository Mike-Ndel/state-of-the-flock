import { Module } from '@nestjs/common';
import { PrismaModule } from './modules/prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { AreasModule } from './modules/areas/areas.module';
import { ChurchServicesModule } from './modules/church-services/church-services.module';
import { GovernorsModule } from './modules/governors/governors.module';
import { BacentasModule } from './modules/bacentas/bacentas.module';
import { PeopleModule } from './modules/people/people.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { FollowUpModule } from './modules/follow-up/follow-up.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { AuditModule } from './modules/audit/audit.module';
import { MigrationModule } from './modules/migration/migration.module';
import { HealthModule } from './modules/health/health.module';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    UsersModule,
    AreasModule,
    ChurchServicesModule,
    GovernorsModule,
    BacentasModule,
    PeopleModule,
    AttendanceModule,
    FollowUpModule,
    DashboardModule,
    AuditModule,
    MigrationModule,
    HealthModule,
  ],
})
export class AppModule {}
