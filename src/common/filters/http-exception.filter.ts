import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  LoggerService,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: LoggerService) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>() as Request & { requestId?: string };

    const isHttp = exception instanceof HttpException;
    const status = isHttp ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const resBody = isHttp ? exception.getResponse() : undefined;
    const message =
      typeof resBody === 'string'
        ? resBody
        : (resBody as any)?.message || (exception as any)?.message || 'Internal server error';
    const error =
      typeof resBody === 'object' && resBody !== null && 'error' in (resBody as any)
        ? (resBody as any).error
        : isHttp
          ? exception.name
          : 'Error';

    const payload = {
      statusCode: status,
      message,
      error,
      timestamp: new Date().toISOString(),
      path: request.url,
      requestId: request.requestId,
    };

    if (this.logger?.error) {
      const trace = (exception as any)?.stack;
      this.logger.error(message, trace, 'HttpExceptionFilter');
    }

    response.status(status).json(payload);
  }
}
