import { Storage } from '@google-cloud/storage';
import { GoogleAuth } from 'google-auth-library';
import * as fs from 'fs';
import * as path from 'path';
import 'dotenv/config';

// GCP Credentials can be provided via GOOGLE_APPLICATION_CREDENTIALS env var
// which points to the gcp-key.json file path.

const keyPath = path.join(process.cwd(), 'gcp-key.json');
const authOptions = fs.existsSync(keyPath) 
    ? { keyFilename: keyPath } 
    : { apiKey: process.env.GOOGLE_API_KEY };

if (fs.existsSync(keyPath)) {
    console.log(`[GCP Auth] 🛡️ Using Service Account key from ${keyPath}`);
} else {
    console.warn(`[GCP Auth] ⚠️ gcp-key.json not found, falling back to API Key.`);
}

const storage = new Storage(authOptions);

// Use GoogleAuth specifically for REST TTS to bypass gRPC networking hangs
const ttsAuth = new GoogleAuth({
    keyFilename: fs.existsSync(keyPath) ? keyPath : undefined,
    scopes: ['https://www.googleapis.com/auth/cloud-platform']
});

/**
 * Synthesize speech using Google Cloud Text-to-Speech (REST API fallback)
 */
export async function synthesizeSpeech(text: string, outputPath: string): Promise<string> {
    console.log(`[GCP TTS] Synthesizing via REST: "${text.substring(0, 50)}..."`);
    
    // Acquire OAuth token for the REST call
    const client = await ttsAuth.getClient();
    const tokenResponse = await client.getAccessToken();
    const accessToken = tokenResponse.token;

    if (!accessToken) {
        throw new Error('Failed to acquire GCP access token for TTS');
    }

    const requestBody = {
        input: { text },
        voice: { languageCode: 'en-US', ssmlGender: 'NEUTRAL' },
        audioConfig: { 
            audioEncoding: 'MP3',
            effectsProfileId: ['small-bluetooth-speaker-class-device'],
            pitch: 0,
            speakingRate: 1.0,
            volumeGainDb: 3.0
        },
    };

    // Use native Node fetch with 30s timeout signal
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    let base64Audio = '';
    try {
        const response = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json; charset=utf-8'
            },
            body: JSON.stringify(requestBody),
            signal: controller.signal
        });

        if (!response.ok) {
            const errText = await response.text();
            throw new Error(`GCP TTS REST Error (${response.status}): ${errText}`);
        }

        const data = await response.json();
        if (!data.audioContent) {
            throw new Error('GCP TTS: No audio content in response');
        }
        base64Audio = data.audioContent;
    } finally {
        clearTimeout(timeout);
    }

    fs.writeFileSync(outputPath, Buffer.from(base64Audio, 'base64'));
    console.log(`[GCP TTS] ✅ Audio saved to: ${outputPath}`);
    
    return outputPath;
}

/**
 * Upload a file to Google Cloud Storage
 */
export async function uploadToGCS(localPath: string, bucketName: string, destinationName: string): Promise<string> {
    console.log(`[GCP Storage] Uploading ${path.basename(localPath)} to gs://${bucketName}/${destinationName}`);
    
    await storage.bucket(bucketName).upload(localPath, {
        destination: destinationName,
        public: true, // Make it public for easy sharing/viewing in the hackathon demo
    });

    const publicUrl = `https://storage.googleapis.com/${bucketName}/${destinationName}`;
    console.log(`[GCP Storage] ✅ Uploaded. Public URL: ${publicUrl}`);
    
    return publicUrl;
}
