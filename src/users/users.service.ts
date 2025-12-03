import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { UpdateProfileDto } from './users.dto';
import { ObjectStorageService } from '../object-storage/object-storage.service';
import { CreateAvatarUploadDto } from './users.avatar.dto';
import { v4 as uuidv4 } from 'uuid';
import { AppConfigService } from '../config/config.service';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly objectStorage: ObjectStorageService,
    private readonly config: AppConfigService,
  ) {}

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return this.toProfile(user);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
      },
    });
    return this.toProfile(user);
  }

  private toProfile(user: any) {
    const avatarUrl = this.resolveAvatarUrl(user.avatarUrl);
    return {
      id: user.id,
      orgId: user.orgId,
      email: user.email,
      name: user.name,
      avatarUrl,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  private resolveAvatarUrl(value?: string | null): string | null {
    if (!value) return null;
    if (value.includes('://')) return value;
    try {
      return this.objectStorage.buildObjectUrl(value);
    } catch {
      return value;
    }
  }

  async createAvatarUpload(user: { userId: string; orgId: string }, dto: CreateAvatarUploadDto) {
    const key = `avatars/${user.orgId}/${user.userId}/${uuidv4()}`;
    const upload = await this.objectStorage.getUploadUrl({
      key,
      contentType: dto.contentType,
    });

    await this.prisma.user.update({
      where: { id: user.userId },
      data: { avatarUrl: key },
    });

    return {
      uploadUrl: upload.uploadUrl,
      headers: upload.headers,
      expiresIn: upload.expiresIn,
      avatarUrl: this.objectStorage.buildObjectUrl(key),
      storageKey: key,
    };
  }
}
