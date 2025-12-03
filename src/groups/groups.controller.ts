import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthUser } from '../common/types/user-context';
import { GroupsService } from './groups.service';
import { AddMembersDto, CreateGroupDto } from './dto/group.dto';

@ApiTags('Groups')
@Controller('groups')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
@Roles('ADMIN')
export class GroupsController {
  constructor(private readonly groupsService: GroupsService) {}

  @Get()
  @ApiOperation({ summary: 'List groups in org (admin)' })
  async list(@CurrentUser() user: AuthUser) {
    return this.groupsService.list(user);
  }

  @Post()
  @ApiOperation({ summary: 'Create group (admin)' })
  async create(@Body() body: CreateGroupDto, @CurrentUser() user: AuthUser) {
    return this.groupsService.create(body, user);
  }

  @Post(':id/members')
  @ApiOperation({ summary: 'Add members to group by email (admin)' })
  async addMembers(@Param('id') id: string, @Body() body: AddMembersDto, @CurrentUser() user: AuthUser) {
    return this.groupsService.addMembers(id, body, user);
  }

  @Delete(':id/members')
  @ApiOperation({ summary: 'Remove members from group by email (admin)' })
  async removeMembers(@Param('id') id: string, @Body() body: AddMembersDto, @CurrentUser() user: AuthUser) {
    return this.groupsService.removeMembers(id, body, user);
  }
}
