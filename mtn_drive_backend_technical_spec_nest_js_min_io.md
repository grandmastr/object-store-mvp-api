# MTN Drive Backend Technical Specification (NestJS + MinIO)

## 1. Scope and Goals

This document defines the first backend implementation for MTN Drive when built with NestJS and TypeScript.

Scope for this phase:

- Single NestJS service that exposes HTTP APIs for the Expo mobile app.
- Multi tenant support at organization level.
- User authentication and device sessions.
- File and folder metadata management.
- Upload orchestration to MinIO (S3 compatible object storage).
- Link based sharing with permissions and expiry.
- Storage usage tracking for users and organizations.

Out of scope for this phase:

- Full web or desktop clients, which will consume this same API later.
- Deep enterprise integrations such as SSO, LDAP or detailed billing.

The service must be:

- Stateless and horizontally scalable.
- Safe for high traffic and many concurrent uploads.
- Structured so it can be split into multiple services later if needed.

---

## 2. High Level Architecture

### 2.1 Overview

The backend is a NestJS HTTP API service that:

- Receives all client API requests over HTTPS.
- Authenticates and authorizes users and devices.
- Stores metadata in PostgreSQL.
- Uses MinIO as the object storage for file blobs, accessed via S3 compatible APIs.
- Uses Redis for caching, rate limiting and distributed locks.

Core components:

- NestJS API service running multiple instances behind a load balancer.
- PostgreSQL for relational data.
- Redis for cache, rate limits and locks.
- MinIO cluster or instance for object storage.
- Optional background worker process for heavier tasks, which can be another NestJS process using the same codebase.

### 2.2 Modules and boundaries

Organize the NestJS app into feature modules:

- `AuthModule`  login, tokens, MFA.
- `OrgsModule`  organizations and user management.
- `DriveModule`  items, folders, upload sessions.
- `SharingModule`  share links and public access.
- `StorageModule`  usage accounting and summaries.
- `SessionsModule`  device sessions.
- `AuditModule`  audit logs and tracking.
- `DatabaseModule`  PostgreSQL connection and Prisma client.
- `RedisModule`  Redis client and helpers.
- `ObjectStorageModule`  MinIO or S3 client configuration.
- `ConfigModule`  centralized configuration.

Each module contains controllers, services and data access logic, designed so they can eventually be extracted into independent services if required.

---

## 3. Technology Stack

### 3.1 Runtime and framework

- Node.js 20.
- NestJS 10.
- TypeScript.

### 3.2 HTTP layer

- NestJS controllers for REST style endpoints.
- Global middleware:
  - Request logging.
  - Request id injection.
  - JSON body parsing.
  - Compression.
- NestJS guards and interceptors:
  - Auth guard that validates JWT access tokens.
  - Role guard for admin endpoints.
  - Exception filter that returns consistent error responses.

### 3.3 Data access

- Database: PostgreSQL 14 or newer.
- ORM and migrations: Prisma.
  - Prisma client for type safe queries.
  - Prisma migrations for schema changes.

### 3.4 Cache and background work

- Redis for:
  - Caching storage summaries and hot folder listings.
  - Rate limiting.
  - Distributed locks for quota updates.

Background tasks:

- Implemented initially as NestJS services scheduled by cron or using a simple queue table in PostgreSQL.
- Can later be moved to a dedicated worker process or NestJS microservice if required.

### 3.5 Object storage (MinIO)

- MinIO server configured as S3 compatible object storage.
- Access from NestJS using the AWS SDK for JavaScript v3 (`@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`) with a custom endpoint.

Configuration for S3 client:

- Endpoint: MinIO URL, for example `https://minio.internal:9000`.
- Region: a fixed value, for example `us-east-1`.
- Credentials: access key and secret key from environment variables.
- Force path style addressing if using MinIO.

### 3.6 Observability

- Logging: NestJS logger wrapped around `pino` or `winston` for structured JSON logs.
- Metrics: Prometheus metrics exporter using a NestJS compatible library.
- Tracing: OpenTelemetry integration optional but planned.

---

## 4. Tenancy and Identity

### 4.1 Tenancy model

- Each user belongs to one organization in this phase.
- Every request includes the `orgId` via the authenticated `user` payload.
- All file and folder records are scoped by `orgId`.

### 4.2 Roles

Minimal roles:

- `user`  owns their files and can access shared files.
- `admin`  manages users and storage quotas.

NestJS guards enforce role checks on protected routes, especially under `/admin`.

### 4.3 Identity and sessions

- Authentication via email and password plus optional MFA.
- Access tokens: JWT signed by the backend, short lived.
- Refresh tokens: opaque random values stored hashed in the database.

Each login creates a session record:

- Ties user id to device information and a refresh token.
- Tracks `lastActiveAt` for listing active sessions.

The mobile app uses session APIs to list and revoke sessions.

---

## 5. Data Model (Prisma Schema)

The Prisma schema mirrors the logical design. This is a first draft of the main models.

```prisma
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

generator client {
  provider = "prisma-client-js"
}

enum UserRole {
  USER
  ADMIN
}

enum DeviceType {
  IOS
  ANDROID
  WEB
  OTHER
}

enum ItemType {
  FILE
  FOLDER
}

enum SharePermission {
  VIEW
  VIEW_NO_DOWNLOAD
}

enum StorageEventType {
  FILE_CREATED
  FILE_DELETED
  FILE_RESIZED
}

model Organization {
  id                 String   @id @default(uuid())
  name               String
  slug               String   @unique
  storageLimitBytes  BigInt
  usedBytes          BigInt   @default(0)
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt

  users              User[]
  items              Item[]
  shareLinks         ShareLink[]
  storageEvents      StorageEvent[]
  auditLogs          AuditLog[]
}

model User {
  id                String   @id @default(uuid())
  orgId             String
  email             String
  passwordHash      String
  name              String
  role              UserRole @default(USER)
  mfaEnabled        Boolean  @default(false)
  biometricsEnabled Boolean  @default(false)
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt

  org               Organization @relation(fields: [orgId], references: [id])
  sessions          Session[]
  items             Item[]      @relation("ItemOwner")
  createdShareLinks ShareLink[] @relation("ShareCreator")
  storageEvents     StorageEvent[]
  auditLogs         AuditLog[]

  @@unique([orgId, email])
}

model Session {
  id               String     @id @default(uuid())
  userId           String
  deviceName       String
  deviceType       DeviceType
  refreshTokenHash String
  lastActiveAt     DateTime
  createdAt        DateTime   @default(now())
  expiresAt        DateTime

  user             User       @relation(fields: [userId], references: [id])

  @@index([userId])
}

model Item {
  id           String   @id @default(uuid())
  orgId        String
  ownerUserId  String
  parentId     String?  
  type         ItemType
  name         String
  sizeBytes    BigInt   @default(0)
  mimeType     String?
  storageKey   String?
  isStarred    Boolean  @default(false)
  isDeleted    Boolean  @default(false)
  deletedAt    DateTime?
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  org          Organization @relation(fields: [orgId], references: [id])
  owner        User         @relation("ItemOwner", fields: [ownerUserId], references: [id])
  parent       Item?        @relation("ItemParent", fields: [parentId], references: [id])
  children     Item[]       @relation("ItemParent")
  shareLinks   ShareLink[]

  @@index([orgId, parentId, isDeleted, name])
  @@index([orgId, ownerUserId, isStarred, isDeleted])
}

model ShareLink {
  id               String          @id @default(uuid())
  orgId            String
  itemId           String
  createdByUserId  String
  token            String          @unique
  permission       SharePermission
  expiresAt        DateTime?
  isRevoked        Boolean         @default(false)
  createdAt        DateTime        @default(now())

  org              Organization    @relation(fields: [orgId], references: [id])
  item             Item            @relation(fields: [itemId], references: [id])
  createdBy        User            @relation("ShareCreator", fields: [createdByUserId], references: [id])

  @@index([orgId, itemId, isRevoked])
}

model StorageEvent {
  id         String           @id @default(uuid())
  orgId      String
  userId     String
  itemId     String
  eventType  StorageEventType
  sizeDelta  BigInt
  createdAt  DateTime         @default(now())

  org        Organization     @relation(fields: [orgId], references: [id])
  user       User             @relation(fields: [userId], references: [id])
  item       Item             @relation(fields: [itemId], references: [id])
}

model AuditLog {
  id           String       @id @default(uuid())
  orgId        String
  userId       String?
  action       String
  targetItemId String?
  metadata     Json         @default("{}")
  createdAt    DateTime     @default(now())

  org          Organization @relation(fields: [orgId], references: [id])
  user         User?        @relation(fields: [userId], references: [id])
  targetItem   Item?        @relation(fields: [targetItemId], references: [id])

  @@index([orgId, createdAt])
}
```

This schema can be refined over time but is sufficient to support the mobile app flows defined in the client spec.

---

## 6. Object Storage Layout with MinIO

Bucket strategy:

- One bucket per environment, for example `mtn-drive-dev`, `mtn-drive-staging`, `mtn-drive-prod`.

Key naming pattern:

- `org/{orgId}/user/{userId}/yyyy/mm/dd/{uuid}` stored in `Item.storageKey`.

Configuration for MinIO:

- Environment variables:
  - `OBJECT_STORAGE_ENDPOINT` (for example `https://minio.internal:9000`).
  - `OBJECT_STORAGE_ACCESS_KEY`.
  - `OBJECT_STORAGE_SECRET_KEY`.
  - `OBJECT_STORAGE_BUCKET`.
  - `OBJECT_STORAGE_REGION` (fixed value used for signing).

Implementation:

- `ObjectStorageModule` provides an `ObjectStorageService` abstraction with methods:
  - `getUploadUrl(item: Item, expiresInSeconds: number)`.
  - `getDownloadUrl(item: Item, expiresInSeconds: number)`.
  - `headObject(storageKey: string)` (optional for verifying presence and size).

Internally, `ObjectStorageService` uses the AWS S3 client configured to talk to MinIO.

---

## 7. NestJS Application Structure

Suggested folder layout inside `src/`:

```text
src/
  main.ts
  app.module.ts

  config/
    config.module.ts
    config.service.ts

  database/
    database.module.ts
    prisma.service.ts

  redis/
    redis.module.ts
    redis.service.ts

  object-storage/
    object-storage.module.ts
    object-storage.service.ts

  auth/
    auth.module.ts
    auth.controller.ts
    auth.service.ts
    jwt.strategy.ts
    mfa.service.ts

  orgs/
    orgs.module.ts
    orgs.controller.ts
    orgs.service.ts

  drive/
    drive.module.ts
    drive.controller.ts
    drive.service.ts
    upload.service.ts

  sharing/
    sharing.module.ts
    sharing.controller.ts
    sharing.service.ts

  storage/
    storage.module.ts
    storage.controller.ts
    storage.service.ts

  sessions/
    sessions.module.ts
    sessions.controller.ts
    sessions.service.ts

  audit/
    audit.module.ts
    audit.service.ts

  common/
    dto/
    guards/
    interceptors/
    filters/
    decorators/
```

- `DatabaseModule` wraps Prisma and exposes it via `PrismaService`.
- `AuthModule` configures JWT strategy and provides guards.
- Each feature module has its own controller and service classes.

---

## 8. API Design

All endpoints use JSON requests and responses and require HTTPS.

### 8.1 Auth endpoints

`POST /auth/login`

- Request body:
  - `email`.
  - `password`.
  - `deviceName`.
  - `deviceType`.
- Behavior:
  - Validate user credentials.
  - If MFA required, return `mfaRequired: true` and a temporary token.
  - If MFA not required, create a session and issue access and refresh tokens.
- Response on success:
  - `{ accessToken, refreshToken, user, mfaRequired: false }`.

`POST /auth/verify-otp`

- Request body:
  - `pendingToken`.
  - `otpCode`.
  - `deviceName`.
  - `deviceType`.
- Behavior:
  - Validate pending login and OTP code.
  - Create session and issue tokens.

`POST /auth/refresh`

- Request body:
  - `refreshToken`.
- Behavior:
  - Look up session by refresh token hash.
  - Validate expiry.
  - Issue new access and refresh tokens.

`POST /auth/logout`

- Behavior:
  - Revoke current session and refresh token.

### 8.2 Drive endpoints

`GET /drive/items`

- Query parameters:
  - `parentId` optional, null for root.
  - `view` in `all`, `recents`, `starred`.
  - `cursor` and `limit` for pagination.
- Behavior:
  - Scope queries by `orgId` and authenticated user.
  - For `recents`, use updated timestamps and possibly audit logs.
  - For `starred`, filter by `isStarred`.

`POST /drive/folders`

- Request body:
  - `name`.
  - `parentId` optional.
- Behavior:
  - Create an `Item` of type `FOLDER`.

`PATCH /drive/items/:id`

- Request body:
  - Any subset of `name`, `parentId`, `isStarred`.
- Behavior:
  - Check access rights.
  - Update the item in the database.

`DELETE /drive/items/:id`

- Behavior:
  - Soft delete by toggling `isDeleted` and setting `deletedAt`.
  - If file, adjust `usedBytes` and record a `StorageEvent`.

### 8.3 Upload orchestration

Uploads use MinIO via pre signed URLs.

`POST /drive/upload-sessions`

- Request body:
  - `fileName`.
  - `mimeType`.
  - `sizeBytes`.
  - `parentId`.
- Behavior:
  - Validate quotas for user and org.
  - Generate a new `Item` row with type `FILE` and a `storageKey` based on the naming scheme.
  - Ask `ObjectStorageService` for a pre signed PUT URL.
- Response body:
  - `fileId`.
  - `uploadUrl`.

`POST /drive/upload-complete`

- Request body:
  - `fileId`.
- Behavior:
  - Confirm item exists and belongs to this org.
  - Optionally call `headObject` to validate file size.
  - Update `usedBytes` for org and `StorageEvent` for the file.

### 8.4 Download and preview

`GET /drive/items/:id/download-url`

- Behavior:
  - Check caller has access (owner or shared).
  - Use `ObjectStorageService` to generate a pre signed GET URL.

`GET /drive/items/:id/preview-url`

- Same access check as download.
- Returns a pre signed URL for preview.

### 8.5 Sharing

`GET /shares`

- Behavior:
  - List share links created by current user.

`POST /shares`

- Request body:
  - `itemId`.
  - `permission`.
  - `expiresAt` optional.
- Behavior:
  - Validate item is in current org and accessible.
  - Generate random token.
  - Insert new `ShareLink` row.
  - Build public URL using configured external base.
- Response:
  - `{ id, url, permission, expiresAt }`.

`PATCH /shares/:id`

- Request body:
  - Partial updates for permission, expiry or revocation.

`DELETE /shares/:id`

- Behavior:
  - Mark link as revoked.

`GET /public/share/:token`

- Public endpoint, no auth header.
- Behavior:
  - Lookup `ShareLink` by token.
  - Validate not revoked or expired.
  - Return file metadata and a short lived pre signed download or preview URL.

### 8.6 Storage summary

`GET /storage/summary`

- Behavior:
  - Return storage usage for current user and organization.
  - Structure:
    - `userUsedBytes`.
    - `userLimitBytes`.
    - `orgUsedBytes`.
    - `orgLimitBytes`.

### 8.7 Sessions

`GET /sessions`

- Behavior:
  - List all sessions for current user.
  - Each item:
    - `id`.
    - `deviceName`.
    - `deviceType`.
    - `lastActiveAt`.
    - `isCurrent`.

`DELETE /sessions/:id`

- Behavior:
  - Revoke a specific session if it belongs to the current user.

`POST /sessions/logout-others`

- Behavior:
  - Revoke all sessions except the one tied to the provided access token.

---

## 9. Scalability and Performance

### 9.1 Stateless design

- No in memory user session state at the API layer.
- All state stored in PostgreSQL and Redis.
- Any NestJS instance can handle any request.

### 9.2 Efficient queries

- Use Prisma with tuned indexes as defined in the schema.
- Avoid N plus 1 patterns by fetching lists with necessary relations in one query.
- Paginate all list endpoints.

### 9.3 Quota accounting

- Wrap file size updates and `usedBytes` adjustments in transactions.
- Create a scheduled job that periodically recalculates actual usage per org by summing `sizeBytes` of all non deleted files and compares with `usedBytes`.
  - If there is a drift beyond a small threshold, log and correct.

### 9.4 Caching and rate limiting

- Cache storage summary per org for a short period.
- Optionally cache folder listings for hot folders.
- Implement token bucket rate limits in Redis for:
  - Login and OTP.
  - Upload session creation.
  - Public share link resolution.

---

## 10. Security

### 10.1 Transport and tokens

- Only accept requests behind HTTPS at the edge.
- Use strong secrets for JWT signing and MinIO access.
- Store refresh tokens hashed in the database.

### 10.2 Authorization

- Global auth guard extracts user and org from JWT and attaches them to the request context.
- Route level guards check roles and item ownership.
- All item queries include `orgId` in the where clause.

### 10.3 Content visibility

- Admin endpoints never expose download or preview URLs.
- Admin functionality focuses on metadata, users and quotas.
- File content access always goes through pre signed URLs tied to a specific user or share link.

### 10.4 Audit

- On key events (login, logout, file upload, share create or revoke), write records into `AuditLog`.
- Logs are structured JSON without secrets and can be shipped to a central log store.

---

## 11. Operations and Environments

### 11.1 Environments

- Development.
- Staging.
- Production.

Configuration via environment variables, injected into NestJS `ConfigModule`:

- `DATABASE_URL`.
- `REDIS_URL`.
- `OBJECT_STORAGE_*` variables.
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`.
- `PUBLIC_BASE_URL` for share links.

### 11.2 CI and testing

- CI steps:
  - `npm run lint`.
  - `npm run test`.
  - `npx prisma migrate diff` or `prisma validate` to ensure schema consistency.
- Integration tests:
  - Use a test Postgres and MinIO instance.
  - Cover login, drive operations, uploads, sharing and sessions.

### 11.3 Deployment

- Build a Docker image for the NestJS app.
- Run multiple replicas behind a load balancer.
- Health check endpoint: `GET /healthz` that checks database and Redis connectivity.
- Log shipping: configure stdout logs to be collected by the platform.

This specification keeps the backend robust and scalable with NestJS and MinIO, while matching the needs of the Expo mobile client and leaving room for future web and desktop clients.

