import * as supertest from 'supertest';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { AppModule } from '../app.module';
import { PrismaService } from '../database/prisma.service';
import * as bcrypt from 'bcryptjs';
import { UserRole } from '@prisma/client';

describe('Auth (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let server: any;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    server = app.getHttpServer();

    prisma = app.get(PrismaService);

    // seed org + user
    const org = await prisma.organization.create({
      data: {
        name: 'Test Org',
        slug: 'test-org',
        storageLimitBytes: BigInt(10_000_000),
      },
    });

    const passwordHash = await bcrypt.hash('password', 10);
    await prisma.user.create({
      data: {
        orgId: org.id,
        email: 'user@example.com',
        passwordHash,
        name: 'Test User',
        role: UserRole.USER,
      },
    });
  });

  afterAll(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "AuditLog" CASCADE');
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "StorageEvent" CASCADE');
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "ShareLink" CASCADE');
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "Item" CASCADE');
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "Session" CASCADE');
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "User" CASCADE');
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "Organization" CASCADE');
    await app.close();
  });

  it('logs in with valid credentials', async () => {
    const req = (supertest as any).default ?? supertest;
    const res = await req(server)
      .post('/auth/login')
      .send({ email: 'user@example.com', password: 'password', deviceName: 'test', deviceType: 'WEB' })
      .expect(201);

    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
    expect(res.body.user.email).toBe('user@example.com');
  });
});
