import { IsString, MinLength } from 'class-validator';

export class CreateGovernorDto {
  @IsString()
  @MinLength(1)
  displayName!: string;

  @IsString()
  areaId!: string;

  @IsString()
  serviceId!: string;
}
