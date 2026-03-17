#!/bin/bash

# Configuration
PROJECT_ID="gen-lang-client-0415713137"
SERVICE_NAME="genroll-app"
REGION="us-central1"
IMAGE_NAME="gcr.io/$PROJECT_ID/$SERVICE_NAME"

echo "🚀 Starting GENROLL Deployment to Google Cloud Run..."

# 1. Enable APIs
echo "🔧 Ensuring APIs are enabled..."
gcloud services enable run.googleapis.com \
                       containerregistry.googleapis.com \
                       cloudbuild.googleapis.com \
                       iam.googleapis.com \
                       texttospeech.googleapis.com \
                       storage.googleapis.com \
                       --project $PROJECT_ID

echo "Waiting for APIs to propagate..."
sleep 20

# 2. Build and Submit to Google Container Registry
# This builds the container in the cloud so we don't need local Docker
echo "📦 Building container image in the cloud..."
gcloud builds submit --tag $IMAGE_NAME --project $PROJECT_ID

# 3. Deploy to Cloud Run
echo "🌍 Deploying to Cloud Run..."
gcloud run deploy $SERVICE_NAME \
  --image $IMAGE_NAME \
  --platform managed \
  --region $REGION \
  --allow-unauthenticated \
  --project $PROJECT_ID \
  --memory 2Gi \
  --cpu 2 \
  --set-env-vars="GOOGLE_APPLICATION_CREDENTIALS=gcp-key.json,GOOGLE_API_KEY=$(grep GOOGLE_API_KEY .env | cut -d '=' -f2)"

echo "✅ GENROLL is LIVE! Check the URL above."
