import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AppConfigModule } from '../config/config.module';
import { AppConfigService } from '../config/config.service';
import { DatabaseModule } from '../database/database.module';
import { SessionsService } from '../sessions/sessions.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RedisModule } from '../redis/redis.module';
import { RateLimitService } from '../redis/rate-limit.service';
import { AuditModule } from '../audit/audit.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    RedisModule,
    AuditModule,
    JwtModule.registerAsync({
      imports: [AppConfigModule],
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        secret: config.auth.jwtAccessSecret,
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, SessionsService, JwtAuthGuard, RateLimitService],
  exports: [AuthService, SessionsService, JwtModule, JwtAuthGuard],
})
export class AuthModule {}
