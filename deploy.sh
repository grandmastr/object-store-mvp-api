#!/bin/bash

# Object Store API - Google Cloud Run Deployment Script
set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Configuration
SERVICE_NAME="object-store-api"
REGION="us-central1"
PROJECT_ID=""

# Function to print colored output
print_status() {
    echo -e "${GREEN}[INFO]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Function to check if gcloud is installed and authenticated
check_gcloud() {
    if ! command -v gcloud &> /dev/null; then
        print_error "gcloud CLI not found. Please install it from https://cloud.google.com/sdk"
        exit 1
    fi

    # Check authentication
    if ! gcloud auth list --format="value(account)" | grep -q '@'; then
        print_error "gcloud not authenticated. Run: gcloud auth login"
        exit 1
    fi

    # Get current project
    PROJECT_ID=$(gcloud config get-value project 2>/dev/null || echo "")
    if [ -z "$PROJECT_ID" ]; then
        print_error "No GCP project set. Run: gcloud config set project YOUR_PROJECT_ID"
        exit 1
    fi

    print_status "Using project: $PROJECT_ID"
}

# Function to enable required APIs
enable_apis() {
    print_status "Enabling required GCP APIs..."
    
    gcloud services enable run.googleapis.com --quiet
    gcloud services enable cloudbuild.googleapis.com --quiet
    gcloud services enable containerregistry.googleapis.com --quiet
    gcloud services enable secretmanager.googleapis.com --quiet
    
    print_status "APIs enabled successfully"
}

# Function to create secrets in Secret Manager
create_secrets() {
    print_status "Setting up secrets in Google Secret Manager..."
    
    # Read current .env values
    if [ -f ".env" ]; then
        MINIO_ACCESS_KEY=$(grep "^MINIO_ACCESS_KEY=" .env | cut -d '=' -f2)
        MINIO_SECRET_KEY=$(grep "^MINIO_SECRET_KEY=" .env | cut -d '=' -f2)
        JWT_ACCESS_SECRET=$(grep "^JWT_ACCESS_SECRET=" .env | cut -d '=' -f2)
        JWT_REFRESH_SECRET=$(grep "^JWT_REFRESH_SECRET=" .env | cut -d '=' -f2)
        DATABASE_URL=$(grep "^DATABASE_URL=" .env | cut -d '=' -f2)
        
        # Create secrets if they don't exist
        if ! gcloud secrets describe minio-access-key &>/dev/null; then
            echo "$MINIO_ACCESS_KEY" | gcloud secrets create minio-access-key --data-file=-
            print_status "Created minio-access-key secret"
        else
            print_warning "Secret minio-access-key already exists"
        fi
        
        if ! gcloud secrets describe minio-secret-key &>/dev/null; then
            echo "$MINIO_SECRET_KEY" | gcloud secrets create minio-secret-key --data-file=-
            print_status "Created minio-secret-key secret"
        else
            print_warning "Secret minio-secret-key already exists"
        fi
        
        if ! gcloud secrets describe jwt-access-secret &>/dev/null; then
            echo "$JWT_ACCESS_SECRET" | gcloud secrets create jwt-access-secret --data-file=-
            print_status "Created jwt-access-secret secret"
        else
            print_warning "Secret jwt-access-secret already exists"
        fi

        if ! gcloud secrets describe jwt-refresh-secret &>/dev/null; then
            echo "$JWT_REFRESH_SECRET" | gcloud secrets create jwt-refresh-secret --data-file=-
            print_status "Created jwt-refresh-secret secret"
        else
            print_warning "Secret jwt-refresh-secret already exists"
        fi

        if ! gcloud secrets describe database-url &>/dev/null; then
            echo "$DATABASE_URL" | gcloud secrets create database-url --data-file=-
            print_status "Created database-url secret"
        else
            print_warning "Secret database-url already exists"
        fi
    else
        print_error ".env file not found. Please ensure your environment variables are set."
        exit 1
    fi
}

# Function to build and deploy using Cloud Build
deploy_service() {
    print_status "Building and deploying to Cloud Run..."
    
    # Submit build to Cloud Build
    gcloud builds submit --config cloudbuild.yaml
    
    print_status "Deployment completed successfully!"
}

# Function to get service URL
get_service_url() {
    SERVICE_URL=$(gcloud run services describe $SERVICE_NAME \
        --region=$REGION \
        --format="value(status.url)" 2>/dev/null || echo "")
    
    if [ -n "$SERVICE_URL" ]; then
        print_status "Service deployed at: $SERVICE_URL"
        print_status "Health check: $SERVICE_URL/health"
    fi
}

# Function to test the deployed service
test_deployment() {
    if [ -n "$SERVICE_URL" ]; then
        print_status "Testing deployment..."
        
        # Test health endpoint
        if curl -s "$SERVICE_URL/healthz" | grep -q "ok"; then
            print_status "Health check passed ✓"
        else
            print_warning "Health check failed. Check Cloud Run logs for details."
        fi
        
        print_status "To test login endpoint:"
        echo "curl -X POST $SERVICE_URL/auth/login -H 'Content-Type: application/json' -d '{\"email\":\"user@example.com\",\"password\":\"password\",\"deviceName\":\"cli\",\"deviceType\":\"WEB\"}'"
    fi
}

# Main deployment flow
main() {
    echo "🚀 Starting deployment of Object Store API to Google Cloud Run"
    echo "=============================================================="
    
    check_gcloud
    enable_apis
    create_secrets
    deploy_service
    get_service_url
    test_deployment
    
    echo ""
    echo "=============================================================="
    echo -e "${GREEN}✅ Deployment completed successfully!${NC}"
    echo ""
    echo "Next steps:"
    echo "1. Test your API endpoints using the service URL above"
    echo "2. Configure your mobile app to use the new endpoint"
    echo "3. Monitor logs: gcloud run services logs tail $SERVICE_NAME --region=$REGION"
    echo ""
}

# Run main function
main "$@"
