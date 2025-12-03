import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { MetricsService } from './metrics.service';

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const req = context.switchToHttp().getRequest();
    const method = req.method;
    const route = req.route?.path || req.url || 'unknown';
    const start = process.hrtime();

    return next.handle().pipe(
      tap({
        next: () => {
          this.record(method, route, req.res?.statusCode ?? 200, start);
        },
        error: (err) => {
          const status = err?.status ?? 500;
          this.record(method, route, status, start);
        },
      }),
    );
  }

  private record(method: string, route: string, status: number, start: [number, number]) {
    const durationHr = process.hrtime(start);
    const durationSeconds = durationHr[0] + durationHr[1] / 1e9;
    const statusLabel = String(status);

    this.metrics.httpRequests.labels(method, route, statusLabel).inc();
    this.metrics.httpDuration.labels(method, route, statusLabel).observe(durationSeconds);
  }
}
