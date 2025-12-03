import { LoggerService } from '@nestjs/common';
import { createLogger, format, transports, Logger } from 'winston';

export const buildWinstonLogger = (level: string) =>
  createLogger({
    level,
    format: format.combine(
      format.timestamp(),
      format.errors({ stack: true }),
      format.json(),
    ),
    transports: [new transports.Console()],
    defaultMeta: { service: 'nest-api' },
  });

export class WinstonLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}

  log(message: any, context?: string) {
    this.logger.info(this.normaliseMessage(message), { context });
  }

  error(message: any, trace?: string, context?: string) {
    this.logger.error(this.normaliseMessage(message), { trace, context });
  }

  warn(message: any, context?: string) {
    this.logger.warn(this.normaliseMessage(message), { context });
  }

  debug(message: any, context?: string) {
    this.logger.debug(this.normaliseMessage(message), { context });
  }

  verbose(message: any, context?: string) {
    this.logger.verbose(this.normaliseMessage(message), { context });
  }

  private normaliseMessage(message: any): any {
    if (typeof message === 'string') {
      return { message };
    }
    if (message instanceof Error) {
      return { message: message.message, stack: message.stack };
    }
    return message;
  }
}
