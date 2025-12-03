import { Type } from 'class-transformer';
import { IsEmail, IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { DeviceType } from '@prisma/client';

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password!: string;

  @IsString()
  @IsNotEmpty()
  deviceName!: string;

  @IsEnum(DeviceType)
  deviceType!: DeviceType;
}

export class RefreshDto {
  @IsString()
  @IsNotEmpty()
  refreshToken!: string;
}

export class LogoutDto {
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class VerifyOtpDto {
  @IsString()
  @IsNotEmpty()
  pendingToken!: string;

  @IsString()
  @MinLength(4)
  @MaxLength(10)
  otpCode!: string;

  @IsString()
  @IsNotEmpty()
  deviceName!: string;

  @IsEnum(DeviceType)
  deviceType!: DeviceType;
}
