import { Body, Controller, Get, Patch, Post, UseGuards, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { AuthUser } from '../common/types/user-context';
import { CreateUserDto, UpdateOrgDto, UpdateUserDto, UserIdParamDto } from './dto/org.dto';
import { OrgsService } from './orgs.service';

@ApiTags('Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('admin')
export class OrgsController {
  constructor(private readonly orgsService: OrgsService) {}

  @Get('orgs/me')
  @Roles('ADMIN')
  async getOrg(@CurrentUser() user: AuthUser) {
    return this.orgsService.getOrg(user.orgId);
  }

  @Patch('orgs/me')
  @Roles('ADMIN')
  async updateOrg(@Body() body: UpdateOrgDto, @CurrentUser() user: AuthUser) {
    return this.orgsService.updateOrg(user.orgId, body);
  }

  @Get('users')
  @Roles('ADMIN')
  async listUsers(@CurrentUser() user: AuthUser) {
    return this.orgsService.listUsers(user.orgId);
  }

  @Post('users')
  @Roles('ADMIN')
  async createUser(@Body() body: CreateUserDto, @CurrentUser() user: AuthUser) {
    return this.orgsService.createUser(user.orgId, body, user);
  }

  @Patch('users/:id')
  @Roles('ADMIN')
  async updateUser(
    @Param() params: UserIdParamDto,
    @Body() body: UpdateUserDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.orgsService.updateUser(user.orgId, params.id, body, user);
  }
}
