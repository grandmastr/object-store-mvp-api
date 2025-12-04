import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { AppConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { DriveModule } from './drive/drive.module';
import { HealthModule } from './health/health.module';
import { ObjectStorageModule } from './object-storage/object-storage.module';
import { OrgsModule } from './orgs/orgs.module';
import { RedisModule } from './redis/redis.module';
import { SessionsModule } from './sessions/sessions.module';
import { SharingModule } from './sharing/sharing.module';
import { StorageModule } from './storage/storage.module';
import { MetricsModule } from './observability/metrics.module';
import { MetricsController } from './observability/metrics.controller';
import { JobsModule } from './jobs/jobs.module';
import { ScheduleModule } from '@nestjs/schedule';
import { GroupsModule } from './groups/groups.module';
import { UsersModule } from './users/users.module';
import { EncryptionModule } from './encryption/encryption.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    AppConfigModule,
    ObjectStorageModule,
    HealthModule,
    DatabaseModule,
    RedisModule,
    AuthModule,
    OrgsModule,
    DriveModule,
    SharingModule,
    StorageModule,
    SessionsModule,
    AuditModule,
    MetricsModule,
    JobsModule,
    GroupsModule,
    UsersModule,
    EncryptionModule,
  ],
  controllers: [MetricsController],
})
export class AppModule {}
