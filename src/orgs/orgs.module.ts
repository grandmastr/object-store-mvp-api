import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { RolesGuard } from '../common/guards/roles.guard';
import { OrgsController } from './orgs.controller';
import { OrgsService } from './orgs.service';
import { AppConfigModule } from '../config/config.module';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

@Module({
  imports: [AuthModule, DatabaseModule, AppConfigModule],
  controllers: [OrgsController],
  providers: [OrgsService, RolesGuard, JwtAuthGuard],
})
export class OrgsModule {}
