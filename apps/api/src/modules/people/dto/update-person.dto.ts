import { Type } from 'class-transformer';
import { IsBoolean, IsDefined, IsOptional, IsString, MinLength, ValidateNested } from 'class-validator';

/** Snapshot used for compare-and-swap, preventing stale forms from overwriting a newer edit. */
export class ExpectedPersonStateDto {
  @IsString()
  fullName!: string;

  @IsOptional()
  @IsString()
  phone!: string | null;

  @IsBoolean()
  isFirstTimer!: boolean;

  @IsString()
  bacentaId!: string;
}

export class UpdatePersonDto {
  @IsDefined()
  @ValidateNested()
  @Type(() => ExpectedPersonStateDto)
  expected!: ExpectedPersonStateDto;

  @IsOptional()
  @IsString()
  @MinLength(1)
  fullName?: string;

  @IsOptional()
  @IsString()
  phone?: string | null;

  @IsOptional()
  @IsBoolean()
  isFirstTimer?: boolean;

  @IsOptional()
  @IsString()
  bacentaId?: string;
}
