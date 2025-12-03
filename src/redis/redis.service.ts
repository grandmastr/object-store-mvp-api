import { Injectable, Logger } from '@nestjs/common';
import Redis, { Redis as RedisClient } from 'ioredis';
import { AppConfigService } from '../config/config.service';

@Injectable()
export class RedisService {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: RedisClient | null;

  constructor(private readonly config: AppConfigService) {
    if (this.config.redis.url) {
      this.client = new Redis(this.config.redis.url, {
        maxRetriesPerRequest: 1,
      });
    } else {
      this.client = null;
    }
  }

  getClient(): RedisClient | null {
    return this.client;
  }

  async isHealthy(): Promise<boolean> {
    if (!this.client) {
      this.logger.debug('Redis URL not configured');
      return false;
    }
    try {
      await this.client.ping();
      return true;
    } catch (error) {
      this.logger.warn({ err: error }, 'Redis ping failed');
      return false;
    }
  }
}
