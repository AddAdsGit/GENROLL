
import { synthesizeSpeech } from './utils/gcp_utils.js';
import * as fs from 'fs';
import * as path from 'path';
import dotenv from 'dotenv';

dotenv.config();

async function testTTS() {
    console.log("🚀 Testing GCP Text-to-Speech Health...");
    try {
        const text = "Hello! This is a test of the GenRoll audio generation engine. If you hear this, the API is healthy.";
        const outputDir = path.join(process.cwd(), 'output', 'test');
        if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
        
        const audioPath = path.join(outputDir, 'health_test.mp3');
        
        console.log("📡 Sending request to Google Cloud TTS...");
        const result = await synthesizeSpeech(text, audioPath);
        
        if (result && fs.existsSync(audioPath)) {
            const stats = fs.statSync(audioPath);
            console.log(`✅ TTS SUCCESS! Audio saved to: ${audioPath} (${stats.size} bytes)`);
            process.exit(0);
        } else {
            console.error("❌ TTS FAILED: File was not created or return was empty.");
            process.exit(1);
        }
    } catch (error: any) {
        console.error("❌ TTS FATAL ERROR:", error.message);
        if (error.message.includes('quota') || error.message.includes('Limit')) {
            console.error("🚨 QUOTA LIMIT REACHED!");
        }
        process.exit(1);
    }
}

testTTS();
