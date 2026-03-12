import { crawlApp } from './tools/crawler.js';
import { screenshotAllPages } from './tools/screenshotter.js';
import { analyzeAllPages } from './tools/analyzer.js';
import { recordInteractions, RecordingAction } from './tools/recorder.js';
import { generateScript } from './tools/scriptwriter.js';
import { closeBrowser } from './utils/browser.js';
import * as path from 'path';
import 'dotenv/config';

async function testPhase2A() {
    const testUrl = 'https://playwright.dev';
    const outputDir = path.join(process.cwd(), 'output', 'playwright.dev');

    console.log('\n🎬 GENROLL - Phase 2A Test');
    console.log(`📍 Target: ${testUrl}\n`);

    try {
        // Step 1: Use existing analysis or re-run Phase 1
        console.log('🔍 Running Phase 1 pipeline...');
        const pages = await crawlApp(testUrl);
        console.log(`   Found ${pages.length} pages`);

        if (pages.length === 0) {
            console.error('❌ No pages found to process.');
            return;
        }

        const pagesToProcess = pages.slice(0, 1); // Just 1 page for faster test
        console.log(`   Processing: ${pagesToProcess[0].url}`);

        const screenshotted = await screenshotAllPages(pagesToProcess, outputDir);
        console.log(`   Screenshotted ${screenshotted.length} pages`);

        const analyses = await analyzeAllPages(screenshotted, outputDir);
        await closeBrowser(); // Close Phase 1 browser
        console.log(`   ✅ Analyzed ${analyses.length} pages\n`);

        // Step 2: Generate script
        console.log('📝 Generating voiceover script...');
        const script = await generateScript(
            analyses,
            'Create a quick product tour showing what Playwright does and its key features',
            outputDir
        );
        console.log(`   ✅ Script: "${script.title}" (${script.totalDuration}s, ${script.segments.length} segments)\n`);

        // Print script preview
        for (const seg of script.segments) {
            console.log(`   📄 [${seg.pageTitle}] (${seg.duration}s)`);
            console.log(`      "${seg.narration.slice(0, 80)}..."`);
        }

        // Step 3: Record a simple interaction
        console.log('\n🎥 Recording browser interaction...');
        const testActions: RecordingAction[] = [
            { type: 'scroll', duration: 2000, description: 'Scroll down homepage' },
            { type: 'wait', duration: 1500, description: 'Pause on features section' },
            { type: 'scroll', duration: 2000, description: 'Continue scrolling' },
        ];

        const recording = await recordInteractions(testUrl, testActions, outputDir, 'test-recording');
        console.log(`   ✅ Video: ${recording.videoPath} (~${recording.duration}s)\n`);

        console.log('✅ Phase 2A test complete!\n');
        console.log('📂 Output:');
        console.log(`   Script: ${outputDir}/script.json`);
        console.log(`   Script (readable): ${outputDir}/script.txt`);
        console.log(`   Recording: ${recording.videoPath}`);

    } catch (error) {
        console.error('❌ Error:', error);
    }
}

testPhase2A();
