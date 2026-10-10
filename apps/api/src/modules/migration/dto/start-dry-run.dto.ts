import { IsOptional, IsString } from 'class-validator';

export class StartDryRunDto {
  /**
   * Server-side file path to scan. There is no browser upload in this
   * phase. If omitted, the service falls back to a configured default path.
   */
  @IsOptional()
  @IsString()
  sourceFilePath?: string;
}
