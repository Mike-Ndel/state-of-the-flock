import { IsIn, IsOptional, IsString } from 'class-validator';

export const RESOLUTION_ACTIONS = ['APPROVE', 'REJECT', 'KEEP_SEPARATE', 'MERGE'] as const;
export type ResolutionAction = (typeof RESOLUTION_ACTIONS)[number];

export class ResolveReviewItemDto {
  @IsIn(RESOLUTION_ACTIONS)
  resolution!: ResolutionAction;

  @IsOptional()
  @IsString()
  mergeIntoRecordKey?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}
