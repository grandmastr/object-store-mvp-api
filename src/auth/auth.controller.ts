import { Body, Controller, Post } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../common/types/user-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthService } from './auth.service';
import { LoginDto, RefreshDto, VerifyOtpDto } from './dto/auth.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { UseGuards } from '@nestjs/common';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @ApiOperation({ summary: 'Login with email/password + device info' })
  @ApiBody({
    type: LoginDto,
    description: 'Email/password and device info',
    examples: {
      default: {
        summary: 'Standard login',
        value: {
          email: 'grandmastr@pipeops.io',
          password: 'grandmastr!',
          deviceName: 'iPhone',
          deviceType: 'IOS',
        },
      },
    },
  })
  @ApiOkResponse({
    description: 'Login success (non-MFA)',
    schema: {
      example: {
        accessToken: 'jwt.access.token',
        refreshToken: 'sessionId.secret',
        expiresIn: 900,
        refreshExpiresIn: 2592000,
        user: {
          id: 'user-id',
          orgId: 'org-id',
          email: 'grandmastr@pipeops.io',
          name: 'grandmastr',
          role: 'ADMIN',
        },
        mfaRequired: false,
      },
    },
  })
  @Post('login')
  async login(@Body() body: LoginDto) {
    return this.authService.login(body);
  }

  @ApiOperation({ summary: 'Verify MFA OTP for pending login' })
  @ApiBody({
    type: VerifyOtpDto,
    description: 'Pending token and OTP code',
    examples: {
      default: {
        summary: 'MFA verification',
        value: {
          pendingToken: 'pending.jwt.token',
          otpCode: '123456',
          deviceName: 'iPhone',
          deviceType: 'IOS',
        },
      },
    },
  })
  @ApiOkResponse({
    description: 'MFA verified',
    schema: {
      example: {
        accessToken: 'jwt.access.token',
        refreshToken: 'sessionId.secret',
        expiresIn: 900,
        refreshExpiresIn: 2592000,
        user: {
          id: 'user-id',
          orgId: 'org-id',
          email: 'grandmastr@pipeops.io',
          name: 'grandmastr',
          role: 'ADMIN',
        },
        mfaRequired: false,
      },
    },
  })
  @Post('verify-otp')
  async verifyOtp(@Body() body: VerifyOtpDto) {
    return this.authService.verifyOtp(body);
  }

  @ApiOperation({ summary: 'Refresh access/refresh tokens' })
  @ApiBody({
    type: RefreshDto,
    description: 'Refresh token',
    examples: {
      default: {
        summary: 'Refresh',
        value: { refreshToken: 'sessionId.secret' },
      },
    },
  })
  @ApiOkResponse({
    description: 'Tokens refreshed',
    schema: {
      example: {
        accessToken: 'jwt.access.token',
        refreshToken: 'new.sessionId.secret',
        expiresIn: 900,
        refreshExpiresIn: 2592000,
      },
    },
  })
  @Post('refresh')
  async refresh(@Body() body: RefreshDto) {
    return this.authService.refresh(body.refreshToken);
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  async logout(@CurrentUser() user: AuthUser) {
    await this.authService.logout(user.sessionId);
    return { ok: true };
  }
}
