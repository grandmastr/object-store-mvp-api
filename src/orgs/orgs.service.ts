import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../database/prisma.service';
import { AuthUser } from '../common/types/user-context';
import { CreateUserDto, UpdateOrgDto, UpdateUserDto } from './dto/org.dto';

@Injectable()
export class OrgsService {
  constructor(private readonly prisma: PrismaService) {}

  async getOrg(orgId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) {
      throw new NotFoundException('Organization not found');
    }
    return org;
  }

  async updateOrg(orgId: string, dto: UpdateOrgDto) {
    const org = await this.prisma.organization.update({
      where: { id: orgId },
      data: {
        ...(dto.name ? { name: dto.name } : {}),
        ...(dto.slug ? { slug: dto.slug } : {}),
        ...(dto.storageLimitBytes !== undefined ? { storageLimitBytes: BigInt(dto.storageLimitBytes) } : {}),
      },
    });
    return org;
  }

  async listUsers(orgId: string) {
    return this.prisma.user.findMany({
      where: { orgId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, email: true, name: true, role: true, createdAt: true, updatedAt: true },
    });
  }

  async createUser(orgId: string, dto: CreateUserDto, actor: AuthUser) {
    if (actor.role !== 'ADMIN') {
      throw new UnauthorizedException('Admin only');
    }
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.prisma.user.create({
      data: {
        orgId,
        email: dto.email.toLowerCase(),
        name: dto.name,
        passwordHash,
        role: (dto.role as UserRole) ?? UserRole.USER,
      },
      select: { id: true, email: true, name: true, role: true, createdAt: true },
    });
    return user;
  }

  async updateUser(orgId: string, userId: string, dto: UpdateUserDto, actor: AuthUser) {
    const target = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!target || target.orgId !== orgId) {
      throw new NotFoundException('User not found');
    }
    if (actor.role !== 'ADMIN') {
      throw new UnauthorizedException('Admin only');
    }
    const data: any = {};
    if (dto.name) data.name = dto.name;
    if (dto.password) data.passwordHash = await bcrypt.hash(dto.password, 10);
    if (dto.role) data.role = dto.role as UserRole;

    const user = await this.prisma.user.update({
      where: { id: userId },
      data,
      select: { id: true, email: true, name: true, role: true, updatedAt: true },
    });
    return user;
  }
}
