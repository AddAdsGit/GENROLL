import * as fs from 'fs';
import 'dotenv/config';

const apiKey = process.env.GOOGLE_API_KEY;

if (!apiKey) {
    console.error('❌ GOOGLE_API_KEY not found in .env file!');
    process.exit(1);
}

let genAI: any = null;
async function getGenAI() {
    if (!genAI) {
        const { GoogleGenerativeAI } = await import('@google/generative-ai');
        genAI = new GoogleGenerativeAI(apiKey!);
    }
    return genAI;
}

// Using the latest Gemini 3.1/3.0 models for better performance and context.
// Gemini 3 Flash is the recommended all-rounder.
const MAIN_MODEL = 'gemini-3-flash-preview';

export async function analyzeImage(imagePath: string, prompt: string): Promise<string> {
    const imageBuffer = fs.readFileSync(imagePath);
    const base64Image = imageBuffer.toString('base64');

    try {
        const gai = await getGenAI();
        const model = gai.getGenerativeModel({ model: MAIN_MODEL });

        const result = await model.generateContent([
            {
                inlineData: {
                    data: base64Image,
                    mimeType: 'image/png'
                }
            },
            { text: prompt },
        ]);

        const response = await result.response;
        return response.text() || '';
    } catch (e: any) {
        console.error(`[Gemini] Critical error analyzing image: ${e.message}`);
        throw e; // Rethrow since billing is enabled and this shouldn't fail normally
    }
}

export async function generateText(prompt: string): Promise<string> {
    try {
        const gai = await getGenAI();
        const model = gai.getGenerativeModel({ model: MAIN_MODEL });
        const result = await model.generateContent(prompt);
        const response = await result.response;
        return response.text() || '';
    } catch (e: any) {
        console.error(`[Gemini] Critical error generating text: ${e.message}`);
        throw e;
    }
}
