import { IsIn, IsOptional, Matches } from 'class-validator';

export class AdminDashboardQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'weekStart must be a date in YYYY-MM-DD format.' })
  weekStart?: string;

  @IsOptional()
  @IsIn(['weekly', 'monthly'])
  trend?: 'weekly' | 'monthly';
}
