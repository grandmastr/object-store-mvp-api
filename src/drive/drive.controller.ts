import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  CreateFolderDto,
  CreateUploadSessionDto,
  DownloadUrlQueryDto,
  FinalizeUploadDto,
  ListItemsQueryDto,
  ListView,
  DownloadDisposition,
} from './dto/drive.dto';
import { DriveService } from './drive.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthUser } from '../common/types/user-context';
import { ListSharedQueryDto } from './dto/shared.dto';
import { EncryptedUploadDto } from './dto/encrypted-upload.dto';
import { FileInterceptor } from '@nestjs/platform-express';
import { UseInterceptors, UploadedFile, Res } from '@nestjs/common';
import { Response, Express } from 'express';

@ApiTags('Drive')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('drive')
export class DriveController {
  constructor(private readonly driveService: DriveService) {}

  @Get('items')
  @ApiOperation({ summary: 'List items' })
  @ApiQuery({ name: 'parentId', required: false })
  @ApiQuery({ name: 'view', required: false, enum: ListView })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiOkResponse({
    description: 'List items',
    schema: {
      example: {
        items: [
          { id: 'item-id', name: 'Docs', type: 'FOLDER', parentId: null, updatedAt: '2025-01-01T00:00:00Z' },
        ],
        nextCursor: null,
      },
    },
  })
  async listItems(@Query() query: ListItemsQueryDto, @CurrentUser() user: AuthUser) {
    return this.driveService.listItems(query, user);
  }

  @Get('shared')
  @ApiOperation({ summary: 'List items shared with current user' })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async listShared(@Query() query: ListSharedQueryDto, @CurrentUser() user: AuthUser) {
    return this.driveService.listSharedWithMe(query, user);
  }

  @Get('stats')
  @ApiOperation({ summary: 'Stats counts for files/folders/shared' })
  async getStats(@CurrentUser() user: AuthUser) {
    return this.driveService.getStats(user);
  }

  @Post('folders')
  @ApiOperation({ summary: 'Create folder' })
  @ApiBody({ type: CreateFolderDto })
  @ApiOkResponse({
    description: 'Folder created',
    schema: {
      example: { id: 'folder-id', name: 'Docs', parentId: null, type: 'FOLDER', createdAt: '2025-01-01T00:00:00Z' },
    },
  })
  async createFolder(@Body() body: CreateFolderDto, @CurrentUser() user: AuthUser) {
    return this.driveService.createFolder(body, user);
  }

  @Post('upload-sessions')
  @ApiOperation({ summary: 'Create upload session (presigned PUT)' })
  @ApiBody({ type: CreateUploadSessionDto })
  @ApiOkResponse({
    description: 'Upload session created',
    schema: {
      example: {
        fileId: 'item-id',
        storageKey: 'org/orgId/user/userId/2025/01/01/uuid',
        uploadUrl: 'https://minio/upload-url',
        headers: { 'Content-Type': 'application/pdf' },
        expiresIn: 900,
      },
    },
  })
  async createUploadSession(@Body() body: CreateUploadSessionDto, @CurrentUser() user: AuthUser) {
    return this.driveService.createUploadSession(body, user);
  }

  @Post('upload-encrypted')
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Upload file with server-side envelope encryption (no presign)' })
  @ApiBody({ type: EncryptedUploadDto })
  async uploadEncrypted(
    @Body() body: EncryptedUploadDto,
    @UploadedFile() file: any,
    @CurrentUser() user: AuthUser,
  ) {
    return this.driveService.uploadEncrypted(body, file, user);
  }

  @Post('upload-complete')
  @ApiOperation({ summary: 'Finalize upload (quota update + headObject)' })
  @ApiBody({ type: FinalizeUploadDto })
  @ApiOkResponse({
    description: 'Upload finalized',
    schema: {
      example: {
        ok: true,
        etag: 'etag-value',
        size: 1024,
        updatedAt: '2025-01-01T00:00:00Z',
      },
    },
  })
  async finalizeUpload(@Body() body: FinalizeUploadDto, @CurrentUser() user: AuthUser) {
    return this.driveService.finalizeUpload(body, user);
  }

  @Get('items/:id/download-url')
  @ApiOperation({ summary: 'Create download URL' })
  @ApiQuery({ name: 'disposition', required: false, enum: DownloadDisposition })
  @ApiOkResponse({
    description: 'Presigned download URL',
    schema: {
      example: {
        url: 'https://minio/download-url',
        expiresIn: 900,
        contentType: 'application/pdf',
        contentLength: 1024,
        etag: 'etag',
      },
    },
  })
  async createDownloadUrl(
    @Param('id') id: string,
    @Query() query: DownloadUrlQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.driveService.createDownloadUrl(id, query.disposition, user);
  }

  @Get('items/:id/download-encrypted')
  @ApiOperation({ summary: 'Download file (server-side decrypt if encrypted)' })
  async downloadEncrypted(@Param('id') id: string, @CurrentUser() user: AuthUser, @Res() res: Response) {
    return this.driveService.downloadEncrypted(id, user, res);
  }

  @Get('items/:id/preview-url')
  @ApiOperation({ summary: 'Create preview URL (inline)' })
  @ApiOkResponse({
    description: 'Presigned preview URL',
    schema: {
      example: {
        url: 'https://minio/download-inline-url',
        expiresIn: 900,
        contentType: 'image/png',
        contentLength: 1024,
        etag: 'etag',
      },
    },
  })
  async createPreviewUrl(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.driveService.createPreviewUrl(id, user);
  }

  @Get('items/:id/metadata')
  @ApiOperation({ summary: 'Get object metadata (headObject)' })
  @ApiOkResponse({
    description: 'Object metadata',
    schema: {
      example: {
        key: 'org/orgId/user/userId/2025/01/01/uuid',
        contentType: 'application/pdf',
        contentLength: 1024,
        etag: 'etag',
        lastModified: '2025-01-01T00:00:00Z',
      },
    },
  })
  async getMetadata(@Param('id') id?: string, @CurrentUser() user?: AuthUser) {
    if (!id) {
      throw new BadRequestException('id is required');
    }
    return this.driveService.getMetadata(id, user!);
  }

  @Delete('items/:id')
  @ApiOperation({ summary: 'Soft delete item or folder' })
  @ApiOkResponse({ description: 'Delete result', schema: { example: { deleted: true, removedObjects: 1 } } })
  async deleteItem(
    @Param('id') id?: string,
    @Query('isFolder') isFolder?: string,
    @CurrentUser() user?: AuthUser,
  ) {
    if (!id) {
      throw new BadRequestException('id is required');
    }
    const folderFlag = ['1', 'true', 'yes', 'on'].includes((isFolder ?? '').toLowerCase());
    return this.driveService.deleteItem(id, folderFlag, user!);
  }

  @Patch('items/:id')
  @ApiOperation({ summary: 'Update item name/star/move' })
  async updateItem(@Param('id') id: string, @Body() body: any, @CurrentUser() user: AuthUser) {
    if (!id) {
      throw new BadRequestException('id is required');
    }
    return this.driveService.updateItem(id, body, user);
  }

  @Get('trash')
  @ApiOperation({ summary: 'List trashed items' })
  @ApiOkResponse({
    description: 'Trash list',
    schema: {
      example: {
        items: [{ id: 'item-id', name: 'old.pdf', type: 'FILE', deletedAt: '2025-01-01T00:00:00Z' }],
        nextCursor: null,
      },
    },
  })
  async listTrash(
    @Query('limit') limit?: number,
    @Query('cursor') cursor?: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.driveService.listTrash(user!, limit, cursor);
  }

  @Post('trash/:id/restore')
  @ApiOperation({ summary: 'Restore trashed item' })
  @ApiOkResponse({
    description: 'Restored item',
    schema: {
      example: {
        id: 'item-id',
        name: 'restored.pdf',
        parentId: null,
        type: 'FILE',
        updatedAt: '2025-01-01T00:00:00Z',
      },
    },
  })
  async restoreItem(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.driveService.restoreItem(id, user);
  }

  @Delete('trash')
  @ApiOperation({ summary: 'Purge trashed items older than retention' })
  @ApiOkResponse({ description: 'Purge result', schema: { example: { purged: 2 } } })
  async purgeTrash(@CurrentUser() user: AuthUser) {
    return this.driveService.purgeOldTrash(user);
  }

  @Delete('trash/:id')
  @ApiOperation({ summary: 'Permanently delete a trashed item' })
  @ApiOkResponse({ description: 'Purge result', schema: { example: { purged: 1 } } })
  async purgeItem(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.driveService.purgeItem(id, user);
  }
}
