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
    filename: string = 'explainer',
    audioMarkers: Record<string, number> = {}
): Promise<CompilationResult> {
    console.log(`[Compiler] Starting video compilation...`);

    const outputPath = path.join(outputDir, `${filename}.mp4`);
    const audioPaths = narrations.map(n => n.audioPath).filter(p => fs.existsSync(p) && fs.statSync(p).size > 0);

    try {
        if (audioPaths.length > 0) {
            // Step 1: Precision Merge video + all audio segments
            console.log(`[Compiler] Precision merging video + ${audioPaths.length} audio segments...`);
            
            // Build the filter_complex for precision sync:
            // [1:a]adelay=T1|T1[a1]; [2:a]adelay=T2|T2[a2]... [a1][a2]...amix=inputs=N[out]
            
            const inputs = [`-i "${videoPath}"`];
            const delays: string[] = [];
            const amixInputs: string[] = [];

            for (let i = 0; i < narrations.length; i++) {
                const n = narrations[i];
                if (!fs.existsSync(n.audioPath) || fs.statSync(n.audioPath).size === 0) continue;
                
                inputs.push(`-i "${n.audioPath}"`);
                
                // NEW: Use absolute action start time from recording session
                // FALLBACK: cumulative duration if markers are missing
                let timestampMs = audioMarkers[`audio_${i}`];
                
                if (timestampMs === undefined) {
                    timestampMs = narrations.slice(0, i).reduce((sum, prev) => sum + (prev.exactDuration || prev.segment.duration), 0) * 1000;
                }
                
                // adelay uses ms. Format: adelay=delay_left|delay_right
                delays.push(`[${inputs.length - 1}:a]adelay=${Math.round(timestampMs)}|${Math.round(timestampMs)}[a${i}]`);
                amixInputs.push(`[a${i}]`);
            }

            const filterComplex = `${delays.join('; ')}; ${amixInputs.join('')}amix=inputs=${amixInputs.length}:normalize=0[aout]`;

            // Removing -shortest: ensures audio finishes even if video is slightly shorter
            // Ffmpeg will "freeze" the video on the last frame by default if video ends before audio.
            execSync(
                `ffmpeg ${inputs.join(' ')} -filter_complex "${filterComplex}" -map 0:v -map "[aout]" -c:v libx264 -c:a aac -y "${outputPath}"`,
                { stdio: 'pipe' }
            );

            console.log(`[Compiler] Precision sync merge complete.`);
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
