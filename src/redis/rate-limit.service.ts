import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { RedisService } from './redis.service';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  resetAt: number;
}

@Injectable()
export class RateLimitService {
  constructor(private readonly redis: RedisService) {}

  async consume(bucket: string, identifier: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const key = `rl:${bucket}:${identifier}`;
    const client = this.redis.getClient();

    if (!client) {
      // No Redis configured; allow but return dummy values.
      return { allowed: true, remaining: limit - 1, limit, resetAt: Date.now() + windowSeconds * 1000 };
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    const multi = client.multi();
    multi.incr(key);
    multi.expire(key, windowSeconds, 'NX');
    const [count] = (await multi.exec()) ?? [];
    const current = Number((Array.isArray(count) ? count[1] : count) ?? 0);

    const ttl = await client.ttl(key);
    const resetAt = Date.now() + Math.max(ttl, windowSeconds) * 1000;
    const remaining = Math.max(0, limit - current);
    const allowed = current <= limit;

    return { allowed, remaining, limit, resetAt };
  }

  async assertWithinLimit(bucket: string, identifier: string, limit: number, windowSeconds: number) {
    const result = await this.consume(bucket, identifier, limit, windowSeconds);
    if (!result.allowed) {
      throw new HttpException(`Rate limit exceeded for ${bucket}`, HttpStatus.TOO_MANY_REQUESTS);
    }
    return result;
  }
}
