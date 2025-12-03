import { config as loadEnv } from 'dotenv';
import * as bcrypt from 'bcryptjs';
import { PrismaClient, UserRole } from '@prisma/client';
import * as path from 'path';

const envPaths = [
  path.resolve(__dirname, '../.env'),
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '../../../.env'),
];

for (const p of envPaths) {
  loadEnv({ path: p, override: false });
}

const prisma = new PrismaClient();

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required to run the seed');
  }

  const org = await prisma.organization.upsert({
    where: { slug: 'pipeops' },
    update: {},
    create: {
      name: 'pipeops',
      slug: 'pipeops',
      storageLimitBytes: BigInt(100 * 1024 * 1024 * 1024), // 100 GB
      usedBytes: BigInt(0),
    },
  });

  const email = 'grandmastr@pipeops.io';
  const password = 'grandmastr';
  const passwordHash = await bcrypt.hash(password, 10);

  const user = await prisma.user.upsert({
    where: { orgId_email: { orgId: org.id, email } },
    update: {
      name: 'grandmastr',
      passwordHash,
      role: UserRole.ADMIN,
    },
    create: {
      orgId: org.id,
      email,
      name: 'grandmastr',
      passwordHash,
      role: UserRole.ADMIN,
    },
  });

  const samEmail = 'samuel@pipeops.io';
  const samPassword = 'samuel';
  const samPasswordHash = await bcrypt.hash(samPassword, 10);

  const samuel = await prisma.user.upsert({
    where: { orgId_email: { orgId: org.id, email: samEmail } },
    update: {
      name: 'samuel',
      passwordHash: samPasswordHash,
      role: UserRole.USER,
    },
    create: {
      orgId: org.id,
      email: samEmail,
      name: 'samuel',
      passwordHash: samPasswordHash,
      role: UserRole.USER,
    },
  });

  // eslint-disable-next-line no-console
  console.log('Seed completed');
  // eslint-disable-next-line no-console
  console.log({
    org: { id: org.id, name: org.name, slug: org.slug },
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
    credentials: [
      { email, password },
      { email: samEmail, password: samPassword },
    ],
    users: [
      { id: user.id, email: user.email, name: user.name, role: user.role },
      { id: samuel.id, email: samuel.email, name: samuel.name, role: samuel.role },
    ],
  });
}

main()
  .catch((error) => {
    // eslint-disable-next-line no-console
    console.error('Seed failed', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
