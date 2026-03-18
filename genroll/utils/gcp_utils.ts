import { TextToSpeechClient } from '@google-cloud/text-to-speech';
import { Storage } from '@google-cloud/storage';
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

const ttsClient = new TextToSpeechClient(authOptions);
const storage = new Storage(authOptions);

/**
 * Synthesize speech using Google Cloud Text-to-Speech
 */
export async function synthesizeSpeech(text: string, outputPath: string): Promise<string> {
    console.log(`[GCP TTS] Synthesizing: "${text.substring(0, 50)}..."`);
    
    const request = {
        input: { text },
        voice: { languageCode: 'en-US', ssmlGender: 'NEUTRAL' as const },
        audioConfig: { 
            audioEncoding: 'MP3' as const,
            effectsProfileId: ['small-bluetooth-speaker-class-device'], // Optimization for common speakers
            pitch: 0,
            speakingRate: 1.0,
            volumeGainDb: 3.0 // Increase volume by 3dB
        },
    };

    const [response] = await ttsClient.synthesizeSpeech(request);
    
    if (!response.audioContent) {
        throw new Error('GCP TTS: No audio content in response');
    }

    fs.writeFileSync(outputPath, response.audioContent as Buffer);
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
