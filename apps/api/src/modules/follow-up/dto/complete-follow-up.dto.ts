import { IsOptional, IsString } from 'class-validator';

export class CompleteFollowUpDto {
  @IsOptional()
  @IsString()
  note?: string;
}
