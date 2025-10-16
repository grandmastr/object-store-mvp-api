# Object Store Backend

This document provides a comprehensive guide to the Fastify + MinIO backend that powers the object-store MVP. It focuses on environment setup, runtime expectations, and the object-drive API contract (folder/file browsing, upload, download, metadata). Authentication is documented separately and intentionally omitted here.

## 1. Architecture Overview

- **Fastify HTTP server** (TypeScript) – exposes REST endpoints, validates payloads, and proxies requests to MinIO.
- **MinIO object storage** – acts as the durable store. All folder semantics are implemented via object prefixes and zero-byte directory markers.
- **Client (Expo app or tooling)** – consumes the REST API, uses pre-signed URLs for direct PUT/GET traffic to MinIO, and receives metadata from the backend.

## 2. Requirements

| Component | Notes |
| --- | --- |
| Node.js | v18+ recommended (for native fetch, top-level await, and ES2022 target). |
| MinIO bucket | Must exist ahead of time (e.g., `drive-demo`). |
| MinIO credentials | Access key + secret key with `ListBucket`, `GetObject`, `PutObject` permissions on the bucket. |
| Network | Fastify host must reach the MinIO endpoint/port configured. |

## 3. Environment Configuration

Create a `.env` file inside `server/` (already scaffolded) or export variables in your shell. Key variables:

| Variable | Description | Example |
| --- | --- | --- |
| `PORT` | HTTP port Fastify listens on. | `8080` |
| `HOST` | Bind address. | `0.0.0.0` |
| `LOG_LEVEL` | Pino logger level (`fatal`, `error`, `warn`, `info`, `debug`, `trace`). | `info` |
| `CORS_ORIGINS` | Comma-separated allowed origins or `*`. | `https://app.example.com` |
| `MINIO_ENDPOINT` | Hostname or IP of MinIO (no scheme). | `minio.example.com` |
| `MINIO_PORT` | MinIO port. | `443` |
| `MINIO_USE_SSL` | `true` if MinIO serves HTTPS, else `false`. | `true` |
| `MINIO_ACCESS_KEY` | Access key issued by MinIO. | `AKIA...` |
| `MINIO_SECRET_KEY` | Secret key issued by MinIO. | `abcd1234...` |
| `MINIO_BUCKET` | Bucket backing the drive (legacy name `BUCKET` also supported). | `drive-demo` |
| `MINIO_UPLOAD_EXPIRY_SECONDS` | Lifetime (seconds) of presigned PUT URLs. | `900` |
| `MINIO_DOWNLOAD_EXPIRY_SECONDS` | Lifetime (seconds) of presigned GET URLs. | `900` |

> ⚠️ Replace placeholder values (`REPLACE_ME`) in `.env` with real MinIO credentials before running the server.

## 4. Installing & Running

```bash
cd server/
npm install            # once, to install dependencies
npm run dev            # starts Fastify with tsx watch mode
# or
npm run build          # type-check & emit JS into dist/
npm start              # runs compiled JS (after build)
```

`npm run dev` is ideal for local development; `npm run build` + `npm start` is closer to production.

## 5. API Surface (Object Operations)

All routes are registered in `server/src/routes/drive.ts`. Authentication/authorization policies are assumed to be handled upstream of these docs.

### 5.1 List Folder Contents

```
GET /drive/list?prefix=<prefix>&limit=<n>&cursor=<cursor>
```

- `prefix` (optional): folder prefix to list. Defaults to root. Automatically normalized to include trailing `/` when present.
- `limit` (optional): maximum combined folders + objects returned (1–1000, default 100).
- `cursor` (optional): resume token from a previous response.

**Response**
```json
{
  "prefix": "u/demo/",
  "folders": [ { "name": "Photos", "key": "u/demo/Photos/", "isFolder": true } ],
  "objects": [ { "name": "invoice.pdf", "key": "u/demo/invoice.pdf", "size": 234567, "updatedAt": "2025-10-14T10:23:45.000Z" } ],
  "cursor": null
}
```

- Folders are sorted alphabetically before objects; objects sorted alphabetically.
- `cursor` is `null` when no further results are available.

### 5.2 Create Folder

```
POST /drive/create-folder
Content-Type: application/json
```

Body:
```json
{
  "parentPrefix": "u/demo/",
  "name": "New Folder"
}
```

Rules:
- `name` must be non-empty and cannot contain `/`.
- Backend writes a zero-byte object at `<parentPrefix><name>/` with content type `application/x-directory`.

Response: `201 Created`
```json
{
  "name": "New Folder",
  "key": "u/demo/New Folder/",
  "isFolder": true
}
```

### 5.3 Generate Upload URL

```
POST /drive/upload-url
Content-Type: application/json
```

Body:
```json
{
  "key": "u/demo/Notes/myfile.txt",
  "contentType": "text/plain"
}
```

- `key` is required. Validation ensures a non-empty string.
- `contentType` is optional; if provided it will be included in the returned headers.

Response:
```json
{
  "uploadUrl": "https://minio.example.com/drive-demo/u/demo/Notes/myfile.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&...",
  "headers": {
    "Content-Type": "text/plain"
  },
  "expiresIn": 900
}
```

Use `PUT uploadUrl` with the specified headers to stream the file directly to MinIO. The backend does **not** proxy file bytes.

### 5.4 Finalize Upload

```
POST /drive/finalize
Content-Type: application/json
```

Body:
```json
{
  "key": "u/demo/Notes/myfile.txt"
}
```

- Confirms the upload completed and retrieves the latest metadata via `statObject`.

Response:
```json
{
  "ok": true,
  "etag": "\"abc123\"",
  "size": 1234,
  "updatedAt": "2025-10-14T10:24:01.000Z"
}
```

### 5.5 Generate Download URL

```
GET /drive/download-url?key=<key>&disposition=<inline|attachment>
```

- `key` is required.
- `disposition` defaults to `inline`. Set to `attachment` to force downloads.

Response:
```json
{
  "url": "https://minio.example.com/drive-demo/u/demo/invoice.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&...",
  "expiresIn": 900,
  "contentType": "application/pdf",
  "contentLength": 234567,
  "etag": "\"abc123\""
}
```

Clients should perform a `GET` on the returned `url` to retrieve the file bytes directly from MinIO.

### 5.6 Get Object Metadata

```
GET /drive/metadata?key=<key>
```

Response:
```json
{
  "key": "u/demo/invoice.pdf",
  "name": "invoice.pdf",
  "size": 234567,
  "etag": "\"abc123\"",
  "updatedAt": "2025-10-13T18:11:30.000Z",
  "contentType": "application/pdf",
  "meta": {
    "content-type": "application/pdf",
    "x-amz-meta-custom": "example"
  }
}
```

Metadata keys are normalized to lowercase. The response mirrors MinIO’s `statObject` output plus friendly fields (`name`, `contentType`).

## 6. Folder Semantics

- Folder creation uses zero-byte objects whose keys end in `/`.
- Listing relies on `listObjectsV2` with `recursive=false`; MinIO emits `prefix` entries for “folders” and `name` entries for files.
- Deleting folders is not implemented in this MVP. To remove a folder, delete its marker object plus contained objects via tooling or future API extensions.

## 7. Upload/Download Flow Summary

1. **Upload**: client requests `POST /drive/upload-url` → receives `uploadUrl` + headers → performs `PUT` directly to MinIO → calls `POST /drive/finalize` to surface metadata and drive UI state.
2. **Download/Preview**: client requests `GET /drive/download-url` → receives short-lived `url` → fetches bytes directly → optional `GET /drive/metadata` for detail panels.

This pattern ensures large transfers bypass the backend server entirely, minimizing latency and load.

## 8. Error Handling

- Validation failures return `400 Bad Request` with descriptive messages (Fastify `httpErrors.badRequest`).
- Missing objects return `404 Not Found` propagated from MinIO exceptions.
- Unexpected MinIO client errors bubble up as `500 Internal Server Error` (caller should surface a retry prompt).
- Logging uses Pino; inspect console output for request IDs and error context when debugging.

## 9. Extensibility Notes

- Additional operations (rename, delete, share links) can be layered on top of the existing `MinioService` pattern.
- If you plan to switch away from long-lived credentials, encapsulate the change inside `minioPlugin` to avoid touching route handlers.
- Consider adding rate limiting or auditing once real users access the system.

---

For questions about authentication, JWT issuance, or demo credentials, refer to the dedicated Auth documentation once available.
