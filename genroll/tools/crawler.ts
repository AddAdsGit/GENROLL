import { createPage } from '../utils/browser.js';
import { PageInfo } from '../models/schemas.js';

export async function crawlApp(url: string, domain?: string): Promise<PageInfo[]> {
    const { context, page } = await createPage(domain);

    try {
        // Try networkidle first (original behavior), fallback if it fails
        try {
            await page.goto(url, { waitUntil: 'networkidle', timeout: 20000 });
        } catch (e: any) {
            console.log(`[Crawler] networkidle failed or timed out, falling back to domcontentloaded: ${e.message}`);
            await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
            await new Promise(r => setTimeout(r, 3000));
        }
        
        // Final stabilization wait for any late-rendered links
        await new Promise(r => setTimeout(r, 1000));

        const domainName = new URL(url).hostname;
        const baseDomain = domainName.split('.').slice(-2).join('.'); // e.g. "slidin.in"

        // Extract all links on the page
        const links = await page.evaluate(() => {
            const anchors = Array.from(document.querySelectorAll('a[href]'));
            return anchors.map(a => ({
                href: (a as HTMLAnchorElement).href,
                text: (a as HTMLAnchorElement).textContent?.trim() || '',
            }));
        });

        // Filter to same-domain links only (allow subdomains)
        const sameDomainLinks = links.filter(link => {
            try {
                const linkUrl = new URL(link.href);
                return linkUrl.hostname.endsWith(baseDomain);
            } catch {
                return false;
            }
        });

        // Deduplicate by normalized URL (ignore hash, trailing slash)
        const pageTitle = await page.title();
        const uniqueUrls = new Map<string, string>();

        function normalizeUrl(rawUrl: string): string {
            try {
                const parsed = new URL(rawUrl);
                // Keep the hash for SPA-style routing!
                // parsed.hash = ''; 
                
                // Remove trailing slash (except for root "/")
                let pathname = parsed.pathname;
                if (pathname.length > 1 && pathname.endsWith('/')) {
                    pathname = pathname.slice(0, -1);
                }
                parsed.pathname = pathname;
                return parsed.toString();
            } catch {
                return rawUrl;
            }
        }

        // Add the original URL first
        uniqueUrls.set(normalizeUrl(url), pageTitle);

        for (const link of sameDomainLinks) {
            const normalized = normalizeUrl(link.href);
            if (!uniqueUrls.has(normalized)) {
                // Use link text, but skip generic texts
                const skipTexts = ['skip to main content', 'skip to content', ''];
                const text = skipTexts.includes(link.text.toLowerCase()) ? '' : link.text;
                uniqueUrls.set(normalized, text);
            }
        }

        // Build PageInfo array
        const pages: PageInfo[] = [];
        for (const [pageUrl, title] of uniqueUrls) {
            const parsedUrl = new URL(pageUrl);
            pages.push({
                url: pageUrl,
                title: title || parsedUrl.pathname,
                path: parsedUrl.pathname,
                screenshotPath: '', // Will be filled by screenshotter
            });
        }

        console.log(`[Crawler] Found ${pages.length} pages on ${domain}`);
        return pages;

    } finally {
        await context.close();
    }
}
