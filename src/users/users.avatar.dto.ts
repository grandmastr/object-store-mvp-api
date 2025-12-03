import { IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateAvatarUploadDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  contentType?: string;
}
