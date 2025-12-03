import { IsDateString, IsEmail, IsEnum, IsNotEmpty, IsOptional, IsString, ValidateIf } from 'class-validator';
import { SharePermission, ShareTargetType } from '@prisma/client';

export class CreateShareDto {
  @IsString()
  @IsNotEmpty()
  itemId!: string;

  @IsEnum(SharePermission)
  permission!: SharePermission;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @IsOptional()
  @IsEnum(ShareTargetType)
  targetType?: ShareTargetType;

  @ValidateIf((o) => (o.targetType ?? ShareTargetType.LINK) === ShareTargetType.USER)
  @IsEmail()
  targetEmail?: string;

  @ValidateIf((o) => o.targetType === ShareTargetType.GROUP)
  @IsString()
  @IsNotEmpty()
  targetGroupId?: string;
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
