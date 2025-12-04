import { Injectable, UnauthorizedException } from '@nestjs/common';
import { randomBytes, createCipheriv, createDecipheriv, CipherGCM, DecipherGCM } from 'crypto';
import { AppConfigService } from '../config/config.service';

export interface WrappedDek {
  encryptedDek: Buffer;
  dekIv: Buffer;
  dekTag: Buffer;
  kekVersion: number;
  algorithm: string;
  version: number;
}

export interface FileEncryptionContext {
  dek: Buffer;
  fileIv: Buffer;
  cipher: CipherGCM;
}

@Injectable()
export class EncryptionService {
  constructor(private readonly config: AppConfigService) {}

  private get kek(): Buffer {
    const key = this.config.encryption.key;
    if (!key) {
      throw new UnauthorizedException('Encryption key not configured');
    }
    const buf = Buffer.from(key, 'base64');
    if (buf.length !== 32) {
      throw new UnauthorizedException('Encryption key must be 32 bytes (base64-encoded)');
    }
    return buf;
  }

  private get algorithm(): string {
    return this.config.encryption.algorithm ?? 'AES-256-GCM';
  }

  private get version(): number {
    return this.config.encryption.version ?? 1;
  }

  generateDek(): Buffer {
    return randomBytes(32);
  }

  wrapDek(dek: Buffer): WrappedDek {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.kek, iv);
    const encrypted = Buffer.concat([cipher.update(dek), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      encryptedDek: encrypted,
      dekIv: iv,
      dekTag: tag,
      kekVersion: 1,
      algorithm: this.algorithm,
      version: this.version,
    };
  }

  unwrapDek(wrapped: WrappedDek): Buffer {
    const decipher = createDecipheriv('aes-256-gcm', this.kek, wrapped.dekIv);
    decipher.setAuthTag(wrapped.dekTag);
    const decrypted = Buffer.concat([decipher.update(wrapped.encryptedDek), decipher.final()]);
    return decrypted;
  }

  createFileEncryption(dek: Buffer): FileEncryptionContext {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', dek, iv) as CipherGCM;
    return { dek, fileIv: iv, cipher };
  }

  createFileDecryption(dek: Buffer, fileIv: Buffer, fileTag: Buffer): DecipherGCM {
    const decipher = createDecipheriv('aes-256-gcm', dek, fileIv) as DecipherGCM;
    decipher.setAuthTag(fileTag);
    return decipher;
  }
}
