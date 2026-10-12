import { IsIn, IsOptional, IsString } from 'class-validator';
import { Transform } from 'class-transformer';

export class ListUsersQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(['SUPER_ADMIN', 'OVERSEER', 'GOVERNOR', 'LEADER'])
  roleName?: string;

  /**
   * Query-string booleans arrive as strings. Transform accepts 'true'/'false'
   * and rejects everything else via @IsIn after transformation.
   */
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true') return 'true';
    if (value === 'false') return 'false';
    return value; // let @IsIn reject invalid values
  })
  @IsIn(['true', 'false'], { message: 'isActive must be "true" or "false".' })
  isActive?: string;
}
