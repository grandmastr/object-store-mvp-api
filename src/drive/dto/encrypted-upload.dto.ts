import { IsNotEmpty, IsOptional, IsString, Matches } from 'class-validator';

export class EncryptedUploadDto {
  @IsString()
  @IsNotEmpty()
  fileName!: string;

  @IsOptional()
  @IsString()
  mimeType?: string;

  @IsOptional()
  @IsString()
  parentId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-fA-F0-9]{64}$/, { message: 'contentHash must be a 64-character hex string (sha256)' })
  contentHash?: string;
}
