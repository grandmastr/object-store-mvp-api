# Project Implementation Guide (NestJS + MinIO)

**Status:** The NestJS service lives at the repo root (`src/`). The legacy Fastify MVP has moved to `legacy/fastify/` and is deprecated; legacy scripts remain under `fastify:*` if you need to run it.

## What’s been implemented
- **Framework & Storage**
  - NestJS service at root; MinIO SDK replaces AWS S3 client (`src/object-storage/*`).
  - Object keys follow `org/{orgId}/user/{userId}/yyyy/mm/dd/{uuid}`.
- **Config**
  - Central config (`src/config/*`) with Joi env validation; supports `NEST_PORT`/`API_PORT`, `DATABASE_URL`, `MINIO_*`/`OBJECT_STORAGE_*`, `JWT_*`.
- **Auth & Sessions**
  - JWT access/refresh, hashed refresh tokens, sessions persisted (Prisma).
  - MFA pending + `/auth/verify-otp` with `MFA_TEST_CODE` (env); device info tracked on login.
- **Admin/Tenancy**
  - Admin routes (`/admin/*`): org view/update, user list/create/update, role-guarded.
- **Drive**
  - List (cursor + Redis cache), create folder, upload session (presigned PUT), finalize (headObject, quota check, Redis lock), download/metadata with owner/admin/share access, rename/move with conflict checks, soft delete, trash list/restore/purge; EDIT-share allows mutations.
- **Sharing**
  - Create/update/revoke/delete/list shares with VIEW/VIEW_NO_DOWNLOAD/EDIT; target link (public), specific users (by email), or groups; public resolve returns presigned GET honoring permissions/expiry for link shares.
  - Rate limits on share create/public resolve; expired-share cleanup endpoint + scheduled job; audits for create/update/revoke/resolve.
- **Storage/Quotas**
  - Quota pre-check on upload session (declared size) and enforce actual size on finalize; usedBytes updates + StorageEvents.
  - Reconciliation helper to recompute org usage; storage summary cached in Redis.
- **Observability**
  - `/healthz` with DB/Redis/MinIO status; metrics module with Prometheus endpoint `/metrics`; request-id + structured winston logging; Swagger UI at `/docs`.
- **Jobs**
  - Scheduled expired share cleanup (hourly), org reconcile (daily), trash purge (daily).
- **Packaging & Tests**
  - Root `Dockerfile` builds Nest app (Debian slim + OpenSSL).
  - Jest setup with sample e2e tests for auth/login and drive folder create/list.
  - Seed script: `npm run seed` (org `pipeops`, user `grandmastr@pipeops.io` / `ChangeMe123!`).

## Key file refs
- Config: `src/config/configuration.ts`, `config.module.ts`, `validation.ts`
- Object storage (MinIO): `src/object-storage/object-storage.module.ts`, `object-storage.service.ts`
- Auth/Sessions: `src/auth/*`, `sessions/*`
- Admin/Tenancy: `src/orgs/*`
- Drive: `src/drive/*`
- Sharing: `src/sharing/*`
- Storage/quota: `src/storage/*`
- Jobs: `src/jobs/*`
- Metrics/health: `src/observability/*`, `health/health.controller.ts`
- Tests: `src/__tests__/*.spec.ts`, `jest.config.js`
- Docker: root `Dockerfile`

## How to run locally
```bash
# Env (example)
export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/mtn_drive
export MINIO_ENDPOINT=https://your-minio:9000
export MINIO_ACCESS_KEY=...
export MINIO_SECRET_KEY=...
export MINIO_BUCKET=...
export JWT_ACCESS_SECRET=change-me
export JWT_REFRESH_SECRET=change-me
export NEST_PORT=8085

npm install
npm run dev   # or NEST_PORT=3000 npm run dev
```

## Tests
```bash
npm test -- --runInBand
```

## Docker (Nest)
```bash
docker build -t mtn-drive-nest .
docker run -p 3000:8080 \
  -e PORT=8080 \
  -e DATABASE_URL=... \
  -e MINIO_ENDPOINT=... \
  -e MINIO_ACCESS_KEY=... \
  -e MINIO_SECRET_KEY=... \
  -e MINIO_BUCKET=... \
  -e JWT_ACCESS_SECRET=... \
  -e JWT_REFRESH_SECRET=... \
  -e MFA_TEST_CODE=... \
  mtn-drive-nest
```
For host Postgres/MinIO on macOS/Windows: use `--add-host=host.docker.internal:host-gateway` and set `DATABASE_URL` to `host.docker.internal`.

## Progress log (NestJS)
- Added developer-facing API guide (`docs.md`) with request/response examples for all NestJS endpoints.
- Removed legacy Fastify docs to avoid confusion (Fastify code still lives under `legacy/fastify/`).
- MinIO uploads failing with “S3 API Requests must be made to API port” were traced to pointing at the MinIO console ingress; use the API host (e.g., `direct-astral.pipeops.app:443`) and avoid console endpoints.
