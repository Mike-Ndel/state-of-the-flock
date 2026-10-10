import { IsBoolean, IsOptional, IsString, MinLength } from 'class-validator';

export class CreatePersonDto {
  @IsString()
  @MinLength(1)
  fullName!: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsBoolean()
  isFirstTimer?: boolean;

  @IsString()
  bacentaId!: string;

  @IsOptional()
  @IsString()
  stfCode?: string;
}
