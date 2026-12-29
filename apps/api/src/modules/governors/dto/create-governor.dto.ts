import { IsString, MaxLength, MinLength } from 'class-validator';

export class CreateGovernorDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  displayName!: string;

  @IsString()
  areaId!: string;

  @IsString()
  serviceId!: string;
}
