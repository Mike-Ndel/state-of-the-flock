import { IsArray, IsBoolean, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class DeactivateBacentaDto {
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  expectedOpenSessionIds?: string[];

  @IsOptional()
  @IsBoolean()
  confirmOpenSessionCancellation?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  cancellationReason?: string;
}
