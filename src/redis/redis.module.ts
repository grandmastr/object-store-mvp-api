import { Module } from '@nestjs/common';
import { AppConfigModule } from '../config/config.module';
import { RateLimitService } from './rate-limit.service';
import { RedisService } from './redis.service';

@Module({
  imports: [AppConfigModule],
  providers: [RedisService, RateLimitService],
  exports: [RedisService, RateLimitService],
})
export class RedisModule {}
