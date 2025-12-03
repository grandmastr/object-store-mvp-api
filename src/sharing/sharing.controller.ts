import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../common/types/user-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { SharingService } from './sharing.service';
import { CreateShareDto, UpdateShareDto } from './dto/sharing.dto';

@ApiTags('Sharing')
@Controller()
export class SharingController {
  constructor(private readonly sharingService: SharingService) {}

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List shares created by current user' })
  @Get('shares')
  async list(@CurrentUser() user: AuthUser) {
    return this.sharingService.listByCreator(user);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create share link' })
  @ApiBody({ type: CreateShareDto })
  @Post('shares')
  async create(@Body() body: CreateShareDto, @CurrentUser() user: AuthUser) {
    return this.sharingService.createShare(body, user);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update share (permission/expiry/revoke)' })
  @ApiBody({ type: UpdateShareDto })
  @Patch('shares/:id')
  async update(@Param('id') id: string, @Body() body: UpdateShareDto, @CurrentUser() user: AuthUser) {
    return this.sharingService.updateShare(id, body, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMIN', 'USER')
  @Patch('shares/:id/revoke')
  async revoke(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.sharingService.revokeShare(id, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMIN', 'USER')
  @Delete('shares/:id')
  async remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.sharingService.revokeShare(id, user);
  }

  @Get('public/share/:token')
  @ApiOperation({ summary: 'Resolve public share token (no auth)' })
  async resolvePublic(@Param('token') token: string) {
    return this.sharingService.resolvePublicShare(token);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @ApiBearerAuth()
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: cleanup expired shares' })
  @Patch('shares/cleanup/expired')
  async cleanupExpired(@CurrentUser() user: AuthUser) {
    return this.sharingService.cleanupExpiredShares();
  }
}
