import { IsDateString, IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { SharePermission } from '@prisma/client';

export class CreateShareDto {
  @IsString()
  @IsNotEmpty()
  itemId!: string;

  @IsEnum(SharePermission)
  permission!: SharePermission;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}

export class UpdateShareDto {
  @IsOptional()
  @IsEnum(SharePermission)
  permission?: SharePermission;

  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;

  @IsOptional()
  revoke?: boolean;
}
