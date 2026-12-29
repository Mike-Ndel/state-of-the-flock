import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateGovernorDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  displayName?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  areaId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  serviceId?: string;
}
