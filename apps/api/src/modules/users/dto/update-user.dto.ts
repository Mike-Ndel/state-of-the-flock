import { IsEmail, IsOptional, IsString } from 'class-validator';

/** Contact details only. Role and organizational assignments are intentionally immutable here. */
export class UpdateUserDto {
  @IsOptional()
  @IsEmail()
  email?: string | null;

  @IsOptional()
  @IsString()
  phone?: string | null;
}
