import { Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthUser } from '../common/types/user-context';
import { SessionsService } from './sessions.service';

@ApiTags('Sessions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    return this.sessionsService.listUserSessions(user.userId, user.sessionId);
  }

  @Delete(':id')
  async delete(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    await this.sessionsService.deleteSession(id, user.userId);
    return { ok: true };
  }

  @Post('logout-others')
  async logoutOthers(@CurrentUser() user: AuthUser) {
    await this.sessionsService.deleteOtherSessions(user.userId, user.sessionId);
    return { ok: true };
  }
}
