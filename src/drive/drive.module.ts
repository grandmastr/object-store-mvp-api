import { Module } from '@nestjs/common';
import { ObjectStorageModule } from '../object-storage/object-storage.module';
import { DatabaseModule } from '../database/database.module';
import { DriveController } from './drive.controller';
import { DriveService } from './drive.service';
import { AuthModule } from '../auth/auth.module';
import { RedisModule } from '../redis/redis.module';
import { AuditModule } from '../audit/audit.module';
import { AppConfigModule } from '../config/config.module';
import { StorageModule } from '../storage/storage.module';
import { SharingModule } from '../sharing/sharing.module';
import { EncryptionModule } from '../encryption/encryption.module';

@Module({
  imports: [
    ObjectStorageModule,
    DatabaseModule,
    AuthModule,
    RedisModule,
    AuditModule,
    AppConfigModule,
    StorageModule,
    SharingModule,
    EncryptionModule,
  ],
  controllers: [DriveController],
  providers: [DriveService],
})
export class DriveModule {}
