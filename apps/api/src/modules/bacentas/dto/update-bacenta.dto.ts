import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateBacentaDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  governorId?: string;

  @IsString()
  @MinLength(1)
  expectedName!: string;

  @IsString()
  @MinLength(1)
  expectedGovernorId!: string;
}
