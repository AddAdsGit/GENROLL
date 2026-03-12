import { GoogleGenerativeAI } from '@google/generative-ai';
import { ScriptSegment, VideoScript } from './scriptwriter.js';
import * as fs from 'fs';
import * as path from 'path';
import 'dotenv/config';

const apiKey = process.env.GOOGLE_API_KEY;
if (!apiKey) {
    console.error('❌ GOOGLE_API_KEY not found in .env');
    process.exit(1);
}

const genAI = new GoogleGenerativeAI(apiKey);

/**
 * Probe an audio file for its exact duration using ffprobe.
 */
function probeAudioDuration(audioPath: string, fallback: number): number {
    try {
        const { execSync } = require('child_process');
        const output = execSync(
            `ffprobe -v quiet -show_entries format=duration -of csv=p=0 "${audioPath}"`,
            { encoding: 'utf-8' }
        ).trim();
        const duration = parseFloat(output);
        if (!isNaN(duration) && duration > 0) {
            console.log(`   [Probe] Exact audio duration: ${duration.toFixed(2)}s`);
            return duration;
        }
    } catch (err: any) {
        console.warn(`   [Probe] ffprobe failed, using estimate: ${fallback}s`);
    }
    return fallback;
}

export interface NarrationResult {
    audioPath: string;
    segment: ScriptSegment;
    exactDuration: number;   // Exact audio duration in seconds from ffprobe
}

/**
 * Generate audio for a single script segment using Gemini TTS.
 * Falls back to silence if TTS fails (e.g., rate limit).
 */
async function narrateSegment(
    segment: ScriptSegment,
    outputDir: string,
    index: number
): Promise<NarrationResult> {
    const audioDir = path.join(outputDir, 'audio');
    fs.mkdirSync(audioDir, { recursive: true });

    const filename = `segment_${index.toString().padStart(2, '0')}.mp3`;
    const audioPath = path.join(audioDir, filename);

    try {
        console.log(`[Narrator] Generating audio for "${segment.pageTitle}" (${segment.duration}s)...`);

        // Use Gemini 2.5 Flash TTS
        const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash-preview-tts' });

        const result = await model.generateContent({
            contents: [
                {
                    role: 'user',
                    parts: [
                        {
                            text: `TTS the following narration in a professional, friendly tone for a SaaS explainer video. Speak clearly and at a moderate pace:\n\n"${segment.narration}"`,
                        },
                    ],
                },
            ],
            generationConfig: {
                responseModalities: ['AUDIO'],
                // Using defaults for voice to ensure audible output
            } as any,
        });

        const response = result.response;

        if (response.candidates && response.candidates[0]) {
            const parts = response.candidates[0].content.parts;
            for (const part of parts) {
                if ((part as any).inlineData) {
                    const inlineData = (part as any).inlineData;
                    const audioData = inlineData.data;
                    const mimeType = inlineData.mimeType;

                    console.log(`   [Narrator] Received audio (${mimeType})`);

                    const pcmBuffer = Buffer.from(audioData, 'base64');
                    const tempRawPath = audioPath + '.raw';
                    fs.writeFileSync(tempRawPath, pcmBuffer);

                    // Convert raw PCM to MP3 using ffmpeg
                    // Parameters: 16-bit little-endian, 24kHz, 1 channel
                    const { execSync } = await import('child_process');
                    try {
                        execSync(
                            `ffmpeg -f s16le -ar 24000 -ac 1 -i "${tempRawPath}" -acodec libmp3lame -y "${audioPath}"`,
                            { stdio: 'pipe' }
                        );
                        console.log(`   ✅ Audio converted and saved: ${audioPath}`);
                    } finally {
                        if (fs.existsSync(tempRawPath)) fs.unlinkSync(tempRawPath);
                    }

                    return { audioPath, segment, exactDuration: probeAudioDuration(audioPath, segment.duration) };
                }
            }
        }

        throw new Error('No audio data found in response');
    } catch (error: any) {
        console.warn(`   ⚠️ TTS failed for "${segment.pageTitle}": ${error.message}`);

        // Fallback: create a silent audio placeholder using ffmpeg
        const { execSync } = await import('child_process');
        try {
            execSync(
                `ffmpeg -f lavfi -i anullsrc=r=44100:cl=mono -t ${segment.duration} -q:a 9 "${audioPath}" -y`,
                { stdio: 'pipe' }
            );
            console.log(`   📝 Created silent placeholder: ${audioPath}`);
        } catch {
            fs.writeFileSync(audioPath, Buffer.alloc(0));
            console.log(`   📝 Created empty placeholder: ${audioPath}`);
        }

        return { audioPath, segment, exactDuration: probeAudioDuration(audioPath, segment.duration) };
    }
}

/**
 * Generate audio for all script segments.
 */
export async function narrateScript(
    script: VideoScript,
    outputDir: string
): Promise<NarrationResult[]> {
    console.log(`[Narrator] Generating audio for ${script.segments.length} segments...`);

    const results: NarrationResult[] = [];

    for (let i = 0; i < script.segments.length; i++) {
        const result = await narrateSegment(script.segments[i], outputDir, i);
        results.push(result);

        // Rate limiting delay if needed, but since billing is on, we might be able to go faster.
        // Let's keep a small delay just in case of preemptive throttling.
        if (i < script.segments.length - 1) {
            console.log('   ⏳ Waiting 1s before next TTS call...');
            await new Promise(resolve => setTimeout(resolve, 1000));
        }
    }

    return results;
}
