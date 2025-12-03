import * as supertest from 'supertest';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { AppModule } from '../app.module';
import { PrismaService } from '../database/prisma.service';
import * as bcrypt from 'bcryptjs';
import { UserRole } from '@prisma/client';

describe('Drive (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let server: any;
  let accessToken: string;
  let orgId: string;
  let userId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    server = app.getHttpServer();

    prisma = app.get(PrismaService);

    const org = await prisma.organization.create({
      data: {
        name: 'Drive Org',
        slug: 'drive-org',
        storageLimitBytes: BigInt(10_000_000),
      },
    });
    orgId = org.id;

    const passwordHash = await bcrypt.hash('password', 10);
    const user = await prisma.user.create({
      data: {
        orgId,
        email: 'drive@example.com',
        passwordHash,
        name: 'Drive User',
        role: UserRole.USER,
      },
    });
    userId = user.id;

    const req = (supertest as any).default ?? supertest;
    const res = await req(server)
      .post('/auth/login')
      .send({ email: 'drive@example.com', password: 'password', deviceName: 'test', deviceType: 'WEB' });
    accessToken = res.body.accessToken;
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

  it('creates folder and lists items', async () => {
    const req = (supertest as any).default ?? supertest;
    const folderRes = await req(server)
      .post('/drive/folders')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Docs' })
      .expect(201);

    expect(folderRes.body.name).toBe('Docs');

    const listRes = await req(server)
      .get('/drive/items')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(listRes.body.items.some((i: any) => i.name === 'Docs')).toBe(true);
  });
});
