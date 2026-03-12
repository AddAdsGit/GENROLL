import { execSync } from 'child_process';
import { NarrationResult } from './narrator.js';
import * as fs from 'fs';
import * as path from 'path';

export interface CompilationResult {
    outputPath: string;
    duration: number;
    fileSize: number;
}

/**
 * Concatenate multiple audio files into one by re-encoding.
 * This is more robust than the concat demuxer for files with varying parameters.
 */
async function concatAudio(audioPaths: string[], outputPath: string): Promise<void> {
    if (audioPaths.length === 0) {
        throw new Error('No audio files to concatenate');
    }

    if (audioPaths.length === 1) {
        fs.copyFileSync(audioPaths[0], outputPath);
        return;
    }

    // Build the filter_complex string: [0:a][1:a]...concat=n=N:v=0:a=1[a]
    const inputs = audioPaths.map((p, i) => `-i "${p}"`).join(' ');
    const filterInputs = audioPaths.map((_, i) => `[${i}:a]`).join('');
    const filter = `${filterInputs}concat=n=${audioPaths.length}:v=0:a=1[a]`;

    try {
        execSync(
            `ffmpeg ${inputs} -filter_complex "${filter}" -map "[a]" -acodec libmp3lame -y "${outputPath}"`,
            { stdio: 'pipe' }
        );
    } catch (error: any) {
        console.error(`[Compiler] concatAudio failed: ${error.message}`);
        throw error;
    }
}

/**
 * Merge video and audio into the final output video.
 */
export async function compileVideo(
    videoPath: string,
    narrations: NarrationResult[],
    outputDir: string,
    filename: string = 'explainer'
): Promise<CompilationResult> {
    console.log(`[Compiler] Starting video compilation...`);

    const outputPath = path.join(outputDir, `${filename}.mp4`);
    const audioPaths = narrations.map(n => n.audioPath).filter(p => fs.existsSync(p) && fs.statSync(p).size > 0);

    try {
        if (audioPaths.length > 0) {
            // Step 1: Concatenate all audio segments
            const combinedAudioPath = path.join(outputDir, 'combined_audio.mp3');
            console.log(`[Compiler] Combining ${audioPaths.length} audio segments...`);
            await concatAudio(audioPaths, combinedAudioPath);

            // Step 2: Merge video + combined audio
            console.log(`[Compiler] Merging video + audio...`);
            // We use libx264 for compatibility and aac for audio. 
            // -shortest ensures the video doesn't keep running if one stream ends.
            execSync(
                `ffmpeg -i "${videoPath}" -i "${combinedAudioPath}" -c:v libx264 -c:a aac -shortest -y "${outputPath}"`,
                { stdio: 'pipe' }
            );

            if (fs.existsSync(combinedAudioPath)) fs.unlinkSync(combinedAudioPath);
        } else {
            console.log(`[Compiler] No audio available, converting video only...`);
            execSync(
                `ffmpeg -i "${videoPath}" -c:v libx264 -y "${outputPath}"`,
                { stdio: 'pipe' }
            );
        }

        const stats = fs.statSync(outputPath);
        console.log(`[Compiler] ✅ Output: ${outputPath} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`);

        return {
            outputPath,
            duration: narrations.reduce((sum, n) => sum + n.segment.duration, 0),
            fileSize: stats.size,
        };
    } catch (error: any) {
        console.error(`[Compiler] ❌ ffmpeg error:`, error.message);

        // Fallback: just copy the raw video
        if (fs.existsSync(videoPath)) {
            const fallbackExt = path.extname(videoPath);
            const fallbackPath = path.join(outputDir, `${filename}-fallback${fallbackExt}`);
            fs.copyFileSync(videoPath, fallbackPath);
            return {
                outputPath: fallbackPath,
                duration: 0,
                fileSize: fs.statSync(fallbackPath).size,
            };
        }
        throw error;
    }
}
