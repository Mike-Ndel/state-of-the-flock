import { IsEmail, IsIn, IsOptional, IsString, ValidateIf } from 'class-validator';

export class CreateUserDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsString()
  @IsIn(['SUPER_ADMIN', 'OVERSEER', 'GOVERNOR', 'LEADER'])
  roleName!: string;

  @IsOptional()
  @IsString()
  governorId?: string;

  @IsOptional()
  @IsString()
  areaId?: string;

  @IsOptional()
  @IsString()
  bacentaId?: string;

  @ValidateIf((o) => !o.email && !o.phone)
  @IsString({ message: 'At least one of email or phone is required.' })
  _contactRequired?: never;
}
