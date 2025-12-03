import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';

export enum ListView {
  ALL = 'all',
  RECENTS = 'recents',
  STARRED = 'starred',
}

export class ListItemsQueryDto {
  @IsOptional()
  @IsString()
  parentId?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(1000)
  @Type(() => Number)
  limit?: number;

  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @IsEnum(ListView)
  view?: ListView;
}

export class CreateFolderDto {
  @IsOptional()
  @IsString()
  parentId?: string;

  @IsString()
  @IsNotEmpty()
  name!: string;
}

export class CreateUploadSessionDto {
  @IsString()
  @IsNotEmpty()
  fileName!: string;

  @IsOptional()
  @IsString()
  mimeType?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  sizeBytes?: number;

  @IsOptional()
  @IsString()
  parentId?: string;

  @IsOptional()
  @IsString()
  orgId?: string;

  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-fA-F0-9]{64}$/, { message: 'contentHash must be a 64-character hex string (sha256)' })
  contentHash?: string;
}

export class FinalizeUploadDto {
  @IsString()
  @IsNotEmpty()
  fileId!: string;
}

export enum DownloadDisposition {
  INLINE = 'inline',
  ATTACHMENT = 'attachment',
}

export class DownloadUrlQueryDto {
  @IsString()
  @IsOptional()
  disposition?: DownloadDisposition;
}

export class UpdateItemDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsBoolean()
  isStarred?: boolean;
}
