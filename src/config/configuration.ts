import { AppConfig } from './config.types';

const parseNumber = (value: string | undefined, fallback: number): number => {
  if (value === undefined) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const parseBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
};

const parseCors = (value: string | undefined): string[] | true => {
  if (!value) return true;
  const parts = value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length ? parts : true;
};

const buildEndpoint = (host: string | undefined, port: number, useSSL: boolean): string => {
  const scheme = useSSL ? 'https' : 'http';
  if (!host) {
    return `${scheme}://localhost:${port}`;
  }
  return `${scheme}://${host}${port ? `:${port}` : ''}`;
};

const configuration = (): AppConfig => {
  const {
    PORT,
    NEST_PORT,
    API_PORT,
    HOST,
    LOG_LEVEL,
    CORS_ORIGINS,
    CORS_ORIGIN,
    OBJECT_STORAGE_ENDPOINT,
    OBJECT_STORAGE_PORT,
    OBJECT_STORAGE_REGION,
    OBJECT_STORAGE_FORCE_PATH_STYLE,
    OBJECT_STORAGE_ACCESS_KEY,
    OBJECT_STORAGE_SECRET_KEY,
    OBJECT_STORAGE_BUCKET,
    OBJECT_STORAGE_UPLOAD_EXPIRY_SECONDS,
    OBJECT_STORAGE_DOWNLOAD_EXPIRY_SECONDS,
    MINIO_ENDPOINT,
    MINIO_PORT,
    MINIO_USE_SSL,
    MINIO_ACCESS_KEY,
    MINIO_SECRET_KEY,
    MINIO_BUCKET,
    MINIO_UPLOAD_EXPIRY_SECONDS,
    MINIO_DOWNLOAD_EXPIRY_SECONDS,
    BUCKET,
    OBJECT_STORAGE_USE_SSL,
    DATABASE_URL,
    REDIS_URL,
    JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET,
    JWT_SECRET,
    JWT_EXPIRES_IN_SECONDS,
    MFA_TEST_CODE,
    PUBLIC_BASE_URL,
    WEBAUTHN_RP_ID,
    WEBAUTHN_RP_NAME,
    WEBAUTHN_ORIGINS,
    WEBAUTHN_TIMEOUT_MS,
    ENCRYPTION_KEY,
  } = process.env;

  const useSSL = parseBoolean(
    OBJECT_STORAGE_USE_SSL ?? MINIO_USE_SSL,
    true,
  );

  const objectStorageHost = OBJECT_STORAGE_ENDPOINT ?? MINIO_ENDPOINT;
  const objectStoragePort = parseNumber(
    OBJECT_STORAGE_PORT ?? MINIO_PORT,
    useSSL ? 443 : 9000,
  );

  const bucket = OBJECT_STORAGE_BUCKET ?? MINIO_BUCKET ?? BUCKET ?? 'drive-demo';
  const region = OBJECT_STORAGE_REGION ?? 'us-east-1';

  return {
    server: {
      host: HOST ?? '0.0.0.0',
      port: parseNumber(NEST_PORT ?? API_PORT ?? PORT, 8080),
      logLevel: LOG_LEVEL ?? 'info',
      corsOrigins: parseCors(CORS_ORIGINS ?? CORS_ORIGIN),
    },
    objectStorage: {
      endpoint: buildEndpoint(objectStorageHost, objectStoragePort, useSSL),
      region,
      bucket,
      accessKey: OBJECT_STORAGE_ACCESS_KEY ?? MINIO_ACCESS_KEY ?? '',
      secretKey: OBJECT_STORAGE_SECRET_KEY ?? MINIO_SECRET_KEY ?? '',
      forcePathStyle: parseBoolean(OBJECT_STORAGE_FORCE_PATH_STYLE, true),
      uploadUrlExpirySeconds: parseNumber(
        OBJECT_STORAGE_UPLOAD_EXPIRY_SECONDS ?? MINIO_UPLOAD_EXPIRY_SECONDS,
        900,
      ),
      downloadUrlExpirySeconds: parseNumber(
        OBJECT_STORAGE_DOWNLOAD_EXPIRY_SECONDS ?? MINIO_DOWNLOAD_EXPIRY_SECONDS,
        900,
      ),
    },
    database: {
      url: DATABASE_URL,
    },
    redis: {
      url: REDIS_URL,
    },
    auth: {
      jwtAccessSecret: JWT_ACCESS_SECRET ?? JWT_SECRET ?? 'replace-me',
      jwtRefreshSecret: JWT_REFRESH_SECRET ?? JWT_SECRET ?? 'replace-me',
      accessTokenTtlSeconds: parseNumber(JWT_EXPIRES_IN_SECONDS, 900),
      refreshTokenTtlSeconds: 60 * 60 * 24 * 30,
      mfaTestCode: MFA_TEST_CODE ?? '000000',
    },
    publicBaseUrl: PUBLIC_BASE_URL,
    webauthn: {
      rpId: WEBAUTHN_RP_ID,
      rpName: WEBAUTHN_RP_NAME ?? 'MTN Drive',
      origins: WEBAUTHN_ORIGINS ? WEBAUTHN_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean) : [],
      timeoutMs: parseNumber(WEBAUTHN_TIMEOUT_MS, 60000),
    },
    encryption: {
      key: ENCRYPTION_KEY,
      algorithm: 'AES-256-GCM',
      version: 1,
    },
  };
};

export default configuration;
