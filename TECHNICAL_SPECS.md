Fastify + MinIO Demo: Hardcoded Auth Approach
This document describes how to build a proof‑of‑concept backend using Fastify and MinIO for a mobile object‑storage application. The goal is to demonstrate file upload, download, folder creation and metadata retrieval without needing to stand up a full authentication system or database. We achieve this by hard‑coding a username/password for the demo and using a MinIO root access key/secret key stored in environment variables.

1 Overview
MinIO is an object‑storage server that implements the Amazon S3 API. Every request to MinIO must be signed using AWS Signature Version 4 and must present a valid access key and secret key【420662153894505†L518-L521】. MinIO supports creating long‑lived user credentials (analogous to S3 access keys) with attached policies【553577170296993†L416-L436】, temporary credentials via its Security Token Service (STS)【420662153894505†L528-L551】, and pre‑signed URLs that embed temporary access into a link【535349971038806†L397-L402】. In this demo we take the simplest route: the backend holds a MinIO root access key and secret key and uses them to sign all operations; the client never sees these secrets.

Why a backend?
Mobile apps cannot securely store permanent access keys – they can be reverse‑engineered from the app bundle. The backend keeps the keys server‑side and generates short‑lived URLs for each operation.
The backend can enforce business rules and unify folder/file semantics, since MinIO itself only understands object prefixes.
Even with a hard‑coded user, the pattern mimics how you would later swap in a real authentication mechanism (e.g. OAuth, JWT, OIDC STS).
2 Architecture
The demo consists of two pieces:

React Native client (Expo) – handles user login, file selection, uploads and downloads. It talks to the backend over HTTPS.
Fastify backend – exposes a small REST API with a hard‑coded user and uses the MinIO SDK to list, create, upload and download objects. It returns pre‑signed URLs for uploading and downloading files, so the client can send/receive file bytes directly to/from MinIO.
┌──────────────────────┐           ┌─────────────────────┐           ┌──────────────────────────────┐
│    React Native      │  HTTPS    │   Fastify backend    │  S3 API   │         MinIO server         │
│  (login, list, upload│──────────▶│  (hard‑coded auth,    │──────────▶│ (drive-demo bucket, private)│
│   download, preview) │  JSON     │   generate URLs)     │           │                              │
└──────────────────────┘           └─────────────────────┘           └──────────────────────────────┘

MinIO credentials
The backend reads MINIO_ENDPOINT, MINIO_PORT, MINIO_USE_SSL, MINIO_ACCESS_KEY and MINIO_SECRET_KEY from environment variables.
The access key and secret key correspond to a MinIO user that has at least s3:GetObject, s3:PutObject, and s3:ListBucket permissions on the target bucket【553577170296993†L416-L436】.
These values must not be shipped in the client; only the backend knows them.
Demo user
The Fastify app defines a single user (e.g., username demo, password passw0rd). A real system would query a database or identity provider.
On successful login, the backend returns a simple JSON Web Token (JWT) signed with a secret. All subsequent requests from the client include this token in the Authorization header. The backend verifies the token before performing any MinIO operations.
3 API Endpoints
These endpoints make up the minimal file service. All responses are JSON and use HTTP status codes. The client includes Authorization: Bearer <token> on every call after login.

POST /login
Authenticates the demo user.

Request body:

{
"username": "demo",
"password": "passw0rd"
}

Response:

200 OK – returns { "token": "<jwt>", "expiresIn": 86400 } if the credentials match.
401 Unauthorized – if the credentials are incorrect.
The JWT is used only for demonstration; it is not persisted server‑side. In production you would validate tokens with a secret or a public key.

GET /drive/list?prefix=<path>
Lists folders and objects under a given prefix. Uses MinIO’s listObjectsV2 with recursive=false to return folder markers (common prefixes) and objects.

Query parameters:

prefix – the object prefix to list (e.g. u/demo/ for the demo user’s root). Must end with / for folder semantics.
limit (optional) – maximum number of items to return; defaults to 100.
cursor (optional) – pagination marker (returned from previous call).
Response:

{
"prefix": "u/demo/",
"folders": [ { "name": "Photos", "key": "u/demo/Photos/" } ],
"objects": [ { "name": "invoice.pdf", "key": "u/demo/invoice.pdf", "size": 234567, "updatedAt": "2025-10-14T10:23:45Z" } ],
"cursor": null
}

POST /drive/create-folder
Creates a new folder marker by uploading a zero‑byte object whose key ends with /.

Request body:

{
"parentPrefix": "u/demo/",
"name": "New Folder"
}

Response: 201 Created with { "key": "u/demo/New Folder/", "isFolder": true }.

POST /drive/upload-url
Generates a pre‑signed URL for uploading a file. Uses MinIO’s presignedPutObject() which embeds credentials and signature in the query parameters【535349971038806†L397-L402】.

Request body:

{
"key": "u/demo/Notes/myfile.txt",
"contentType": "text/plain",
"size": 1234
}

Response:

{
"uploadUrl": "https://minio.example.com/drive-demo/u/demo/Notes/myfile.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&...",
"headers": { "Content-Type": "text/plain" },
"expiresIn": 900
}

The client uses an HTTP PUT with the provided Content‑Type header to upload the file contents directly to the URL.

POST /drive/finalize
After a successful PUT, notifies the backend to refresh metadata. It calls statObject() to fetch the object’s size, ETag and metadata. Returns { ok: true } plus the ETag.

GET /drive/download-url?key=<key>
Generates a pre‑signed URL for downloading an object. Uses MinIO’s presignedGetObject() with a short expiry (e.g. 15 minutes). Optionally sets a response-content-disposition for file name.

Response:

{
"url": "https://minio.example.com/drive-demo/u/demo/invoice.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&...",
"expiresIn": 900,
"contentType": "application/pdf",
"contentLength": 234567,
"etag": "\"abc123\""
}

GET /drive/metadata?key=<key>
Returns metadata for an object. Uses statObject() to retrieve size, etag, lastModified and metadata (user metadata / Content‑Type). Useful for displaying properties without downloading the file.

4 Backend Implementation
Below is a simplified Fastify server that implements the above endpoints. It uses the minio client library and the jsonwebtoken package. To keep things concise, error handling is minimal; you should add validation and try/catch blocks for production.

// server.js
const Fastify = require('fastify');
const jwt = require('jsonwebtoken');
const { Client: Minio } = require('minio');

const app = Fastify();
app.register(require('@fastify/cors'), { origin: '*' });

// Environment variables
const {
MINIO_ENDPOINT,
MINIO_PORT,
MINIO_USE_SSL,
MINIO_ACCESS_KEY,
MINIO_SECRET_KEY,
DEMO_USERNAME = 'demo',
DEMO_PASSWORD = 'passw0rd',
JWT_SECRET = 'change-me',
BUCKET = 'drive-demo'
} = process.env;

// Initialize MinIO client
const minio = new Minio({
endPoint: MINIO_ENDPOINT,
port: parseInt(MINIO_PORT, 10),
useSSL: MINIO_USE_SSL === 'true',
accessKey: MINIO_ACCESS_KEY,
secretKey: MINIO_SECRET_KEY
});

// Authentication hook
app.decorate('verifyAuth', async (request, reply) => {
const auth = request.headers.authorization;
if (!auth || !auth.startsWith('Bearer ')) {
reply.code(401).send({ error: 'Missing token' });
return;
}
const token = auth.substring(7);
try {
request.user = jwt.verify(token, JWT_SECRET);
} catch (err) {
reply.code(401).send({ error: 'Invalid token' });
}
});

// POST /login
app.post('/login', async (req, reply) => {
const { username, password } = req.body;
if (username === DEMO_USERNAME && password === DEMO_PASSWORD) {
const token = jwt.sign({ user: username }, JWT_SECRET, { expiresIn: '1h' });
return { token, expiresIn: 86400 };
}
reply.code(401).send({ error: 'Invalid credentials' });
});

// List objects and folders
app.get('/drive/list', { preHandler: [app.verifyAuth] }, async (req, reply) => {
const { prefix = '', limit = 100, cursor } = req.query;
const folders = new Map();
const objects = [];
let nextCursor = null;
const stream = minio.listObjectsV2(BUCKET, prefix, false, cursor);
for await (const obj of stream) {
if (objects.length + folders.size >= parseInt(limit, 10)) {
nextCursor = obj.name || obj.prefix || null;
break;
}
if (obj.prefix) {
const name = obj.prefix.slice(prefix.length).replace(/\/$/, '');
folders.set(obj.prefix, { name, key: obj.prefix, isFolder: true });
} else {
objects.push({
name: obj.name.split('/').pop(),
key: obj.name,
size: obj.size,
updatedAt: obj.lastModified?.toISOString?.() || null
});
}
}
reply.send({ prefix, folders: Array.from(folders.values()), objects, cursor: nextCursor });
});

// Create folder
app.post('/drive/create-folder', { preHandler: [app.verifyAuth] }, async (req, reply) => {
const { parentPrefix, name } = req.body;
const key = `${parentPrefix}${name.replace(/\/+$/, '')}/`;
await minio.putObject(BUCKET, key, Buffer.alloc(0), {
'Content-Type': 'application/x-directory'
});
reply.code(201).send({ key, isFolder: true });
});

// Generate upload URL
app.post('/drive/upload-url', { preHandler: [app.verifyAuth] }, async (req, reply) => {
const { key, contentType } = req.body;
const expires = 15 * 60; // seconds
const uploadUrl = await minio.presignedPutObject(BUCKET, key, expires);
reply.send({ uploadUrl, headers: { 'Content-Type': contentType }, expiresIn: expires });
});

// Finalize upload
app.post('/drive/finalize', { preHandler: [app.verifyAuth] }, async (req, reply) => {
const { key } = req.body;
const stat = await minio.statObject(BUCKET, key);
reply.send({ ok: true, etag: stat.etag, size: stat.size, updatedAt: stat.lastModified?.toISOString?.() });
});

// Generate download URL
app.get('/drive/download-url', { preHandler: [app.verifyAuth] }, async (req, reply) => {
const { key, disposition = 'inline' } = req.query;
const expires = 15 * 60;
const filename = key.split('/').pop();
const url = await minio.presignedGetObject(BUCKET, key, expires, {
'response-content-disposition': `${disposition}; filename="${filename}"`
});
const stat = await minio.statObject(BUCKET, key);
reply.send({ url, expiresIn: expires, contentType: stat.metaData['content-type'] || stat.metaData['Content-Type'], contentLength: stat.size, etag: stat.etag });
});

// Get metadata
app.get('/drive/metadata', { preHandler: [app.verifyAuth] }, async (req, reply) => {
const { key } = req.query;
const stat = await minio.statObject(BUCKET, key);
reply.send({
key,
name: key.split('/').pop(),
size: stat.size,
etag: stat.etag,
updatedAt: stat.lastModified?.toISOString?.(),
contentType: stat.metaData['content-type'] || stat.metaData['Content-Type'],
meta: stat.metaData
});
});

// Start the server
app.listen({ port: 8080, host: '0.0.0.0' }, (err) => {
if (err) throw err;
console.log('Fastify listening on port 8080');
});

Running the server
Install dependencies:
npm install fastify @fastify/cors jsonwebtoken minio

Create a .env file with your MinIO settings:
MINIO_ENDPOINT=minio.example.com
MINIO_PORT=443
MINIO_USE_SSL=true
MINIO_ACCESS_KEY=ROOTACCESSKEY
MINIO_SECRET_KEY=ROOTSECRETKEY
BUCKET=drive-demo
DEMO_USERNAME=demo
DEMO_PASSWORD=passw0rd
JWT_SECRET=my-demo-secret

Run the server:
node server.js

5 Client Integration
The React Native client uses the following pattern:

Login – send username/password to /login and store the returned token in memory or secure storage.
List files – call /drive/list?prefix=u/demo/ with Authorization: Bearer <token> to get folder and object listings.
Create folder – call /drive/create-folder with { parentPrefix: 'u/demo/', name: 'New Folder' }.
Upload a file – to upload a file selected from the device:
Call /drive/upload-url with { key: 'u/demo/file.jpg', contentType: 'image/jpeg', size: 12345 }.
The response returns a uploadUrl and headers. Use fetch(uploadUrl, { method: 'PUT', headers, body: fileBytes }) or expo-file-system.uploadAsync() to send the file directly to MinIO.
Once the PUT completes, call /drive/finalize with { key: 'u/demo/file.jpg' } to update metadata.
Download or preview – call /drive/download-url?key=u/demo/file.jpg to get a pre‑signed GET URL and then download it with fetch or expo-file-system.downloadAsync().
Metadata – call /drive/metadata?key=u/demo/file.jpg to display properties like size, type and last modified.
6 Security Considerations
This approach is intended for a proof‑of‑concept or internal demo. In production you would not use root credentials or hard‑coded users. Consider the following:

Authentication – MinIO requires all S3 operations to be signed using AWS Signature V4 and a valid access key and secret key【420662153894505†L518-L521】. Here the backend holds the keys and signs requests; a proper system should delegate this via STS or generate user‑specific credentials【420662153894505†L528-L551】.
Authorization – All demo users share the same MinIO account and bucket. In a real system, each user should have their own prefix (e.g., u/<userid>/) and policy limiting access to only their objects【553577170296993†L416-L436】.
Secret management – Store MinIO credentials in environment variables or secret managers; never commit them to source control.
Pre‑signed URL lifetime – MinIO’s pre‑signed URLs expire after a configurable time; make them short (5–15 minutes) to limit misuse【535349971038806†L397-L402】.
HTTPS – Always serve the backend and MinIO over TLS to prevent interception of tokens and signed URLs.
7 Future Improvements
When you are ready to move beyond a demo, you can extend this architecture in several ways:

Replace hard‑coded login with a real authentication provider (e.g. Auth0, Cognito, Supabase Auth). The backend would validate tokens instead of comparing strings.
Per‑user buckets or prefixes – create MinIO users and policies for each account. Users get limited access to their own prefix via the MinIO STS API.
Multipart uploads – implement MinIO’s multipart upload API for large files.
Event notifications – use MinIO bucket notifications (e.g. via Kafka or NATS) to trigger thumbnail generation or virus scanning.
Database integration – store metadata and sharing links in a database to enable search, versioning and collaboration.
8 Conclusion
This document provides a full walkthrough for building a demonstration file‑storage backend using Fastify and MinIO. By hard‑coding authentication and leveraging pre‑signed URLs, you can quickly build a functional mobile app that uploads, downloads and previews files. The same patterns and APIs apply to more advanced deployments; you simply swap the demo login for real authentication and restrict MinIO access per user. MinIO’s compatibility with AWS Signature V4, support for long‑lived and temporary credentials【420662153894505†L518-L521】【420662153894505†L528-L551】, and ability to generate pre‑signed URLs【535349971038806†L397-L402】 make it a solid choice for object‑storage backends in mobile applications.
