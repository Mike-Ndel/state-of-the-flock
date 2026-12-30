import { IsString, MaxLength } from 'class-validator';

export class CancelSessionDto {
  @IsString()
  @MaxLength(1000)
  reason!: string;
}
