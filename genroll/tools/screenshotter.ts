import { createPage } from '../utils/browser.js';
import { PageInfo } from '../models/schemas.js';
import * as fs from 'fs';
import * as path from 'path';

export async function screenshotPage(pageInfo: PageInfo, outputDir: string, domain?: string): Promise<string> {
    const { context, page } = await createPage(domain);

    try {
        try {
            await page.goto(pageInfo.url, { waitUntil: 'networkidle', timeout: 30000 });
        } catch (error) {
            console.warn(`[Screenshotter] Warning: ${pageInfo.url} didn't fully load (networkidle), trying domcontentloaded.`);
            try {
                await page.goto(pageInfo.url, { waitUntil: 'domcontentloaded', timeout: 15000 });
            } catch (innerError) {
                console.error(`[Screenshotter] Failed to load: ${pageInfo.url}`);
                return '';
            }
        }

        // Create output directory
        fs.mkdirSync(outputDir, { recursive: true });

        // Generate filename from path
        const safeName = pageInfo.path.replace(/\//g, '_').replace(/^_/, '') || 'home';
        const filename = `${safeName}.png`;
        const filepath = path.join(outputDir, filename);

        // Take full-page screenshot
        await page.screenshot({
            path: filepath,
            fullPage: true,
        });

        console.log(`[Screenshotter] Saved: ${filepath}`);

        // Update pageInfo with screenshot path
        pageInfo.screenshotPath = filepath;
        return filepath;

    } catch (e) {
        console.error(`[Screenshotter] Error capturing ${pageInfo.url}:`, e);
        return '';
    } finally {
        await context.close();
    }
}

export async function screenshotAllPages(pages: PageInfo[], outputDir: string, domain?: string): Promise<PageInfo[]> {
    const successfulPages: PageInfo[] = [];
    for (const pageInfo of pages) {
        const result = await screenshotPage(pageInfo, outputDir, domain);
        if (result) {
            successfulPages.push(pageInfo);
        } else {
            console.warn(`[Screenshotter] Skipping ${pageInfo.url} due to failure.`);
        }
    }
    return successfulPages;
}
