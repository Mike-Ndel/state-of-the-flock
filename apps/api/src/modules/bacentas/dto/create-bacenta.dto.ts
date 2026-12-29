import { IsString, MaxLength, MinLength } from 'class-validator';

export class CreateBacentaDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string; // deliberately NOT required to be unique — see BacentasService.create

  @IsString()
  governorId!: string;
}
