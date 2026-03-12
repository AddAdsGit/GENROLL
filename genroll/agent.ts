import { crawlApp } from './tools/crawler.js';
import { screenshotAllPages } from './tools/screenshotter.js';
import { analyzeAllPages } from './tools/analyzer.js';
import { closeBrowser } from './utils/browser.js';
import * as path from 'path';
import * as fs from 'fs';
import 'dotenv/config';

/**
 * GENROLL Agent Tools
 * These are defined in a structure compatible with Google ADK
 */
const tools = {
    discover_pages: {
        description: 'Discovers all navigable pages in a SaaS application from its URL. Returns a list of pages with their URLs and titles.',
        parameters: {
            type: 'object',
            properties: {
                url: { type: 'string', description: 'The URL of the SaaS application to crawl' }
            },
            required: ['url']
        },
        handler: async ({ url }: { url: string }) => {
            console.log(`[Agent] Discovery started for: ${url}`);
            const pages = await crawlApp(url);
            return JSON.stringify(pages, null, 2);
        }
    },

    screenshot_pages: {
        description: 'Takes full-page screenshots of discovered pages. Call discover_pages first.',
        parameters: {
            type: 'object',
            properties: {
                pages_json: { type: 'string', description: 'JSON string of pages array from discover_pages' },
                domain: { type: 'string', description: 'Domain name for output folder' },
                max_pages: { type: 'number', description: 'Max pages to screenshot (default: 10)' }
            },
            required: ['pages_json', 'domain']
        },
        handler: async ({ pages_json, domain, max_pages = 10 }: { pages_json: string; domain: string; max_pages?: number }) => {
            const pages = JSON.parse(pages_json);
            const pagesToScreenshot = pages.slice(0, max_pages);
            const outputDir = path.join(process.cwd(), 'output', domain);

            console.log(`[Agent] Screenshotting ${pagesToScreenshot.length} pages into: ${outputDir}`);
            const successfulPages = await screenshotAllPages(pagesToScreenshot, outputDir);

            return JSON.stringify({ outputDir, count: successfulPages.length, pages: successfulPages }, null, 2);
        }
    },

    analyze_pages: {
        description: 'Analyzes screenshots using Gemini Vision AI. Identifies page purpose, interactive elements, and tags each page. Call screenshot_pages first.',
        parameters: {
            type: 'object',
            properties: {
                pages_json: { type: 'string', description: 'JSON string of pages with screenshotPath filled' },
                output_dir: { type: 'string', description: 'Output directory path' }
            },
            required: ['pages_json', 'output_dir']
        },
        handler: async ({ pages_json, output_dir }: { pages_json: string; output_dir: string }) => {
            const pages = JSON.parse(pages_json);
            console.log(`[Agent] Starting Gemini analysis for ${pages.length} pages...`);

            const analyses = await analyzeAllPages(pages, output_dir);

            // Save manifest
            const manifest = {
                totalPages: pages.length,
                analyses: analyses,
                createdAt: new Date().toISOString(),
            };
            const manifestPath = path.join(output_dir, 'manifest.json');
            fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

            const summary = analyses.map(a => ({
                page: a.page.title || a.page.path,
                tag: a.tag,
                purpose: a.purpose.substring(0, 100) + '...',
                elements: a.interactiveElements.length,
                actions: a.suggestedActions.length,
            }));

            await closeBrowser();
            return JSON.stringify(summary, null, 2);
        }
    }
};

const SYSTEM_PROMPT = `You are GENROLL, an AI agent that maps and analyzes SaaS applications to prepare them for explainer video generation.

When a user gives you a SaaS URL:
1. First use discover_pages() to find all navigable pages.
2. Then use screenshot_pages() to capture full-page screenshots.
3. Finally use analyze_pages() to understand each page with AI vision.

After analysis, present a clear summary showing:
- Total pages found
- Each page's purpose and tag (🟢 feature-rich, 🟡 simple, 🔴 login-required)  
- Number of interactive elements per page
- Recommended pages to create explainer videos for (feature-rich pages)

Be encouraging and explain findings in simple, non-technical language.
Always suggest which pages would make the best explainer videos.`;

export { tools, SYSTEM_PROMPT };
