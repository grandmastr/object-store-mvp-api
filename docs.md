# NestJS Object Store – API Integration Guide

Scope: everything a client developer needs to call the current NestJS API (MinIO-backed). All endpoints below are live in `src/`. Legacy Fastify docs were removed.

## Runtime & Configuration (what clients should know)
- Base URL: determined by deploy; Swagger available at `/docs`.
- Auth: Bearer JWT required for all private routes. Access token TTL defaults to 15 minutes; refresh tokens rotate.
- Object storage: downloads/uploads use presigned URLs to MinIO; payload bytes bypass the API.
- Multi-tenancy: users belong to an org; non-admins are scoped to their own items unless shared.
- Rate limits: noted per-endpoint (login, OTP, upload sessions, shares, public share resolve).

## Auth
Controller: `src/auth/auth.controller.ts`. All responses are JSON.

- `POST /auth/login`
  - Body:
    ```json
    { "email": "user@example.com", "password": "ChangeMe123!", "deviceName": "iPhone", "deviceType": "IOS" }
    ```
  - Success (non-MFA):
    ```json
    {
      "accessToken": "jwt",
      "refreshToken": "sessionId.secret",
      "expiresIn": 900,
      "refreshExpiresIn": 2592000,
      "user": { "id": "uid", "orgId": "oid", "email": "user@example.com", "name": "User", "role": "USER" },
      "mfaRequired": false
    }
    ```
  - Success (MFA enabled): `{ "mfaRequired": true, "pendingToken": "jwt-pending" }`
  - Notes: rate-limited 10/min per email; rejects if password hash missing.

- `POST /auth/verify-otp`
  - Body:
    ```json
    { "pendingToken": "jwt-pending", "otpCode": "000000", "deviceName": "Mac", "deviceType": "WEB" }
    ```
  - Success: same shape as non-MFA login.
  - Notes: OTP must match `MFA_TEST_CODE`; rate-limited 10/min per pending token.

- `POST /auth/refresh`
  - Body: `{ "refreshToken": "sessionId.secret" }`
  - Success:
    ```json
    { "accessToken": "jwt", "refreshToken": "new.sessionId.secret", "expiresIn": 900, "refreshExpiresIn": 2592000 }
    ```
  - Notes: rotates refresh secret; keeps session id.

- `POST /auth/logout`
  - Auth: Bearer access token.
  - Success: `{ "ok": true }` and deletes the current session.

## Sessions
Controller: `src/sessions/sessions.controller.ts` (JWT required).

- `GET /sessions`
  - Response example:
    ```json
    [
      { "id": "sid", "deviceName": "iPhone", "deviceType": "IOS", "lastActiveAt": "2025-01-01T00:00:00.000Z", "expiresAt": "2025-02-01T00:00:00.000Z", "isCurrent": true }
    ]
    ```

- `DELETE /sessions/:id`
  - Response: `{ "ok": true }`

- `POST /sessions/logout-others`
  - Response: `{ "ok": true }` (removes all but current session).

## Admin / Tenancy
Controller: `src/orgs/orgs.controller.ts` (JWT + `ADMIN` role).

- `GET /admin/orgs/me`
  - Response: organization record (id, name, slug, storage limits/usage, timestamps).

- `PATCH /admin/orgs/me`
  - Body (any subset): `{ "name": "New Name", "slug": "new-slug", "storageLimitBytes": 107374182400 }`
  - Response: updated org.

- `GET /admin/users`
  - Response: array of users `{ id, email, name, role, createdAt, updatedAt }`.

- `POST /admin/users`
  - Body:
    ```json
    { "email": "new@acme.com", "name": "New User", "password": "ChangeMe123!", "role": "USER" }
    ```
  - Response: created user (id, email, name, role, createdAt).

- `PATCH /admin/users/:id`
  - Body: any of `{ "name": "...", "password": "...", "role": "ADMIN" }`
  - Response: updated user `{ id, email, name, role, updatedAt }`.

## Groups (admin)
Controller: `src/groups/groups.controller.ts` (JWT + `ADMIN`).

- `GET /groups`
  - Response: `[{ "id": "group-id", "name": "Design", "members": [{ "id": "uid", "email": "user@example.com", "name": "User" }] }]`

- `POST /groups`
  - Body:
    ```json
    { "name": "Design", "memberEmails": ["user@example.com"] }
    ```
  - Response: created group with members.

- `POST /groups/:id/members`
  - Body: `{ "emails": ["user@example.com"] }`
  - Response: updated group with members.

- `DELETE /groups/:id/members`
  - Body: `{ "emails": ["user@example.com"] }`
  - Response: updated group with members.

## Drive (files/folders)
Controller: `src/drive/drive.controller.ts` (JWT required). Non-admins are scoped to their own items; admins can see org-wide. Items are soft-deleted.

- `GET /drive/items`
  - Query: `parentId?`, `limit? (1-1000, default 50)`, `cursor?`, `view?=all|recents|starred`
  - Response:
    ```json
    {
      "items": [
        { "id": "item-id", "name": "Docs", "type": "FOLDER", "parentId": null, "sizeBytes": 0, "mimeType": null, "storageKey": null, "updatedAt": "2025-01-01T00:00:00.000Z", "isStarred": false, "deletedAt": null }
      ],
      "nextCursor": null
    }
    ```

- `POST /drive/folders`
  - Body: `{ "name": "Docs", "parentId": "optional-parent-id" }`
  - Response: `{ "id": "folder-id", "name": "Docs", "parentId": null, "type": "FOLDER", "createdAt": "..." }`

- `POST /drive/upload-sessions`
  - Body:
    ```json
    { "fileName": "report.pdf", "mimeType": "application/pdf", "sizeBytes": 12345, "parentId": "optional-folder-id" }
    ```
  - Response:
    ```json
    {
      "fileId": "item-id",
      "storageKey": "org/<orgId>/user/<userId>/yyyy/mm/dd/uuid",
      "uploadUrl": "https://minio/...",
      "headers": { "Content-Type": "application/pdf" },
      "expiresIn": 900
    }
    ```
  - Notes: rate-limited 50/min per user/org; optional `sizeBytes` checked against quota before issuing presign.

- `POST /drive/upload-complete`
  - Body: `{ "fileId": "item-id" }`
  - Response: `{ "ok": true, "etag": "\"abc\"", "size": 12345, "updatedAt": "2025-01-01T00:00:00.000Z" }`
  - Notes: headObject fetch + quota lock; updates org usedBytes and records storage event.

- `GET /drive/items/:id/download-url`
  - Query: `disposition?=inline|attachment` (defaults to share policy or inline)
  - Response:
    ```json
    { "url": "https://minio/...", "expiresIn": 900, "contentType": "application/pdf", "contentLength": 12345, "etag": "\"abc\"" }
    ```

- `GET /drive/items/:id/preview-url`
  - Response: same shape as download-url, forced inline disposition.

- `GET /drive/items/:id/metadata`
  - Response:
    ```json
    { "key": "org/.../uuid", "contentType": "application/pdf", "contentLength": 12345, "etag": "\"abc\"", "lastModified": "2025-01-01T00:00:00.000Z" }
    ```
  - Notes: Redis cache 60s keyed by storageKey.

- `PATCH /drive/items/:id`
  - Body: any of `{ "name": "New name", "parentId": "new-parent-id or null", "isStarred": true }`
  - Response: `{ "id": "item-id", "name": "New name", "parentId": null, "isStarred": true, "updatedAt": "..." }`
  - Notes: validates parent write access and duplicate names in target folder; requires owner/admin/EDIT-share.

- `DELETE /drive/items/:id`
  - Query: `isFolder=true|false` (truthy strings like `1/true/yes/on` treated as true)
  - Response: `{ "deleted": true, "removedObjects": 1 }`
  - Notes: soft-deletes DB record; files also decrement org usedBytes and record FILE_DELETED; MinIO removal happens on purge endpoint below for folders/trashed.

- Trash
  - `GET /drive/trash?limit=50&cursor=...` → `{ "items": [{ "id": "...", "name": "old.pdf", "type": "FILE", "deletedAt": "..." }], "nextCursor": null }`
  - `POST /drive/trash/:id/restore` → `{ "id": "...", "name": "...", "parentId": null, "type": "FILE", "updatedAt": "..." }`
  - `DELETE /drive/trash` → `{ "purged": 3 }` (removes items older than 30 days and deletes backing objects via storage service).

## Sharing & Public Access
Controller: `src/sharing/sharing.controller.ts`.

- `GET /shares` (JWT): list shares created by current user.
  - Response:
    ```json
    [{ "id": "share-id", "itemId": "item-id", "permission": "VIEW", "expiresAt": null, "isRevoked": false, "targetType": "LINK|USER|GROUP", "targetEmail": "user@org.com", "targetGroupId": "group-id", "url": "https://.../public/share/token" }]
    ```

- `POST /shares` (JWT)
  - Body:
    ```json
    {
      "itemId": "item-id",
      "permission": "VIEW_NO_DOWNLOAD",
      "expiresAt": "2025-02-01T00:00:00.000Z",
      "targetType": "LINK|USER|GROUP",
      "targetEmail": "user@org.com",
      "targetGroupId": "group-id"
    }
    ```
  - Response:
    ```json
    { "id": "share-id", "url": "https://.../public/share/token", "permission": "VIEW_NO_DOWNLOAD", "expiresAt": "...", "targetType": "LINK", "targetEmail": null, "targetGroupId": null }
    ```
  - Notes:
    - `targetType` defaults to `LINK` (public token). For `USER`, provide `targetEmail` (must exist in org). For `GROUP`, provide `targetGroupId` (must exist in org).
    - Only owner/admin can create shares. Rate-limited 30/min per user/org. Audited `share.create`.
    - Authenticated access checks match the current user’s email or group membership for `USER`/`GROUP` shares; link shares are resolved via `GET /public/share/:token`.

- `PATCH /shares/:id` (JWT)
  - Body: any of `{ "permission": "EDIT", "expiresAt": "2025-03-01T00:00:00.000Z" }` or `{ "revoke": true }`
  - Response: `{ "id": "share-id", "itemId": "item-id", "permission": "EDIT", "expiresAt": "...", "isRevoked": false, "url": "..." }`

- `PATCH /shares/:id/revoke` (JWT) or `DELETE /shares/:id` (JWT)
  - Response: same shape as update with `isRevoked: true`.

- `GET /public/share/:token` (no auth)
  - Response:
    ```json
    { "itemId": "item-id", "name": "report.pdf", "mimeType": "application/pdf", "sizeBytes": 12345, "permission": "VIEW", "expiresAt": null, "url": "https://minio/..." }
    ```
  - Notes: only resolves `LINK` shares; rate-limited 120/min per token; rejects revoked/expired/missing items; disposition inline when permission is `VIEW_NO_DOWNLOAD` else attachment; audit `share.resolve` with anonymous user.

- `PATCH /shares/cleanup/expired` (JWT `ADMIN`)
  - Response: `{ "revoked": <count> }`
  - Notes: also run hourly via cron.

## Storage & Quotas
Controller: `src/storage/storage.controller.ts` (JWT).

- `GET /storage/summary`
  - Response:
    ```json
    { "userUsedBytes": 1234, "userLimitBytes": 107374182400, "orgUsedBytes": 2345, "orgLimitBytes": 107374182400, "ok": true }
    ```
  - Notes: cached 60s in Redis; user limit currently mirrors org limit. `StorageService.assertWithinQuota` enforces org limit on uploads/finalize.

## Health & Metrics
- `GET /healthz`
  - Response example:
    ```json
    {
      "status": "ok",
      "timestamp": "2025-01-01T00:00:00.000Z",
      "version": "0.1.0",
      "objectStorage": { "status": "connected", "bucket": "mtn-object-store", "endpoint": "https://..." },
      "database": { "status": "connected" },
      "redis": { "status": "connected" },
      "metrics": { "status": "ok" }
    }
    ```
  - Status becomes `degraded` on failures; fields include error messages.

- `GET /metrics`
  - Content-Type `text/plain`; Prometheus exposition for `http_requests_total` and `http_request_duration_seconds` with labels `method,route,status`.

- `GET /docs`
  - Swagger UI, bearer auth enabled.

## Background Jobs (cron)
- Hourly: expired share cleanup.
- Daily 1am: per-org storage reconcile from DB aggregates.
- Daily 2am: trash purge of items deleted >30 days (DB removal; manual purge endpoint deletes objects).

## Object Storage Adapter (MinIO)
- Presign expiry defaults 900s (configurable). Download URLs set `Content-Disposition` inline/attachment with filename override; metadata fetched via `headObject`.
- Folder markers: zero-byte object with `application/x-directory`; `createFolder` blocks slashes. Recursive delete helper used for trash purge removes children then marker.
- Storage keys: `org/{orgId}/user/{userId}/yyyy/mm/dd/{uuid}`.

## Auditing
- `AuditService` logs actions (orgId, optional userId, action string, targetItemId, metadata JSON). Used in auth, drive, sharing, purge, reconcile, etc.
