import { crawlApp } from './tools/crawler.js';
import { screenshotAllPages } from './tools/screenshotter.js';
import { analyzeAllPages } from './tools/analyzer.js';
import { closeBrowser } from './utils/browser.js';
import * as fs from 'fs';
import * as path from 'path';
import 'dotenv/config';

async function main() {
    const testUrl = process.argv[2] || 'https://example.com';

    console.log(`\n🚀 GENROLL - SaaS Explainer Engine`);
    console.log(`📍 Target: ${testUrl}\n`);

    try {
        // Step 1: Crawl
        console.log('🔍 Step 1: Discovering pages...');
        const pages = await crawlApp(testUrl);
        console.log(`   Found ${pages.length} pages\n`);

        // Step 2: Screenshot (limit to first 10 pages for testing)
        const pagesToScreenshot = pages.slice(0, 10);
        const domain = new URL(testUrl).hostname;
        const outputDir = path.join(process.cwd(), 'output', domain);

        console.log(`📸 Step 2: Taking screenshots (first ${pagesToScreenshot.length} pages)...`);
        await screenshotAllPages(pagesToScreenshot, outputDir);
        console.log(`   Screenshots saved to: ${outputDir}\n`);

        // Step 3: Analyze with Gemini Vision
        console.log(`🧠 Step 3: Analyzing pages with Gemini Vision...`);
        const analyses = await analyzeAllPages(pagesToScreenshot, outputDir);
        console.log(`   Analyzed ${analyses.length} pages\n`);

        // Summary table
        console.log('📊 Page Summary:');
        console.log('─'.repeat(80));
        for (const a of analyses) {
            const tag = a.tag === 'feature-rich' ? '🟢' : a.tag === 'login-required' ? '🔴' : '🟡';
            console.log(`   ${tag} [${a.tag}] ${a.page.title || a.page.path}`);
            console.log(`      ${a.purpose}`);
            console.log(`      Elements: ${a.interactiveElements.length} | Actions: ${a.suggestedActions.length}`);
        }
        console.log('─'.repeat(80) + '\n');

        // Step 4: Save manifest
        const manifest = {
            url: testUrl,
            domain,
            totalPagesFound: pages.length,
            pagesScreenshotted: pagesToScreenshot.length,
            pages: pagesToScreenshot,
            analyses: analyses,
            createdAt: new Date().toISOString(),
        };

        const manifestPath = path.join(outputDir, 'manifest.json');
        fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
        console.log(`📋 Step 4: Manifest saved to: ${manifestPath}`);

        console.log('\n✅ Phase 1B complete!');
        console.log(`   📁 Output: ${outputDir}`);

    } catch (error) {
        console.error('❌ Error:', error);
    } finally {
        await closeBrowser();
    }
}

main();
