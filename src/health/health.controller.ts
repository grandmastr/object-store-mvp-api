import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AppConfigService } from '../config/config.service';
import { DatabaseService } from '../database/database.service';
import { ObjectStorageService } from '../object-storage/object-storage.service';
import { RedisService } from '../redis/redis.service';
import { MetricsService } from '../observability/metrics.service';

@ApiTags('Health')
@Controller('healthz')
export class HealthController {
  constructor(
    private readonly config: AppConfigService,
    private readonly objectStorage: ObjectStorageService,
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
    private readonly metrics: MetricsService,
  ) {}

  @Get()
  async getHealth() {
    const health: Record<string, unknown> = {
      status: 'ok',
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version ?? '0.1.0',
    };

    try {
      await this.objectStorage.ping();
      health.objectStorage = {
        status: 'connected',
        bucket: this.config.objectStorage.bucket,
        endpoint: this.config.objectStorage.endpoint,
      };
    } catch (error) {
      health.status = 'degraded';
      health.objectStorage = {
        status: 'error',
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }

    if (this.database) {
      try {
        const databaseHealthy = await this.database.isHealthy();
        health.database = {
          status: databaseHealthy ? 'connected' : 'pending',
        };
      } catch (error) {
        health.database = {
          status: 'error',
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    }

    if (this.redis) {
      try {
        const redisHealthy = await this.redis.isHealthy();
        health.redis = {
          status: redisHealthy ? 'connected' : 'pending',
        };
      } catch (error) {
        health.redis = {
          status: 'error',
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    }

    health.metrics = {
      status: 'ok',
    };

    return health;
  }
}
