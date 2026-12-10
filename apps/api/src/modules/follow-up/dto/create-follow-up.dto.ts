import { IsDateString, IsIn, IsOptional, IsString } from 'class-validator';

const FOLLOW_UP_TYPES = ['HOME_VISIT', 'PHONE_CALL', 'WHATSAPP', 'COUNSELING', 'OTHER'] as const;

export class CreateFollowUpDto {
  @IsString()
  personId!: string;

  @IsIn(FOLLOW_UP_TYPES)
  type!: (typeof FOLLOW_UP_TYPES)[number];

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsString()
  assignedToId?: string;
}
