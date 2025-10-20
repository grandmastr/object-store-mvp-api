# Object Store Backend

Fastify backend that fronts MinIO for the Expo object-store MVP. It exposes a hard-coded demo user, issues JWTs, and returns pre-signed URLs so the mobile client can upload/download objects securely without embedding MinIO credentials.

## Scripts

```bash
npm install      # install dependencies (first run)
npm run dev      # start Fastify with hot reload (tsx)
npm run build    # type-check and emit JS to dist/
npm start        # run the compiled server (after build)
```

## Required environment

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | HTTP port | `8080` |
| `HOST` | Bind address | `0.0.0.0` |
| `LOG_LEVEL` | Fastify logger level | `info` |
| `CORS_ORIGINS` | Comma separated origin allow list | `*` |
| `MINIO_ENDPOINT` | MinIO host (no protocol) | — |
| `MINIO_PORT` | MinIO port | `443` |
| `MINIO_USE_SSL` | `true` if MinIO uses HTTPS | `true` |
| `MINIO_ACCESS_KEY` | MinIO access key | — |
| `MINIO_SECRET_KEY` | MinIO secret | — |
| `MINIO_BUCKET` (`BUCKET`) | Target bucket for drive objects | — |
| `MINIO_UPLOAD_EXPIRY_SECONDS` | PUT URL lifetime | `900` |
| `MINIO_DOWNLOAD_EXPIRY_SECONDS` | GET URL lifetime | `900` |
| `DEMO_USERNAME` | Demo user name | `demo` |
| `DEMO_PASSWORD` | Demo user password | `passw0rd` |
| `JWT_SECRET` | Secret for signing demo tokens | `change-me` |
| `JWT_EXPIRES_IN_SECONDS` | Token lifetime | `86400` |

Create a `.env` (or export variables) before starting the server. Example:

```env
MINIO_ENDPOINT=minio.example.com
MINIO_PORT=443
MINIO_USE_SSL=true
MINIO_ACCESS_KEY=ROOTACCESSKEY
MINIO_SECRET_KEY=ROOTSECRETKEY
MINIO_BUCKET=drive-demo
DEMO_USERNAME=demo
DEMO_PASSWORD=passw0rd
JWT_SECRET=my-demo-secret
```

## HTTP API

All responses are JSON and expect `Authorization: Bearer <token>` once logged in.

- `POST /login` → `{ token, expiresIn }`
- `GET /drive/list?prefix=&limit=&cursor=` → list folders and objects under a prefix.
- `POST /drive/create-folder` → create a zero-byte folder marker.
- `POST /drive/upload-url` → create a pre-signed PUT URL for uploads.
- `POST /drive/finalize` → confirm upload and return metadata summary.
- `GET /drive/download-url?key=&disposition=` → pre-signed GET download link.
- `GET /drive/metadata?key=` → object metadata (size, etag, content type).
- `GET /health` → service health probe.

## Development notes

- JWT payload only contains `{ user }`; tokens expire after `JWT_EXPIRES_IN_SECONDS`.
- Folder prefixes are normalised to include trailing `/` and list endpoints cap results at 1,000 items per request.
- The MinIO SDK handles URL signing; the mobile client uploads/downloads using the returned URLs.
