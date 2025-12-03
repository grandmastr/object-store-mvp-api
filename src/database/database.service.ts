import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

@Injectable()
export class DatabaseService {
  constructor(private readonly prisma: PrismaService) {}

  async isHealthy(): Promise<boolean> {
    return this.prisma.isHealthy();
  }
}
