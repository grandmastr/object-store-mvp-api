import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig, AuthConfig, DatabaseConfig, ObjectStorageConfig, RedisConfig, ServerConfig } from './config.types';

@Injectable()
export class AppConfigService {
  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  get server(): ServerConfig {
    return this.configService.get('server', { infer: true });
  }

  get objectStorage(): ObjectStorageConfig {
    return this.configService.get('objectStorage', { infer: true });
  }

  get database(): DatabaseConfig {
    return this.configService.get('database', { infer: true });
  }

  get redis(): RedisConfig {
    return this.configService.get('redis', { infer: true });
  }

  get auth(): AuthConfig {
    return this.configService.get('auth', { infer: true });
  }

  get publicBaseUrl(): string | undefined {
    return this.configService.get<string>('publicBaseUrl');
  }
}
