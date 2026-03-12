import { crawlApp } from './tools/crawler.js';
import { screenshotAllPages } from './tools/screenshotter.js';
import { analyzeAllPages } from './tools/analyzer.js';
import { recordInteractions, RecordingAction } from './tools/recorder.js';
import { generateScript } from './tools/scriptwriter.js';
import { narrateScript } from './tools/narrator.js';
import { compileVideo } from './tools/compiler.js';
import { closeBrowser } from './utils/browser.js';
import * as path from 'path';
import * as fs from 'fs';
import 'dotenv/config';

async function testFullPipeline() {
    const testUrl = 'https://playwright.dev';
    const domain = new URL(testUrl).hostname;
    const outputDir = path.join(process.cwd(), 'output', domain);

    console.log('\n🎬 GENROLL - Full Pipeline Test (Phase 2B)');
    console.log(`📍 Target: ${testUrl}\n`);

    try {
        // ── Phase 1: Discover & Analyze ──
        console.log('═══ Phase 1: Discovery & Analysis ═══\n');

        console.log('🔍 Crawling...');
        const pages = await crawlApp(testUrl);
        const pagesToProcess = pages.slice(0, 2); // Only 2 pages for speed

        console.log('📸 Screenshotting...');
        const screenshotted = await screenshotAllPages(pagesToProcess, outputDir);

        console.log('🧠 Analyzing...');
        const analyses = await analyzeAllPages(screenshotted, outputDir);
        await closeBrowser();
        console.log(`✅ Phase 1 done: ${analyses.length} pages analyzed\n`);

        // ── Phase 2A: Script & Record ──
        console.log('═══ Phase 2A: Script & Recording ═══\n');

        console.log('📝 Generating script...');
        const script = await generateScript(
            analyses,
            'Create a quick 20-second overview of what Playwright does.',
            outputDir
        );
        console.log(`✅ Script: "${script.title}" (${script.totalDuration}s)\n`);

        console.log('🎥 Recording interactions...');
        const actions: RecordingAction[] = [
            { type: 'wait', duration: 2000, description: 'Show homepage hero' },
            { type: 'scroll', duration: 2000, description: 'Scroll to features' },
            { type: 'wait', duration: 2000, description: 'Pause on features' },
        ];
        const recordingPath = path.join(outputDir, 'explainer-raw.webm');
        const recording = await recordInteractions(testUrl, actions, outputDir, 'explainer-raw');
        console.log(`✅ Recorded: ${recording.videoPath}\n`);

        // ── Phase 2B: Narrate & Compile ──
        console.log('═══ Phase 2B: Narration & Compilation ═══\n');

        console.log('🎙️ Generating voiceover...');
        const narrations = await narrateScript(script, outputDir);
        console.log(`✅ Generated ${narrations.length} audio segments\n`);

        console.log('🎬 Compiling final video...');
        const result = await compileVideo(recording.videoPath, narrations, outputDir, 'final-explainer');

        console.log(`\n${'═'.repeat(60)}`);
        console.log(`🎉 DONE! Final video: ${result.outputPath}`);
        console.log(`   Size: ${(result.fileSize / 1024 / 1024).toFixed(2)} MB`);
        console.log(`   Duration: ~${result.duration}s`);
        console.log(`${'═'.repeat(60)}\n`);

    } catch (error) {
        console.error('❌ Pipeline error:', error);
    }
}

testFullPipeline();
