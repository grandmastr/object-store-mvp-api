import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { DatabaseModule } from '../database/database.module';
import { ObjectStorageModule } from '../object-storage/object-storage.module';
import { AppConfigModule } from '../config/config.module';
import { RedisModule } from '../redis/redis.module';
import { RolesGuard } from '../common/guards/roles.guard';
import { SharingController } from './sharing.controller';
import { SharingService } from './sharing.service';

@Module({
  imports: [DatabaseModule, ObjectStorageModule, AuthModule, AuditModule, AppConfigModule, RedisModule],
  controllers: [SharingController],
  providers: [SharingService, RolesGuard],
  exports: [SharingService],
})
export class SharingModule {}
