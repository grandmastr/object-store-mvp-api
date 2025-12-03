# Google Cloud Run Deployment Guide

This guide walks you through deploying the NestJS Object Store API to Google Cloud Run.

## Prerequisites

1. **Google Cloud Project** with billing enabled
2. **gcloud CLI** installed and authenticated
3. **Docker** installed locally
4. **Node.js 20+** for local development

## Quick Deployment

The fastest way to deploy is using the automated script:

```bash
./deploy.sh
```

This script will:
- Check prerequisites (gcloud, authentication, project)
- Enable required GCP APIs
- Create secrets in Google Secret Manager
- Build and deploy using Cloud Build
- Test the deployment

## Manual Deployment Steps

If you prefer manual control, follow these steps:

### 1. Setup GCP Project

```bash
# Set your project ID
export PROJECT_ID="your-project-id"
gcloud config set project $PROJECT_ID

# Enable required APIs
gcloud services enable run.googleapis.com
gcloud services enable cloudbuild.googleapis.com
gcloud services enable containerregistry.googleapis.com
gcloud services enable secretmanager.googleapis.com
```

### 2. Create Secrets

```bash
# Create secrets from your .env file
gcloud secrets create minio-access-key --data-file=<(grep "MINIO_ACCESS_KEY" .env | cut -d'=' -f2)
gcloud secrets create minio-secret-key --data-file=<(grep "MINIO_SECRET_KEY" .env | cut -d'=' -f2)
gcloud secrets create jwt-access-secret --data-file=<(grep "JWT_ACCESS_SECRET" .env | cut -d'=' -f2)
gcloud secrets create jwt-refresh-secret --data-file=<(grep "JWT_REFRESH_SECRET" .env | cut -d'=' -f2)
gcloud secrets create database-url --data-file=<(grep "DATABASE_URL" .env | cut -d'=' -f2)
```

### 3. Build and Deploy

```bash
# Build and deploy using Cloud Build
gcloud builds submit --config cloudbuild.yaml

# Or build locally and push
docker build -t gcr.io/$PROJECT_ID/object-store-api .
docker push gcr.io/$PROJECT_ID/object-store-api

# Deploy to Cloud Run
gcloud run deploy object-store-api \
  --image gcr.io/$PROJECT_ID/object-store-api \
  --region us-central1 \
  --allow-unauthenticated \
  --memory 512Mi \
  --cpu 1 \
  --max-instances 100
```

### 4. Set Environment Variables

```bash
# Set non-sensitive environment variables
gcloud run services update object-store-api \
  --region us-central1 \
  --set-env-vars="NODE_ENV=production,HOST=0.0.0.0,MINIO_ENDPOINT=direct-astral.pipeops.app,MINIO_PORT=443,MINIO_USE_SSL=true,MINIO_BUCKET=mtn-object-store,LOG_LEVEL=info"

# Update secrets (sensitive variables)
gcloud run services update object-store-api \
  --region us-central1 \
  --update-secrets="MINIO_ACCESS_KEY=minio-access-key:latest,MINIO_SECRET_KEY=minio-secret-key:latest,JWT_ACCESS_SECRET=jwt-access-secret:latest,JWT_REFRESH_SECRET=jwt-refresh-secret:latest,DATABASE_URL=database-url:latest"
```

## Configuration

### Environment Variables

The following environment variables are configured:

**Non-sensitive (set directly):**
- `NODE_ENV=production`
- `PORT=8080` (auto-set by Cloud Run)
- `HOST=0.0.0.0`
- `LOG_LEVEL=info`
- `CORS_ORIGINS=*`
- `MINIO_ENDPOINT=direct-astral.pipeops.app`
- `MINIO_PORT=443`
- `MINIO_USE_SSL=true`
- `MINIO_BUCKET=mtn-object-store`

**Sensitive (from Secret Manager):**
- `MINIO_ACCESS_KEY` → `minio-access-key` secret
- `MINIO_SECRET_KEY` → `minio-secret-key` secret  
- `JWT_ACCESS_SECRET` → `jwt-access-secret` secret
- `JWT_REFRESH_SECRET` → `jwt-refresh-secret` secret
- `DATABASE_URL` → `database-url` secret

### Resource Configuration

- **Memory**: 512Mi
- **CPU**: 1 vCPU
- **Concurrency**: 80 requests per container
- **Timeout**: 300 seconds
- **Max Instances**: 100
- **Min Instances**: 0 (scales to zero)

## Testing the Deployment

### Health Check

```bash
# Get service URL
SERVICE_URL=$(gcloud run services describe object-store-api --region=us-central1 --format="value(status.url)")

# Test health endpoint
curl $SERVICE_URL/healthz
```

Expected response: `{"status":"ok"}`

### Authentication Test

```bash
# Test login (requires seeded user)
curl -X POST $SERVICE_URL/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"password","deviceName":"cli","deviceType":"WEB"}'
```

Expected response: access/refresh token payload

### Full API Test

```bash
# Login and get token (update credentials)
TOKEN=$(curl -s -X POST $SERVICE_URL/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"password","deviceName":"cli","deviceType":"WEB"}' | jq -r '.accessToken')

# Test drive listing
curl -H "Authorization: Bearer $TOKEN" \
  "$SERVICE_URL/drive/items"
```

## Monitoring and Debugging

### View Logs

```bash
# Tail logs in real-time
gcloud run services logs tail object-store-api --region=us-central1

# View recent logs
gcloud run services logs read object-store-api --region=us-central1 --limit=50
```

### Service Information

```bash
# Get service details
gcloud run services describe object-store-api --region=us-central1

# List all revisions
gcloud run revisions list --service=object-store-api --region=us-central1
```

### Performance Monitoring

- **Cloud Monitoring**: Automatic metrics for requests, latency, errors
- **Cloud Logging**: All application logs centralized
- **Cloud Trace**: Request tracing for performance analysis

## Security Considerations

1. **Secrets Management**: All sensitive data stored in Secret Manager
2. **IAM Permissions**: Service account with minimal required permissions
3. **Network Security**: HTTPS-only, controlled CORS origins
4. **Container Security**: Non-root user, minimal base image
5. **Authentication**: JWT-based authentication with configurable expiry

## Troubleshooting

### Common Issues

1. **Build Failures**
   - Check Docker build locally: `docker build -t test .`
   - Verify all dependencies in package.json

2. **Deployment Failures**
   - Check Cloud Build logs: `gcloud builds log [BUILD_ID]`
   - Verify IAM permissions for Cloud Build service account

3. **Runtime Errors**
   - Check application logs: `gcloud run services logs tail object-store-api`
   - Verify secret values in Secret Manager
   - Test MinIO connectivity from Cloud Shell

4. **MinIO Connection Issues**
   - Verify MinIO endpoint is accessible from GCP
   - Check firewall rules and network configuration
   - Validate MinIO credentials

### Rollback

```bash
# List revisions
gcloud run revisions list --service=object-store-api --region=us-central1

# Rollback to previous revision
gcloud run services update-traffic object-store-api \
  --to-revisions=REVISION_NAME=100 \
  --region=us-central1
```

## Cost Optimization

- **Auto-scaling**: Scales to zero when not in use
- **Resource Limits**: Right-sized memory and CPU allocation  
- **Request Routing**: Efficient request handling with appropriate concurrency
- **Container Optimization**: Multi-stage build reduces image size

## Next Steps

1. **Custom Domain**: Configure custom domain with SSL certificate
2. **CI/CD Pipeline**: Set up automated deployments from Git
3. **Monitoring Alerts**: Configure alerting for errors and performance
4. **Load Testing**: Validate performance under expected load
5. **Security Hardening**: Review and tighten security policies
