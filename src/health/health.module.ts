import { Module } from '@nestjs/common';
import { AppConfigModule } from '../config/config.module';
import { DatabaseModule } from '../database/database.module';
import { ObjectStorageModule } from '../object-storage/object-storage.module';
import { RedisModule } from '../redis/redis.module';
import { HealthController } from './health.controller';

@Module({
  imports: [AppConfigModule, ObjectStorageModule, DatabaseModule, RedisModule],
  controllers: [HealthController],
})
export class HealthModule {}
