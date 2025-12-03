import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthUser } from '../common/types/user-context';
import { StorageService } from './storage.service';

  @ApiTags('Storage')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Controller('storage')
  export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  @Get('summary')
  async getSummary(@CurrentUser() user: AuthUser) {
    return this.storageService.getSummary(user);
  }
}
