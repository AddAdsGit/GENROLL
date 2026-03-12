import { GoogleGenerativeAI } from '@google/generative-ai';
import 'dotenv/config';

const apiKey = process.env.GOOGLE_API_KEY;
if (!apiKey) {
    console.error('GOOGLE_API_KEY not found');
    process.exit(1);
}

const genAI = new GoogleGenerativeAI(apiKey);

async function list() {
    try {
        console.log('Fetching models...');
        const commonModels = [
            'gemini-3.1-flash-lite-preview',
            'gemini-3-flash-preview',
            'gemini-2.5-flash-preview-tts',
            'gemini-2.5-pro-preview-tts',
            'gemini-2.0-flash-lite-preview-001'
        ];

        for (const m of commonModels) {
            try {
                const model = genAI.getGenerativeModel({ model: m });
                const result = await model.generateContent('Hi');
                console.log(`✅ ${m} works!`);
            } catch (e: any) {
                console.log(`❌ ${m} failed: ${e.message.split('\n')[0]}`);
            }
        }
    } catch (e) {
        console.error(e);
    }
}

list();
