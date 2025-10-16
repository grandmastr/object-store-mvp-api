export interface MinioConfig {
  endpoint: string;
  port: number;
  useSSL: boolean;
  accessKey: string;
  secretKey: string;
  bucket: string;
  uploadUrlExpirySeconds: number;
  downloadUrlExpirySeconds: number;
}

export interface AuthConfig {
  username: string;
  password: string;
  jwtSecret: string;
  tokenExpirySeconds: number;
}

export interface ServerConfig {
  port: number;
  host: string;
  logLevel: string;
}

export interface AppConfig {
  server: ServerConfig;
  auth: AuthConfig;
  minio: MinioConfig;
}

const parseNumber = (value: string | undefined, fallback: number): number => {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const parseBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
};

const readRequired = (key: string, value: string | undefined): string => {
  if (!value) {
    throw new Error(`Environment variable ${key} is required.`);
  }
  return value;
};

export const loadConfig = (): AppConfig => {
  const {
    PORT,
    HOST,
    LOG_LEVEL,
    MINIO_ENDPOINT,
    MINIO_PORT,
    MINIO_USE_SSL,
    MINIO_ACCESS_KEY,
    MINIO_SECRET_KEY,
    MINIO_BUCKET,
    BUCKET,
    MINIO_UPLOAD_EXPIRY_SECONDS,
    MINIO_DOWNLOAD_EXPIRY_SECONDS,
    DEMO_USERNAME,
    DEMO_PASSWORD,
    JWT_SECRET,
    JWT_EXPIRES_IN_SECONDS,
  } = process.env;

  const bucket = MINIO_BUCKET ?? BUCKET ?? 'drive-demo';

  if (!bucket) {
    throw new Error('Environment variable MINIO_BUCKET (or legacy BUCKET) is required.');
  }

  return {
    server: {
      port: parseNumber(PORT, 8080),
      host: HOST ?? '0.0.0.0',
      logLevel: LOG_LEVEL ?? 'info',
    },
    auth: {
      username: readRequired('DEMO_USERNAME', DEMO_USERNAME ?? 'demo'),
      password: readRequired('DEMO_PASSWORD', DEMO_PASSWORD ?? 'passw0rd'),
      jwtSecret: readRequired('JWT_SECRET', JWT_SECRET ?? 'change-me'),
      tokenExpirySeconds: parseNumber(JWT_EXPIRES_IN_SECONDS, 3600),
    },
    minio: {
      endpoint: readRequired('MINIO_ENDPOINT', MINIO_ENDPOINT),
      port: parseNumber(MINIO_PORT, 443),
      useSSL: parseBoolean(MINIO_USE_SSL, true),
      accessKey: readRequired('MINIO_ACCESS_KEY', MINIO_ACCESS_KEY),
      secretKey: readRequired('MINIO_SECRET_KEY', MINIO_SECRET_KEY),
      bucket,
      uploadUrlExpirySeconds: parseNumber(MINIO_UPLOAD_EXPIRY_SECONDS, 900),
      downloadUrlExpirySeconds: parseNumber(MINIO_DOWNLOAD_EXPIRY_SECONDS, 900),
    },
  };
};
