import { NextFunction, Request, Response } from 'express';
import { Logger } from 'winston';

interface RequestWithId extends Request {
  requestId?: string;
}

export function createRequestLoggingMiddleware(logger: Logger) {
  return (req: RequestWithId, res: Response, next: NextFunction) => {
    const start = process.hrtime();
    const requestId = req.requestId;

    res.on('finish', () => {
      const diff = process.hrtime(start);
      const durationMs = Math.round((diff[0] * 1e9 + diff[1]) / 1e6);
      logger.info('http_request', {
        method: req.method,
        path: req.originalUrl || req.url,
        status: res.statusCode,
        durationMs,
        requestId,
        userAgent: req.headers['user-agent'],
        contentLength: res.getHeader('content-length'),
      });
    });

    next();
  };
}
