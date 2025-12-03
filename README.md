# MTN Drive Backend (NestJS primary)

The NestJS service now lives at the repo root (`src/*`). The original Fastify MVP has been moved to `legacy/fastify` and is kept only for reference/legacy testing (see `fastify:*` scripts).

## Quick start (Nest)

```bash
npm install

# run Nest (uses PORT/NEST_PORT/API_PORT)
npm run dev
# or
npm run build
npm start
```

## Required environment (Nest)

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` / `NEST_PORT` / `API_PORT` | HTTP port | `8080` |
| `HOST` | Bind address | `0.0.0.0` |
| `LOG_LEVEL` | Logger level | `info` |
| `DATABASE_URL` | Postgres connection string | — (required) |
| `MINIO_ENDPOINT` | MinIO host (no protocol) | — (required) |
| `MINIO_PORT` | MinIO port | `443` |
| `MINIO_USE_SSL` | Use HTTPS to MinIO | `true` |
| `MINIO_ACCESS_KEY` | MinIO access key | — (required) |
| `MINIO_SECRET_KEY` | MinIO secret key | — (required) |
| `MINIO_BUCKET` | Bucket name | — (required) |
| `JWT_ACCESS_SECRET` | Access token signing secret | — (required) |
| `JWT_REFRESH_SECRET` | Refresh/session secret | — (required) |
| `MFA_TEST_CODE` | OTP code for test MFA flow | `000000` |

Other supported variables: `CORS_ORIGINS`, `OBJECT_STORAGE_*` aliases, `PUBLIC_BASE_URL`, `REDIS_URL`.

## Docker (Nest)

Root `Dockerfile` builds the Nest API:
```bash
docker build -t mtn-drive-nest .
docker run -p 3000:8080 \
  -e PORT=8080 \
  -e DATABASE_URL=postgresql://postgres:postgres@host:5432/mtn_drive \
  -e MINIO_ENDPOINT=... \
  -e MINIO_ACCESS_KEY=... \
  -e MINIO_SECRET_KEY=... \
  -e MINIO_BUCKET=... \
  -e JWT_ACCESS_SECRET=... \
  -e JWT_REFRESH_SECRET=... \
  mtn-drive-nest
```
For local Postgres/MinIO on macOS/Windows add `--add-host=host.docker.internal:host-gateway` and point env vars at `host.docker.internal`.

## Legacy Fastify MVP

The Fastify implementation lives in `legacy/fastify/` for reference. Use the legacy scripts if you need it:
```bash
npm run fastify:install
npm run fastify:dev
npm run fastify:build
npm run fastify:start
```
It exposes `/login`, `/drive/*`, `/health` against MinIO with a hard-coded demo user. New work should target the NestJS service. 
