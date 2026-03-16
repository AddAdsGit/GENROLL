# Stage 1: Build Frontend
FROM node:20-slim AS frontend-builder
WORKDIR /app/client
COPY client/package*.json ./
RUN npm install
COPY client/ ./
RUN npm run build

# Stage 2: Build Backend & Production Image
FROM mcr.microsoft.com/playwright:v1.42.1-focal
WORKDIR /app

# Install ffmpeg and system deps
RUN apt-get update && apt-get install -y ffmpeg && rm -rf /var/lib/apt/lists/*

# Copy root package files
COPY package*.json ./
RUN npm install

# Copy source code
COPY . .

# Copy built frontend to backend static folder
RUN mkdir -p client/dist
COPY --from=frontend-builder /app/client/dist ./client/dist

# Build the project (compile TS)
# Assuming you use tsx for running, we don't strictly need a build step if using watch/tsx
# but for production it's better to compile.
# For simplicity in this hackathon, we'll use tsx in the entrypoint.

# Expose ports
EXPOSE 3001
EXPOSE 5173

# Set environment variables
ENV NODE_ENV=production
ENV HEADLESS=true

# Start the unified server (or separate if preferred)
# In this app, concurrently is used to run both.
CMD ["npm", "run", "dev"]
