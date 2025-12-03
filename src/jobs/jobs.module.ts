import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AppConfigModule } from '../config/config.module';
import { SharingModule } from '../sharing/sharing.module';
import { StorageModule } from '../storage/storage.module';
import { DatabaseModule } from '../database/database.module';
import { JobsService } from './jobs.service';

@Module({
  imports: [AppConfigModule, SharingModule, StorageModule, DatabaseModule, ScheduleModule],
  providers: [JobsService],
  exports: [JobsService],
})
export class JobsModule {}
