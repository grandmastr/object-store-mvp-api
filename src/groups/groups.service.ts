import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { AuthUser } from '../common/types/user-context';
import { AddMembersDto, CreateGroupDto } from './dto/group.dto';

@Injectable()
export class GroupsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthUser) {
    const groups = await this.prisma.group.findMany({
      where: { orgId: user.orgId },
      include: {
        members: {
          include: { user: { select: { id: true, email: true, name: true } } },
        },
      },
      orderBy: { name: 'asc' },
    });

    return groups.map((group) => ({
      id: group.id,
      name: group.name,
      members: group.members.map((m) => m.user),
    }));
  }

  async create(dto: CreateGroupDto, user: AuthUser) {
    const group = await this.prisma.group.create({
      data: {
        orgId: user.orgId,
        name: dto.name,
      },
    });

    if (dto.memberEmails?.length) {
      await this.addMembersInternal(group.id, dto.memberEmails, user.orgId);
    }

    return this.getGroupWithMembers(group.id, user.orgId);
  }

  async addMembers(groupId: string, dto: AddMembersDto, user: AuthUser) {
    const group = await this.requireGroup(groupId, user.orgId);
    await this.addMembersInternal(group.id, dto.emails, user.orgId);
    return this.getGroupWithMembers(group.id, user.orgId);
  }

  async removeMembers(groupId: string, dto: AddMembersDto, user: AuthUser) {
    const group = await this.requireGroup(groupId, user.orgId);
    const users = await this.prisma.user.findMany({
      where: { orgId: user.orgId, email: { in: dto.emails } },
      select: { id: true },
    });
    if (users.length) {
      await this.prisma.groupMember.deleteMany({
        where: { groupId: group.id, userId: { in: users.map((u) => u.id) } },
      });
    }
    return this.getGroupWithMembers(group.id, user.orgId);
  }

  private async addMembersInternal(groupId: string, emails: string[], orgId: string) {
    const users = await this.prisma.user.findMany({
      where: { orgId, email: { in: emails } },
      select: { id: true },
    });
    if (!users.length) return;

    await this.prisma.groupMember.createMany({
      data: users.map((u) => ({ groupId, userId: u.id })),
      skipDuplicates: true,
    });
  }

  private async getGroupWithMembers(groupId: string, orgId: string) {
    const group = await this.prisma.group.findFirst({
      where: { id: groupId, orgId },
      include: {
        members: {
          include: { user: { select: { id: true, email: true, name: true } } },
        },
      },
    });
    if (!group) {
      throw new NotFoundException('Group not found');
    }
    return {
      id: group.id,
      name: group.name,
      members: group.members.map((m) => m.user),
    };
  }

  private async requireGroup(groupId: string, orgId: string) {
    const group = await this.prisma.group.findFirst({ where: { id: groupId, orgId } });
    if (!group) {
      throw new NotFoundException('Group not found');
    }
    return group;
  }
}
