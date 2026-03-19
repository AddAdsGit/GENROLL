import { Browser, BrowserContext } from 'playwright';
import { logger } from './logger.js';

/**
 * Registry to track active Playwright browser instances.
 * In Cloud Run, we MUST ensure browsers are closed to prevent memory leaks and zombie processes.
 */
class BrowserRegistry {
    private browsers = new Map<string, Browser>();
    private contexts = new Map<string, BrowserContext>();

    registerBrowser(jobId: string, browser: Browser) {
        this.browsers.set(jobId, browser);
        logger.info('BrowserRegistry', `Registered browser for job: ${jobId}`);
    }

    registerContext(jobId: string, context: BrowserContext) {
        this.contexts.set(jobId, context);
    }

    async closeJob(jobId: string) {
        try {
            const context = this.contexts.get(jobId);
            if (context) {
                await context.close().catch(() => {});
                this.contexts.delete(jobId);
            }

            const browser = this.browsers.get(jobId);
            if (browser) {
                await browser.close().catch(() => {});
                this.browsers.delete(jobId);
                logger.info('BrowserRegistry', `Closed browser for job: ${jobId}`);
            }
        } catch (err: any) {
            logger.error('BrowserRegistry', `Error closing job ${jobId}`, { error: err.message });
        }
    }

    async closeAll() {
        logger.info('BrowserRegistry', 'Closing all active browsers...');
        const jobIds = Array.from(this.browsers.keys());
        for (const jobId of jobIds) {
            await this.closeJob(jobId);
        }
    }
}

export const browserRegistry = new BrowserRegistry();
