import { IsOptional, IsString } from 'class-validator';

export class ApproveDto {
  @IsString()
  userId!: string;

  @IsOptional()
  @IsString()
  userName?: string;
}
