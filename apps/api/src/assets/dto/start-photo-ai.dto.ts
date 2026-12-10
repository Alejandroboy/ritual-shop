import { IsOptional, IsString, MaxLength } from 'class-validator';

export class StartPhotoAiDto {
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  promptHint?: string;

  @IsOptional()
  @IsString()
  assetId?: string;
}
