import { IsOptional, IsString } from 'class-validator';

export class CompleteFollowUpDto {
  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  completionNote?: string;
}
