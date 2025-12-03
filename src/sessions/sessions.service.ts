import { Injectable, UnauthorizedException } from '@nestjs/common';
import { DeviceType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes, randomUUID } from 'crypto';
import { AppConfigService } from '../config/config.service';
import { PrismaService } from '../database/prisma.service';

const REFRESH_SEPARATOR = '.';

export interface SessionTokenPayload {
  sessionId: string;
  refreshToken: string;
  expiresAt: Date;
}

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
  ) {}

  private hashSecret(secret: string): Promise<string> {
    return bcrypt.hash(secret, 10);
  }

  private verifySecret(secret: string, hash: string): Promise<boolean> {
    return bcrypt.compare(secret, hash);
  }

  private buildRefreshToken(sessionId: string, secret: string): string {
    return `${sessionId}${REFRESH_SEPARATOR}${secret}`;
  }

  parseRefreshToken(token: string): { sessionId: string; secret: string } {
    const parts = token.split(REFRESH_SEPARATOR);
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    return { sessionId: parts[0], secret: parts[1] };
  }

  async createSession(userId: string, deviceName: string, deviceType: DeviceType): Promise<SessionTokenPayload> {
    const sessionId = randomUUID();
    const secret = randomBytes(32).toString('hex');
    const hash = await this.hashSecret(secret);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.config.auth.refreshTokenTtlSeconds * 1000);

    await this.prisma.session.create({
      data: {
        id: sessionId,
        userId,
        deviceName,
        deviceType,
        refreshTokenHash: hash,
        lastActiveAt: now,
        expiresAt,
      },
    });

    return {
      sessionId,
      refreshToken: this.buildRefreshToken(sessionId, secret),
      expiresAt,
    };
  }

  async rotateSession(sessionId: string): Promise<SessionTokenPayload> {
    const secret = randomBytes(32).toString('hex');
    const hash = await this.hashSecret(secret);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.config.auth.refreshTokenTtlSeconds * 1000);

    await this.prisma.session.update({
      where: { id: sessionId },
      data: {
        refreshTokenHash: hash,
        lastActiveAt: now,
        expiresAt,
      },
    });

    return {
      sessionId,
      refreshToken: this.buildRefreshToken(sessionId, secret),
      expiresAt,
    };
  }

  async validateRefreshToken(token: string) {
    const { sessionId, secret } = this.parseRefreshToken(token);
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      include: { user: true },
    });

    if (!session || !session.user) {
      throw new UnauthorizedException('Session not found');
    }

    if (session.expiresAt < new Date()) {
      throw new UnauthorizedException('Session expired');
    }

    const valid = await this.verifySecret(secret, session.refreshTokenHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    return session;
  }

  async deleteSession(sessionId: string, userId: string) {
    await this.prisma.session.deleteMany({
      where: {
        id: sessionId,
        userId,
      },
    });
  }

  async deleteOtherSessions(userId: string, keepSessionId: string) {
    await this.prisma.session.deleteMany({
      where: {
        userId,
        NOT: { id: keepSessionId },
      },
    });
  }

  async listUserSessions(userId: string, currentSessionId: string) {
    const sessions = await this.prisma.session.findMany({
      where: { userId },
      orderBy: { lastActiveAt: 'desc' },
    });

    return sessions.map((session) => ({
      id: session.id,
      deviceName: session.deviceName,
      deviceType: session.deviceType,
      lastActiveAt: session.lastActiveAt,
      expiresAt: session.expiresAt,
      isCurrent: session.id === currentSessionId,
    }));
  }
}
