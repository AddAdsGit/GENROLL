import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { logger } from './logger.js';
import { injectSession } from './session.js';
import { browserRegistry } from './browser_registry.js';

let browser: Browser | null = null;
let currentHeadlessState: boolean | null = null;

export async function getBrowser(headless: boolean = true): Promise<Browser> {
    // If browser exists but headless mode changed, close and relaunch
    if (browser && currentHeadlessState !== null && currentHeadlessState !== headless) {
        console.log(`🔄 [Browser] Switching from ${currentHeadlessState ? 'headless' : 'headed'} → ${headless ? 'headless' : 'headed'}`);
        await browser.close().catch(() => {});
        browser = null;
    }
    if (!browser) {
        browser = await chromium.launch({
            headless,
        });
        currentHeadlessState = headless;
    }
    return browser;
}

/**
 * Create a new page. If domain is provided, applies saved session cookies + localStorage.
 */
export async function createPage(domain?: string, headless: boolean = true, jobId?: string): Promise<{ context: BrowserContext; page: Page }> {
    const b = await getBrowser(headless);
    const context = await b.newContext({
        viewport: { width: 1440, height: 900 },
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    });

    if (jobId) {
        browserRegistry.registerContext(jobId, context);
    }

    // Apply saved session (cookies + localStorage via addInitScript)
    if (domain) {
        await injectSession(context, domain);
    }

    const page = await context.newPage();
    return { context, page };
}

export async function closeBrowser(): Promise<void> {
    if (browser) {
        await browser.close();
        browser = null;
        currentHeadlessState = null;
    }
}
