import { IsIn, IsOptional, IsString } from 'class-validator';

export class ReviewSessionDto {
  @IsIn(['APPROVE', 'RETURN'])
  decision!: 'APPROVE' | 'RETURN';

  @IsOptional()
  @IsString()
  reviewNotes?: string;
}
