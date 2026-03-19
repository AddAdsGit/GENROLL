import { exec } from 'child_process';
import { promisify } from 'util';
const execAsync = promisify(exec);
import { GoogleGenerativeAI } from '@google/generative-ai';
import { ScriptSegment, VideoScript } from '../models/schemas.js';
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
async function probeAudioDuration(audioPath: string, fallback: number): Promise<number> {
    try {
        const { stdout } = await execAsync(
            `ffprobe -v quiet -show_entries format=duration -of csv=p=0 "${audioPath}"`
        );
        const duration = parseFloat(stdout.trim());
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
        console.log(`[Narrator] Generating professional audio for "${segment.pageTitle}" (${segment.duration}s)...`);

        // Use Google Cloud Text-to-Speech via utility
        const { synthesizeSpeech } = await import('../utils/gcp_utils.js');
        await synthesizeSpeech(segment.narration, audioPath);

        const exactDur = await probeAudioDuration(audioPath, segment.duration);
        return { audioPath, segment, exactDuration: exactDur };
    } catch (error: any) {
        console.warn(`   ⚠️ TTS failed for "${segment.pageTitle}": ${error.message}`);

        // Fallback: create a silent audio placeholder using ffmpeg
        try {
            await execAsync(
                `ffmpeg -f lavfi -i anullsrc=r=44100:cl=mono -t ${segment.duration} -q:a 9 "${audioPath}" -y`
            );
            console.log(`   📝 Created silent placeholder: ${audioPath}`);
        } catch {
            fs.writeFileSync(audioPath, Buffer.alloc(0));
            console.log(`   📝 Created empty placeholder: ${audioPath}`);
        }

        const exactDur = await probeAudioDuration(audioPath, segment.duration);
        return { audioPath, segment, exactDuration: exactDur };
    }
}

/**
 * Generate audio for all script segments in parallel.
 */
export async function narrateScript(
    script: VideoScript,
    outputDir: string
): Promise<NarrationResult[]> {
    console.log(`[Narrator] Generating audio for ${script.segments.length} segments in parallel...`);

    // Fire all TTS calls concurrently
    const promises = script.segments.map((seg: ScriptSegment, i: number) => narrateSegment(seg, outputDir, i));
    const results = await Promise.all(promises);

    console.log(`[Narrator] ✅ All ${results.length} segments narrated.`);
    return results;
}
