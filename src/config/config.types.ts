export interface ServerConfig {
  host: string;
  port: number;
  corsOrigins: string[] | true;
  logLevel: string;
}

export interface ObjectStorageConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  forcePathStyle: boolean;
  uploadUrlExpirySeconds: number;
  downloadUrlExpirySeconds: number;
}

export interface DatabaseConfig {
  url?: string;
}

export interface RedisConfig {
  url?: string;
}

export interface AuthConfig {
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  mfaTestCode: string;
}

export interface WebAuthnConfig {
  rpId?: string;
  rpName?: string;
  origins: string[];
  timeoutMs: number;
}

export interface EncryptionConfig {
  key?: string; // base64 encoded 32 bytes
  algorithm: string;
  version: number;
}

export interface AppConfig {
  server: ServerConfig;
  objectStorage: ObjectStorageConfig;
  database: DatabaseConfig;
  redis: RedisConfig;
  auth: AuthConfig;
  publicBaseUrl?: string;
  webauthn: WebAuthnConfig;
  encryption: EncryptionConfig;
}
