import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthUser } from '../common/types/user-context';
import { UsersService } from './users.service';
import { UpdateProfileDto } from './users.dto';
import { CreateAvatarUploadDto } from './users.avatar.dto';

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get current user profile' })
  async me(@CurrentUser() user: AuthUser) {
    return this.usersService.getProfile(user.userId);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update current user profile' })
  @ApiBody({ type: UpdateProfileDto })
  async updateProfile(@Body() body: UpdateProfileDto, @CurrentUser() user: AuthUser) {
    return this.usersService.updateProfile(user.userId, body);
  }

  @Post('me/avatar')
  @ApiOperation({ summary: 'Set avatar URL for current user' })
  @ApiBody({ type: CreateAvatarUploadDto })
  async setAvatar(@Body() body: CreateAvatarUploadDto, @CurrentUser() user: AuthUser) {
    return this.usersService.createAvatarUpload(user, body);
  }
}
