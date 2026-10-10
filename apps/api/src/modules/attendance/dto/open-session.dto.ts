import { IsDateString, IsString } from 'class-validator';

export class OpenSessionDto {
  @IsString()
  bacentaId!: string;

  @IsDateString()
  sundayDate!: string;
}
