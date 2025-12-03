import { Module } from '@nestjs/common';
import { Client as MinioClient } from 'minio';
import { AppConfigModule } from '../config/config.module';
import { AppConfigService } from '../config/config.service';
import { OBJECT_STORAGE_CLIENT } from './object-storage.constants';
import { ObjectStorageService } from './object-storage.service';

@Module({
  imports: [AppConfigModule],
  providers: [
    {
      provide: OBJECT_STORAGE_CLIENT,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => {
        const objectStorage = config.objectStorage;
        const url = new URL(objectStorage.endpoint);
        const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
        const endPoint = url.hostname;
        const useSSL = url.protocol === 'https:';

        return new MinioClient({
          endPoint,
          port,
          useSSL,
          accessKey: objectStorage.accessKey,
          secretKey: objectStorage.secretKey,
        });
      },
    },
    ObjectStorageService,
  ],
  exports: [ObjectStorageService],
})
export class ObjectStorageModule {}
