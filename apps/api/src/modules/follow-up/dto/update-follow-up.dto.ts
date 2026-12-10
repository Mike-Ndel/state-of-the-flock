import { IsDateString, IsIn, IsOptional, IsString } from 'class-validator';
import { CreateFollowUpDto } from './create-follow-up.dto';

export class UpdateFollowUpDto {
  @IsOptional()
  @IsIn(['HOME_VISIT', 'PHONE_CALL', 'WHATSAPP', 'COUNSELING', 'OTHER'] satisfies readonly CreateFollowUpDto['type'][])
  type?: CreateFollowUpDto['type'];

  @IsOptional()
  @IsString()
  note?: string | null;

  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @IsOptional()
  @IsString()
  assignedToId?: string | null;
}
