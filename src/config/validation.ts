import * as Joi from 'joi';

export const validationSchema = Joi.object({
  PORT: Joi.number().optional(),
  NEST_PORT: Joi.number().optional(),
  API_PORT: Joi.number().optional(),
  HOST: Joi.string().optional(),
  LOG_LEVEL: Joi.string().optional(),

  DATABASE_URL: Joi.string().uri().required(),

  REDIS_URL: Joi.string().uri().optional(),

  MINIO_ENDPOINT: Joi.string().required(),
  MINIO_PORT: Joi.number().optional(),
  MINIO_USE_SSL: Joi.boolean().optional(),
  MINIO_ACCESS_KEY: Joi.string().required(),
  MINIO_SECRET_KEY: Joi.string().required(),
  MINIO_BUCKET: Joi.string().required(),

  OBJECT_STORAGE_ENDPOINT: Joi.string().optional(),
  OBJECT_STORAGE_PORT: Joi.number().optional(),
  OBJECT_STORAGE_ACCESS_KEY: Joi.string().optional(),
  OBJECT_STORAGE_SECRET_KEY: Joi.string().optional(),
  OBJECT_STORAGE_BUCKET: Joi.string().optional(),

  JWT_ACCESS_SECRET: Joi.string().required(),
  JWT_REFRESH_SECRET: Joi.string().required(),
  JWT_EXPIRES_IN_SECONDS: Joi.number().optional(),
  MFA_TEST_CODE: Joi.string().optional(),

  PUBLIC_BASE_URL: Joi.string().optional(),

  WEBAUTHN_RP_ID: Joi.string().optional(),
  WEBAUTHN_RP_NAME: Joi.string().optional(),
  WEBAUTHN_ORIGINS: Joi.string().optional(), // comma separated
  WEBAUTHN_TIMEOUT_MS: Joi.number().optional(),

  ENCRYPTION_KEY: Joi.string().optional(), // base64-encoded 32 bytes for AES-256-GCM
});
