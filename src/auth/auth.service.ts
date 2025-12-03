import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserRole, DeviceType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AppConfigService } from '../config/config.service';
import { PrismaService } from '../database/prisma.service';
import { SessionsService } from '../sessions/sessions.service';
import { RateLimitService } from '../redis/rate-limit.service';
import { AuditService } from '../audit/audit.service';
import { LoginDto, VerifyOtpDto } from './dto/auth.dto';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
}

export interface AuthResult extends TokenPair {
  user: {
    id: string;
    orgId: string;
    email: string;
    name: string;
    role: UserRole;
  };
  mfaRequired: false;
}

export interface PendingMfaResult {
  mfaRequired: true;
  pendingToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: AppConfigService,
    private readonly sessions: SessionsService,
    private readonly rateLimit: RateLimitService,
    private readonly audit: AuditService,
  ) {}

  private signAccessToken(user: {
    id: string;
    orgId: string;
    email: string;
    name: string;
    role: UserRole;
    sessionId: string;
  }): string {
    return this.jwtService.sign(
      {
        sub: user.id,
        orgId: user.orgId,
        email: user.email,
        name: user.name,
        role: user.role,
        sid: user.sessionId,
      },
      {
        secret: this.config.auth.jwtAccessSecret,
        expiresIn: this.config.auth.accessTokenTtlSeconds,
      },
    );
  }

  private signPendingToken(user: {
    id: string;
    orgId: string;
    email: string;
    name: string;
    deviceName: string;
    deviceType: DeviceType;
  }) {
    return this.jwtService.sign(
      {
        sub: user.id,
        orgId: user.orgId,
        email: user.email,
        name: user.name,
        deviceName: user.deviceName,
        deviceType: user.deviceType,
        mfaPending: true,
      },
      {
        secret: this.config.auth.jwtAccessSecret,
        expiresIn: 300, // 5 minutes
      },
    );
  }

  async login(dto: LoginDto): Promise<AuthResult | PendingMfaResult> {
    await this.rateLimit.assertWithinLimit('login', dto.email.toLowerCase(), 10, 60);
    const userRecord = await this.prisma.user.findFirst({ where: { email: dto.email } });
    if (!userRecord) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (!userRecord.passwordHash) {
      throw new UnauthorizedException('Account password not set');
    }

    const valid = await bcrypt.compare(dto.password, userRecord.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (userRecord.mfaEnabled) {
      const pendingToken = this.signPendingToken({
        id: userRecord.id,
        orgId: userRecord.orgId,
        email: userRecord.email,
        name: userRecord.name,
        deviceName: dto.deviceName,
        deviceType: dto.deviceType,
      });

      await this.audit.log({
        orgId: userRecord.orgId,
        userId: userRecord.id,
        action: 'login.mfa.pending',
        metadata: { deviceName: dto.deviceName, deviceType: dto.deviceType },
      });

      return {
        mfaRequired: true,
        pendingToken,
      };
    }

    const session = await this.sessions.createSession(userRecord.id, dto.deviceName, dto.deviceType);
    const accessToken = this.signAccessToken({
      id: userRecord.id,
      orgId: userRecord.orgId,
      email: userRecord.email,
      name: userRecord.name,
      role: userRecord.role,
      sessionId: session.sessionId,
    });

    await this.audit.log({
      orgId: userRecord.orgId,
      userId: userRecord.id,
      action: 'login',
      metadata: { deviceName: dto.deviceName, deviceType: dto.deviceType },
    });

    return {
      accessToken,
      refreshToken: session.refreshToken,
      expiresIn: this.config.auth.accessTokenTtlSeconds,
      refreshExpiresIn: this.config.auth.refreshTokenTtlSeconds,
      user: {
        id: userRecord.id,
        orgId: userRecord.orgId,
        email: userRecord.email,
        name: userRecord.name,
        role: userRecord.role,
      },
      mfaRequired: false,
    };
  }

  async verifyOtp(dto: VerifyOtpDto): Promise<AuthResult> {
    await this.rateLimit.assertWithinLimit('verify-otp', dto.pendingToken, 10, 60);

    let payload: any;
    try {
      payload = await this.jwtService.verifyAsync(dto.pendingToken, {
        secret: this.config.auth.jwtAccessSecret,
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired pending token');
    }

    if (!payload?.mfaPending || !payload?.sub) {
      throw new UnauthorizedException('Invalid pending token');
    }

    const validOtp = dto.otpCode === this.config.auth.mfaTestCode;
    if (!validOtp) {
      throw new UnauthorizedException('Invalid OTP code');
    }

    const userRecord = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!userRecord) {
      throw new UnauthorizedException('User not found');
    }

    const session = await this.sessions.createSession(userRecord.id, dto.deviceName, dto.deviceType);
    const accessToken = this.signAccessToken({
      id: userRecord.id,
      orgId: userRecord.orgId,
      email: userRecord.email,
      name: userRecord.name,
      role: userRecord.role,
      sessionId: session.sessionId,
    });

    await this.audit.log({
      orgId: userRecord.orgId,
      userId: userRecord.id,
      action: 'login.mfa.success',
      metadata: { deviceName: dto.deviceName, deviceType: dto.deviceType },
    });

    return {
      accessToken,
      refreshToken: session.refreshToken,
      expiresIn: this.config.auth.accessTokenTtlSeconds,
      refreshExpiresIn: this.config.auth.refreshTokenTtlSeconds,
      user: {
        id: userRecord.id,
        orgId: userRecord.orgId,
        email: userRecord.email,
        name: userRecord.name,
        role: userRecord.role,
      },
      mfaRequired: false,
    };
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    const session = await this.sessions.validateRefreshToken(refreshToken);
    const rotated = await this.sessions.rotateSession(session.id);
    const accessToken = this.signAccessToken({
      id: session.user.id,
      orgId: session.user.orgId,
      email: session.user.email,
      name: session.user.name,
      role: session.user.role,
      sessionId: session.id,
    });

    return {
      accessToken,
      refreshToken: rotated.refreshToken,
      expiresIn: this.config.auth.accessTokenTtlSeconds,
      refreshExpiresIn: this.config.auth.refreshTokenTtlSeconds,
    };
  }

  async logout(sessionId: string): Promise<void> {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      include: { user: true },
    });
    await this.prisma.session.deleteMany({ where: { id: sessionId } });
    if (session?.user) {
      await this.audit.log({
        orgId: session.user.orgId,
        userId: session.user.id,
        action: 'logout',
      });
    }
  }

}
