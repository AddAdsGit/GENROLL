import { GoogleGenerativeAI } from '@google/generative-ai';
import * as fs from 'fs';
import 'dotenv/config';

const apiKey = process.env.GOOGLE_API_KEY;
const genAI = new GoogleGenerativeAI(apiKey!);

async function testTTS() {
    try {
        console.log('Testing Gemini 2.5 Flash TTS...');
        const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash-preview-tts' });

        const result = await model.generateContent({
            contents: [
                {
                    role: 'user',
                    parts: [
                        { text: 'Hello, this is a test of the video generation system.' }
                    ]
                }
            ],
            generationConfig: {
                responseModalities: ['AUDIO'],
                // Try without voiceConfig to use defaults
            } as any
        });

        const response = result.response;
        console.log('Response received.');

        if (response.candidates && response.candidates[0].content.parts[0]) {
            const part = response.candidates[0].content.parts[0];
            if ((part as any).inlineData) {
                const mimeType = (part as any).inlineData.mimeType;
                const data = (part as any).inlineData.data;
                console.log(`MimeType: ${mimeType}`);
                console.log(`Data length: ${data.length}`);
                console.log(`First 100 chars of base64: ${data.substring(0, 100)}`);

                const buffer = Buffer.from(data, 'base64');
                fs.writeFileSync('test_tts.mp3', buffer);
                console.log('Saved to test_tts.mp3');
            } else {
                console.log('No inlineData found in part:', JSON.stringify(part, null, 2));
            }
        } else {
            console.log('No candidates found');
        }
    } catch (e: any) {
        console.error('Error:', e.message);
    }
}

testTTS();
