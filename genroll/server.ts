import express from 'express';
import cors from 'cors';
import * as path from 'path';
import * as fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { exec, execSync } from 'child_process';
import { promisify } from 'util';
const execAsync = promisify(exec);
import { crawlApp } from './tools/crawler.js';
import { screenshotAllPages } from './tools/screenshotter.js';
import { analyzeAllPages, analyzePage, generateProjectOverview } from './tools/analyzer.js';
import { recordInteractions, RecordingAction } from './tools/recorder.js';
import { buildScenes, resolveSceneAnswer } from './tools/scene_builder.js';
import { generateScript } from './tools/scriptwriter.js';
import { narrateScript } from './tools/narrator.js';
import { compileVideo } from './tools/compiler.js';
import { closeBrowser, getBrowser, createPage } from './utils/browser.js';
import { browserRegistry } from './utils/browser_registry.js';
import { saveSession, hasSession, clearSession, getDashboardUrl } from './utils/session.js';
import { analyzeImage } from './utils/gemini.js';
import { extractInteractiveElements } from './utils/dom_scanner.js';
import { logger } from './utils/logger.js';
import 'dotenv/config';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// Serve output files (screenshots, videos, etc.)
app.use('/output', express.static(path.join(process.cwd(), 'output')));

// ── Global Backend Settings ──
let backendSettings = {
    headless: true,
    discoverMaxPages: 10,
    exploreMaxSteps: 5
};

app.post('/api/settings', (req, res) => {
    const { headless, discoverMaxPages, exploreMaxSteps } = req.body;
    if (headless !== undefined) backendSettings.headless = headless;
    if (discoverMaxPages !== undefined) backendSettings.discoverMaxPages = discoverMaxPages;
    if (exploreMaxSteps !== undefined) backendSettings.exploreMaxSteps = exploreMaxSteps;
    
    if (discoverMaxPages !== undefined) backendSettings.discoverMaxPages = discoverMaxPages;
    if (exploreMaxSteps !== undefined) backendSettings.exploreMaxSteps = exploreMaxSteps;
    
    logger.info('API', `Updated backend settings`, backendSettings);
    res.json({ success: true, settings: backendSettings });
});

// ── Global State Tracking (Isolated by Job ID for Concurrency) ──
export const jobKills = new Map<string, boolean>();

// ── Emergency Stop (Job-Scoped) ──
app.post('/api/stop', (req, res) => {
    const { jobId } = req.body;
    if (jobId) {
        jobKills.set(jobId, true);
        browserRegistry.closeJob(jobId);
    }
    res.json({ success: true, jobId });
});

// ── Emergency Stop (Global) ──
export let globalKilled = false;

app.post('/api/kill', async (_req, res) => {
    logger.warn('API', 'Emergency Stop Requested!');
    globalKilled = true;
    try {
        await closeBrowser();
        if (activeLoginContext) {
            await activeLoginContext.browser()?.close().catch(() => { });
            activeLoginContext = null;
        }
        res.json({ success: true, message: 'All browser processes killed.' });
    } catch (error: any) {
        res.status(500).json({ error: error.message });
    }
});

// ── Health Check ──
app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString(), version: '1.0.0' });
});

// ── Login: Manual headed-browser approach ──
// Keeps a reference to the login browser so user can interact
import { chromium, BrowserContext as LoginContext } from 'playwright';
let activeLoginContext: LoginContext | null = null;
let activeLoginDomain: string = '';

// Step 1: Open a visible browser for the user to log in manually
app.post('/api/login-start', async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: 'url is required' });

    try {
        const domain = new URL(url).hostname;
        activeLoginDomain = domain;

        logger.info('API', `Opening browser for manual login`, { domain, url });

        // Close any previous login browser
        if (activeLoginContext) {
            await activeLoginContext.close().catch(() => { });
            activeLoginContext = null;
        }

        // Launch a HEADED (visible) browser
        const loginBrowser = await chromium.launch({ headless: false });
        activeLoginContext = await loginBrowser.newContext({
            viewport: { width: 1440, height: 900 },
            userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        });
        const page = await activeLoginContext.newPage();
        await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });

        logger.info('Login', `Browser opened at ${url}. Waiting for user...`);

        res.json({
            success: true,
            domain,
            message: `Browser opened at ${url}. Log in manually, then click "I'm Logged In" in GENROLL.`,
        });
    } catch (error: any) {
        logger.error('Login', 'Login-start error', { error: error.message });
        res.status(500).json({ error: error.message });
    }
});

// Step 2: User confirms they're logged in — capture cookies
app.post('/api/login-complete', async (_req, res) => {
    if (!activeLoginContext) {
        return res.status(400).json({ error: 'No active login session. Start login first.' });
    }

    try {
        const domain = activeLoginDomain;
        const cookies = await activeLoginContext.cookies();

        // Capture localStorage from the active page
        const pages = activeLoginContext.pages();
        const activePage = pages.length > 0 ? pages[0] : null;
        let storageData = {};

        if (activePage) {
            storageData = await activePage.evaluate(() => {
                const items: { [key: string]: string } = {};
                for (let i = 0; i < localStorage.length; i++) {
                    const key = localStorage.key(i);
                    if (key) items[key] = localStorage.getItem(key) || '';
                }
                return items;
            });
        }

        // Save session (cookies + storage + dashboard URL)
        const dashboardUrl = activePage ? activePage.url() : undefined;
        saveSession(domain, cookies, storageData, dashboardUrl);

        // EXTRA: If the final domain is different (e.g. x.com -> app.x.com), save for the final domain too
        if (dashboardUrl) {
            try {
                const finalDomain = new URL(dashboardUrl).hostname;
                if (finalDomain !== domain) {
                    saveSession(finalDomain, cookies, storageData, dashboardUrl);
                    logger.info('Login', `Cross-domain session detected. Saved for ${finalDomain} as well.`);
                }
            } catch (e) {}
        }

        // Get current URL for confirmation
        const currentUrl = dashboardUrl || 'unknown';
        const pageTitle = activePage ? await activePage.title() : 'unknown';

        // Close the login browser
        await activeLoginContext.browser()?.close().catch(() => { });
        activeLoginContext = null;

        logger.info('Login', `Session saved for ${domain}`, { cookieCount: cookies.length, storageCount: Object.keys(storageData).length });
        res.json({
            success: true,
            domain,
            redirectedTo: currentUrl,
            pageTitle,
            cookieCount: cookies.length,
            storageCount: Object.keys(storageData).length,
            message: `Session saved. Discovery will now see dashboard pages for ${domain} and its app.`,
        });
    } catch (error: any) {
        logger.error('Login', 'Login-complete error', { error: error.message });
        res.status(500).json({ error: error.message });
    }
});

// ── Session Check ──
app.post('/api/check-session', async (req, res) => {
    const { url } = req.body;
    if (!url) return res.json({ hasSession: false });
    try {
        const domain = new URL(url).hostname;
        const exists = hasSession(domain);
        res.json({ hasSession: exists, domain });
    } catch (e) {
        res.json({ hasSession: false });
    }
});

// ── Sitemap: Fast Link Discovery ──
app.post('/api/sitemap', async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: 'URL is required' });

    try {
        logger.info('API', `Sitemap request for ${url}`);
        const domain = new URL(url).hostname;
        const { skipLoginCheck = false } = req.body;
        
        // ── Step 0: Login Check Before Sitemap ──
        if (!skipLoginCheck) {
            const hasSavedSession = hasSession(domain);
            const { context: checkCtx, page: checkPage } = await createPage(hasSavedSession ? domain : undefined, backendSettings.headless);
            let loginCheck: any;
            try {
                await checkPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
                // Stabilization wait for JS redirects/renders
                await new Promise(r => setTimeout(r, 1500));
                loginCheck = await isLoginPage(checkPage, url);
            } finally {
                await checkCtx.close();
            }

            if (loginCheck.isLogin) {
                if (hasSavedSession) clearSession(domain);
                return res.status(401).json({ error: 'auth_required', reason: loginCheck.reason, loginUrl: loginCheck.loginUrl });
            }
        }

        // Fast Link Extraction
        const pages = await crawlApp(url, domain);
        
        logger.info('Crawler', `Found ${pages.length} pages for ${domain}`);
        res.json({ domain, pages });
    } catch (error: any) {
        logger.error('API', 'Sitemap Error', { error: error.message });
        res.status(500).json({ error: error.message });
    }
});

// ── Discover: Crawl + Screenshot + Analyze (with smart login detection) ──
// ── Discover: Streaming (SSE) ──
app.post('/api/discover-stream', async (req, res) => {
    const { url, maxPages = 10, skipLoginCheck = false, headless = true, specificUrls, jobId } = req.body;
    if (!url && !specificUrls) return res.status(400).json({ error: 'URL or specificUrls required' });

    globalKilled = false; 

    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
    });

    const sendEvent = (step: string, data: any) => {
        res.write(`data: ${JSON.stringify({ step, ...data })}\n\n`);
    };

    try {
        const domain = new URL(url || (specificUrls && specificUrls[0])).hostname;
        logger.info('API', `Discover (Stream) start`, { url, specificUrlsCount: specificUrls?.length });
        const outputDir = path.join(process.cwd(), 'output', domain);
        fs.mkdirSync(outputDir, { recursive: true });

        sendEvent('init', { domain });

        const hasSavedSession = hasSession(domain);

        // ── Step 0: Login Check ──
        if (!skipLoginCheck) {
            sendEvent('status', { detail: 'Checking for login wall...', progress: 5 });
            const { context: checkCtx, page: checkPage } = await createPage(hasSavedSession ? domain : undefined, backendSettings.headless);
            try {
                await checkPage.goto(url || specificUrls[0], { waitUntil: 'domcontentloaded', timeout: 60000 });
                // Stabilization wait
                await new Promise(r => setTimeout(r, 1500));
                const loginCheck = await isLoginPage(checkPage, url || specificUrls[0]);

                if (loginCheck.isLogin) {
                    if (hasSavedSession) clearSession(domain);
                    sendEvent('auth_required', { reason: loginCheck.reason, loginUrl: loginCheck.loginUrl });
                    res.end();
                    return;
                }
            } finally {
                await checkCtx.close();
            }
        }

        // ── Step 1: Crawl (Skip if specificUrls provided) ──
        let foundPages: any[] = [];
        if (specificUrls && specificUrls.length > 0) {
            foundPages = specificUrls.map((u: string) => ({ url: u, path: new URL(u).pathname }));
        } else {
            sendEvent('status', { detail: 'Crawling site structure...', progress: 15 });
            const dashboardUrl = getDashboardUrl(domain);
            let pagesToCrawl = [url];
            if (dashboardUrl && dashboardUrl !== url) pagesToCrawl.push(dashboardUrl);

            const seen = new Set<string>();
            for (const startUrl of pagesToCrawl) {
                const resultPages = await crawlApp(startUrl, domain);
                for (const p of resultPages) {
                    if (!seen.has(p.url)) {
                        seen.add(p.url);
                        foundPages.push(p);
                    }
                }
            }
        }

        sendEvent('status', { detail: `Found ${foundPages.length} pages. Starting analysis...`, progress: 30, total: foundPages.length });

        const pagesToProcess = foundPages.slice(0, maxPages);
        const screenshotted: any[] = [];
        const analyses: any[] = [];
        const landedSeen = new Set<string>(); // Deduplicate by the URL we actually LANDED on

        // ── Step 2 & 3: Screenshot & Analyze (Iteratively) ──
        for (let i = 0; i < pagesToProcess.length; i++) {
            if (jobId && jobKills.get(jobId)) {
                logger.warn('Discover', `Job ${jobId} was killed mid-way.`);
                break;
            }
            const pageInfo = pagesToProcess[i];
            const currentProgress = 30 + Math.floor((i / pagesToProcess.length) * 60);
            sendEvent('status', { detail: `Processing ${i + 1}/${pagesToProcess.length}: ${pageInfo.path}`, progress: currentProgress });

            const { context: ssCtx, page: ssPage } = await createPage(domain, backendSettings.headless, jobId);
            try {
                const navigationResult = await ssPage.goto(pageInfo.url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(e => {
                    console.warn(`[Discover] ⚠️ Navigation failed for ${pageInfo.url}:`, e.message);
                    return null;
                });
                
                if (!navigationResult) continue;

                // Wait for dynamic content/components to render
                await new Promise(r => setTimeout(r, 2500));

                const landedUrl = ssPage.url();
                const normalizedLanded = landedUrl.split('#')[0].replace(/\/$/, ''); // Basic normalization
                
                if (landedSeen.has(normalizedLanded)) {
                    console.log(`[Discover] ⏭️ Skipping ${pageInfo.path} - already processed landed URL: ${normalizedLanded}`);
                    continue;
                }
                landedSeen.add(normalizedLanded);

                // Periodic check for login walls that might appear after navigation
                // Final wait for any late-appearing login walls
                await new Promise(r => setTimeout(r, 1000));
                const loginCheck = await isLoginPage(ssPage, pageInfo.url);
                if (loginCheck.isLogin) {
                    console.log(`[Discover] ⚠️ Skipping ${pageInfo.path} - requires authentication: ${loginCheck.reason}`);
                    // Don't terminate, just skip and continue to other pages
                    continue; 
                }

                const safeName = pageInfo.path.replace(/\//g, '_').replace(/^_/, '') || 'home';
                const filepath = path.join(outputDir, `${safeName}.png`);
                await ssPage.screenshot({ path: filepath, fullPage: true });
                pageInfo.screenshotPath = filepath;

                let analysis;
                try {
                    // Analyze immediately
                    analysis = await analyzePage(pageInfo);
                } catch (err: any) {
                    console.error(`[Discover] ⚠️ Analysis failed for ${pageInfo.url}:`, err.message);
                    // Provide a fallback analysis so the screenshot can still be shown
                    analysis = {
                        page: pageInfo,
                        purpose: 'AI analysis failed, but page was captured.',
                        tag: 'simple' as const,
                        interactiveElements: [],
                        suggestedActions: [],
                    };
                }
                
                // Construct result
                const result = {
                    id: filepath, // Unique ID for selection
                    url: analysis.page.url,
                    title: analysis.page.title || analysis.page.path,
                    path: analysis.page.path,
                    screenshot: `/output/${domain}/${path.basename(analysis.page.screenshotPath)}`,
                    purpose: analysis.purpose,
                    tag: analysis.tag,
                    elements: analysis.interactiveElements?.length || 0,
                    actions: analysis.suggestedActions?.length || 0,
                    interactiveElements: analysis.interactiveElements || [],
                    suggestedActions: analysis.suggestedActions || [],
                };

                analyses.push(analysis);
                screenshotted.push(pageInfo);
                
                // Emit the page analysis
                sendEvent('analyzed', { page: result });

            } catch (err) {
                console.warn(`[Discover] ⚠️ Processing failed for ${pageInfo.url}:`, err);
            } finally {
                await ssCtx.close();
            }
        }

        await closeBrowser();

        // Step 4: Generate Global Project Context
        sendEvent('status', { detail: '🧠 Synthesizing project architecture...', progress: 95 });
        const projectContext = await generateProjectOverview(analyses).catch(() => "A modern SaaS platform.");
        
        // Save manifest (CLEVER MERGE: don't overwrite Level 2 results!)
        const manifestPath = path.join(outputDir, 'manifest.json');
        let finalManifest: any = {
            url, domain,
            totalPagesFound: foundPages.length,
            pagesProcessed: analyses.length,
            projectContext,
            pages: screenshotted,
            analyses,
            createdAt: new Date().toISOString(),
        };

        if (fs.existsSync(manifestPath)) {
            try {
                const existing = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
                // Merge Level 2 (Explore) results into the new manifest so they aren't lost
                const explorePages = (existing.pages || []).filter((p: any) => p.isExploreResult);
                const exploreAnalyses = (existing.analyses || []).filter((a: any) => a.intent || a.explorationContext);
                
                finalManifest.pages = [...finalManifest.pages, ...explorePages];
                finalManifest.analyses = [...finalManifest.analyses, ...exploreAnalyses];
                finalManifest.pagesProcessed = finalManifest.analyses.length;
            } catch (e) {}
        }
        
        fs.writeFileSync(manifestPath, JSON.stringify(finalManifest, null, 2));

        sendEvent('done', { domain, analyzedPages: analyses.length, projectContext });

    } catch (error: any) {
        logger.error('API', 'Discover Stream Error', { error: error.message, stack: error.stack });
        sendEvent('error', { message: error.message });
    } finally {
        res.end();
    }
});

// Helper: Check if a page is a login/auth page
async function isLoginPage(page: any, originalUrl: string): Promise<{ isLogin: boolean; reason: string; loginUrl: string }> {
    const finalUrl = page.url();
    const originalUrlObj = new URL(originalUrl);
    const finalUrlObj = new URL(finalUrl);

    // Full URL strings for matching (including hash)
    const originalFull = (originalUrlObj.pathname + (originalUrlObj.hash || '')).toLowerCase();
    const finalFull = (finalUrlObj.pathname + (finalUrlObj.hash || '')).toLowerCase();

    // Redirection detection: check if either pathname or hash changed to something with auth keywords
    const redirectedToLogin = (finalFull.includes('login') || finalFull.includes('signin') || finalFull.includes('auth')) &&
        !(originalFull.includes('login') || originalFull.includes('signin') || originalFull.includes('auth'));

    const isExplicitLogin = originalFull.includes('login') || originalFull.includes('signin') || originalFull.includes('auth');

    const hasPasswordField = await page.evaluate(() =>
        document.querySelector('input[type="password"]') !== null
    );

    const title = (await page.title()).toLowerCase();
    const loginKeywords = ['login', 'log in', 'sign in', 'signin', 'auth', 'welcome back', 'sign up', 'signup', 'authenticate'];
    const authMarkers = ['logout', 'log out', 'sign out', 'signout', 'dashboard', 'overview', 'projects', 'my account', 'settings'];

    // If title has auth markers, we are logged in
    const hasAuthMarkersInTitle = authMarkers.some(h => title.includes(h));

    const titleHint = !hasAuthMarkersInTitle && loginKeywords.some(h => title.includes(h));

    // NEW: Body Keyword Scanning (Check button/link text)
    const bodyHint = await page.evaluate(({ keywords, authMarkers }: { keywords: string[], authMarkers: string[] }) => {
        const text = document.body.innerText.toLowerCase();
        
        // If we see "Logout" or "Sign out" as separate words, or "Dashboard", we are logged in
        if (authMarkers.some(k => text.includes(k))) {
            return { found: false, blockedBy: 'Auth markers found in body' };
        }

        // Check for common login elements specifically
        const triggers = ['a', 'button', 'input[type="submit"]', 'h1', 'h2'];
        const elements = document.querySelectorAll(triggers.join(','));
        for (const el of Array.from(elements)) {
            const elText = el.textContent?.trim().toLowerCase() || '';
            const matchingKeyword = keywords.find(k => elText === k || (elText.length < 20 && elText.includes(k)));
            if (matchingKeyword && (el as any).offsetParent !== null) { // Element is visible
                return { found: true, keyword: matchingKeyword, element: elText };
            }
        }
        return { found: false };
    }, { keywords: loginKeywords, authMarkers });

    const hasLogoutInBody = bodyHint.blockedBy === 'Auth markers found in body';

    // priority: redirectedToLogin, is ExplicitLogin, hasPasswordField are VERY strong.
    const isLandingPage = finalFull === '/' || finalFull === '' || finalFull === '/#';
    const hasLoginSignal = redirectedToLogin || isExplicitLogin || hasPasswordField;
    
    // bodyHint is only a signal if it's not a common landing page with a login link
    const validBodyHint = bodyHint.found && (!isLandingPage || hasPasswordField || finalFull.includes('login'));
    const validTitleHint = titleHint && (!isLandingPage || hasPasswordField || finalFull.includes('signin'));

    if (!hasLogoutInBody && (hasLoginSignal || validTitleHint || validBodyHint)) {
        const reason = hasPasswordField ? 'Password field detected'
            : redirectedToLogin ? 'Page redirected to login/auth'
            : isExplicitLogin ? 'Explicit login URL entered'
            : validTitleHint ? 'Page title suggests login'
            : `Login keyword '${bodyHint.keyword}' found in page button/link`;
        return { isLogin: true, reason, loginUrl: finalUrl };
    }
    return { isLogin: false, reason: '', loginUrl: '' };
}



// ── Explore: Prompt-Driven Level 2 (SSE) ──
app.post('/api/explore', async (req, res) => {
    const { url: targetUrl, prompt, domain, headless = true, persona, jobId } = req.body;
    
    logger.info('Explore', 'Initiation Request', { targetUrl, domain, prompt, persona: persona?.name });

    if (!targetUrl || !prompt || !domain) {
        logger.error('Explore', 'Initiation Failed: Missing Params');
        return res.status(400).json({ error: 'url, prompt, and domain are required' });
    }

    globalKilled = false; 

    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
    });

    const sendEvent = (step: string, data: any) => {
        res.write(`data: ${JSON.stringify({ step, ...data })}\n\n`);
    };

    const heartbeat = setInterval(() => {
        sendEvent('heartbeat', { time: new Date().toISOString() });
    }, 10000);

    try {
        logger.info('Explore', 'Starting exploration agent...');
        const outputDir = path.join(process.cwd(), 'output', domain);
        fs.mkdirSync(outputDir, { recursive: true });

        const { context } = await createPage(domain, backendSettings.headless, jobId);
        let page = context.pages().length > 0 ? context.pages()[0] : await context.newPage();
        
        try {
            logger.info('Explore', `Navigating to ${targetUrl}...`);
            await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 30000 });
            
            const initialLoginCheck = await isLoginPage(page, targetUrl);
            if (initialLoginCheck.isLogin) {
                logger.warn('Explore', `Hit login wall at ${page.url()}`);
                sendEvent('auth_required', { reason: initialLoginCheck.reason, loginUrl: initialLoginCheck.loginUrl });
                return;
            }
            
            let currentStep = 0;
            const maxSteps = req.body.maxSteps || backendSettings.exploreMaxSteps;
            logger.info('Explore', `Starting loop for ${maxSteps} steps`, { goal: prompt });
            sendEvent('log', { message: `Targeting: ${targetUrl}` });
            sendEvent('log', { message: `Goal: ${prompt}` });
            if (persona) sendEvent('log', { message: `Persona: ${persona.name} - ${persona.description}` });
            
            const capturedPages: any[] = [];
            const capturedAnalyses: any[] = [];
            let currentSetupActions: RecordingAction[] = [];
            let actionHistory: string[] = [];

            while (currentStep < maxSteps) {
                if (jobId && jobKills.get(jobId)) {
                    logger.warn('Explore', 'Stopping loop early due to kill request');
                    sendEvent('log', { message: "Stop requested by user. Terminating." });
                    break;
                }

                sendEvent('status', { detail: `Step ${currentStep + 1}: Starting analysis...`, progress: (currentStep / maxSteps) * 100 });

                const scannedElements = await extractInteractiveElements(page);

                const ssPath = path.join(outputDir, `analysis_${Date.now()}.png`);
                await page.screenshot({ path: ssPath, fullPage: true });

                const currentInfo = { url: page.url(), path: new URL(page.url()).pathname, screenshotPath: ssPath };
                let currentAnalysis;
                try {
                    currentAnalysis = await analyzePage(currentInfo as any);
                } catch (err: any) {
                    logger.warn('Explore', `Analysis failed for step ${currentStep + 1}: ${err.message}`);
                    currentAnalysis = {
                        page: currentInfo,
                        purpose: 'Page captured (analysis unavailable)',
                        tag: 'simple',
                        interactiveElements: [],
                        suggestedActions: [],
                    };
                }

                const EXPLORE_PROMPT = `You are a web explorer agent.
${persona ? `YOUR PERSONA: ${persona.name}
DESCRIPTION: ${persona.description}
ACTING STYLE: ${persona.style}` : ''}

Goal: ${prompt}
Current Page: ${page.url()}
Summary: ${currentAnalysis.purpose}

Goal: ${prompt}
Current Page: ${page.url()}
Summary: ${currentAnalysis.purpose}

Available Interactive Elements to interact with:
${scannedElements.map((el) => `${el.id}: [${el.type}] "${el.label}"`).join('\n')}

What is the SINGLE best next action to reach the goal while staying in character? 
If you see the desired popup or content, respond with "done".
Respond in valid JSON only:
{
  "action": "click" | "type" | "scroll" | "wait" | "done",
  "elementId": number (required for click/type, ignore for scroll/wait),
  "text": "text to type (if action is type) or 'up'/'down' (if action is scroll)",
  "reason": "why this action (explain how it fits your persona)"
}

Previous actions in this session:
${actionHistory.length > 0 ? actionHistory.join(' -> ') : 'None'}

Goal Clarity: If the goal is visible or complete, return "done" now. DO NOT LOOP.`;

                logger.info('Explore', 'Sending clean screenshot to Gemini...');
                sendEvent('status', { detail: `Step ${currentStep + 1}: Gemini is thinking...`, progress: ((currentStep + 0.5) / maxSteps) * 100 });
                
                let responseText = '';
                try {
                    responseText = await analyzeImage(ssPath, EXPLORE_PROMPT);
                } catch (err: any) {
                    // Retry once after 3s
                    logger.warn('Explore', `Gemini API Error (retrying in 3s): ${err.message}`);
                    sendEvent('log', { message: `⚠️ Gemini error, retrying... ${err.message}` });
                    await page.waitForTimeout(3000);
                    try {
                        responseText = await analyzeImage(ssPath, EXPLORE_PROMPT);
                    } catch (retryErr: any) {
                        logger.error('Explore', 'Gemini API Retry Failed', { error: retryErr.message });
                        sendEvent('log', { message: `❌ Gemini API failed after retry: ${retryErr.message}` });
                        currentStep++;
                        continue; // Skip this step instead of breaking the entire loop
                    }
                }
                
                logger.info('Explore', `Gemini Response size: ${responseText.length}`);
                sendEvent('log', { message: `Gemini Reasoning: ${responseText.slice(0, 500)}...` });
                
                let decision;
                try {
                    const cleanJson = responseText.replace(/```json\n?/, '').replace(/\n?```/, '').trim();
                    decision = JSON.parse(cleanJson);
                } catch (e) {
                    logger.error('Explore', 'Failed to parse decision', { response: responseText, error: e });
                    sendEvent('log', { message: `❌ Failed to parse Gemini response. Skipping step.` });
                    currentStep++;
                    continue; // Skip this step instead of breaking
                }

                if (decision.action === 'done') {
                    logger.info('Explore', 'Goal accomplished', { reason: decision.reason });
                    sendEvent('status', { detail: 'Goal accomplished!', progress: 100 });
                    sendEvent('log', { message: `✅ Goal Accomplished: ${decision.reason}` });
                    break;
                }

                if (decision.action === 'scroll') {
                    const direction = decision.text === 'up' ? 'up' : 'down';
                    logger.info('Explore', `Scrolling ${direction}`);
                    await page.evaluate((dir) => {
                        window.scrollBy(0, dir === 'up' ? -window.innerHeight * 0.7 : window.innerHeight * 0.7);
                    }, direction);
                    actionHistory.push(`Scroll ${direction}`);
                    sendEvent('status', { detail: `Scrolling ${direction}: ${decision.reason}`, progress: ((currentStep + 0.8) / maxSteps) * 100 });
                    await page.waitForTimeout(2000);
                } else if (decision.action === 'wait') {
                    logger.info('Explore', 'Waiting...');
                    await page.waitForTimeout(5000);
                    actionHistory.push('Wait');
                    sendEvent('status', { detail: `Waiting: ${decision.reason}`, progress: ((currentStep + 0.8) / maxSteps) * 100 });
                } else {
                    const el = scannedElements.find(e => e.id === decision.elementId);
                    if (!el) {
                        logger.warn('Explore', `Could not find element #${decision.elementId}`);
                        sendEvent('status', { detail: `Could not find element #${decision.elementId}, skipping.`, progress: ((currentStep + 1) / maxSteps) * 100 });
                        currentStep++;
                        continue;
                    }

                    actionHistory.push(`${decision.action} on ${el.label} (#${decision.elementId})`);
                    if (actionHistory.length > 5) actionHistory.shift();
                    
                    sendEvent('status', { detail: `Step ${currentStep + 1}: ${decision.reason}`, progress: ((currentStep + 0.8) / maxSteps) * 100 });
                    logger.info('Explore', 'Executing decision', { action: decision.action, elementId: decision.elementId });

                    if (decision.action === 'click') {
                        currentSetupActions.push({ type: 'click', selector: el.selector, description: `Click ${el.label}` });
                        const pagePromise = context.waitForEvent('page').catch(() => null);
                        try {
                            await page.click(el.selector as string, { timeout: 3000 });
                        } catch (e) {
                            await page.evaluate((sel: string) => {
                                const elem = document.querySelector(sel) as HTMLElement;
                                if (elem) elem.click();
                            }, el.selector as string).catch(() => {});
                        }
                        const newPage = await Promise.race([pagePromise, page.waitForTimeout(3000).then(() => null)]);
                        if (newPage) page = newPage;
                    } else if (decision.action === 'type') {
                        currentSetupActions.push({ type: 'type', selector: el.selector, value: decision.text, description: `Type into ${el.label}` });
                        try {
                            await page.fill(el.selector as string, decision.text);
                            await page.keyboard.press('Enter');
                        } catch (e) {}
                    }
                }

                await page.waitForTimeout(4000); 
                await page.waitForLoadState('networkidle').catch(() => {});

                const resultSS = path.join(outputDir, `result_${Date.now()}.png`);
                await page.screenshot({ path: resultSS, fullPage: true });

                const resultScanned = await extractInteractiveElements(page);
                let resultAnalysis;
                try {
                    resultAnalysis = await analyzePage({ 
                        url: page.url(), 
                        path: new URL(page.url()).pathname, 
                        screenshotPath: resultSS 
                    } as any);
                } catch (err: any) {
                    logger.warn('Explore', `Result analysis failed: ${err.message}`);
                    resultAnalysis = {
                        page: { url: page.url(), path: new URL(page.url()).pathname, screenshotPath: resultSS },
                        purpose: 'Page captured (analysis unavailable)',
                        tag: 'simple',
                        interactiveElements: [],
                        suggestedActions: [],
                        setupActions: [],
                        intent: '',
                        explorationContext: '',
                    } as any;
                }
                
                resultAnalysis.interactiveElements = resultScanned.map(el => ({
                    type: el.type,
                    label: el.label,
                    description: '', 
                    selector: el.selector
                }));

                resultAnalysis.setupActions = [...currentSetupActions];
                
                // Store exploration metadata
                resultAnalysis.intent = prompt;
                resultAnalysis.explorationContext = decision.reason;
                
                capturedAnalyses.push(resultAnalysis);

                // Generate a more descriptive title
                let dynamicTitle = resultAnalysis.page.path;
                if (decision.action === 'click' && decision.elementId) {
                    const el = scannedElements.find(e => e.id === decision.elementId);
                    dynamicTitle = `Exploring ${el?.label || 'Feature'}`;
                } else if (decision.action === 'type') {
                    dynamicTitle = `Entering ${decision.text}`;
                } else if (decision.action === 'scroll') {
                    dynamicTitle = `Scrolling ${decision.text}`;
                }

                const result = {
                    id: resultSS,
                    url: page.url(),
                    title: dynamicTitle,
                    path: resultAnalysis.page.path,
                    screenshot: `/output/${domain}/${path.basename(resultSS)}`,
                    screenshotPath: resultSS,
                    purpose: resultAnalysis.purpose,
                    intent: prompt,
                    explorationContext: decision.reason,
                    tag: resultAnalysis.tag,
                    elements: resultAnalysis.interactiveElements.length,
                    actions: resultAnalysis.suggestedActions.length,
                    interactiveElements: resultAnalysis.interactiveElements,
                    suggestedActions: resultAnalysis.suggestedActions,
                    isExploreResult: true,
                    parentUrl: targetUrl
                };
                capturedPages.push(result);
                sendEvent('analyzed', { page: result });

                const manifestPath = path.join(outputDir, 'manifest.json');
                let manifest = { domain, pages: [], analyses: [] };
                if (fs.existsSync(manifestPath)) {
                    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
                }
                manifest.analyses.push(resultAnalysis as never);
                manifest.pages.push(result as never);
                fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
                
                logger.info('Explore', `Step ${currentStep + 1} complete`, { url: page.url() });
                sendEvent('log', { message: `Step ${currentStep + 1} finished successfully.` });
                currentStep++;
            }

            // Step 4: Final Synthesis - Generate Global Project Context from all captured pages
            sendEvent('status', { detail: '🧠 Updating project architecture...', progress: 95 });
            const projectContext = await generateProjectOverview(capturedAnalyses).catch(() => "A modern SaaS platform.");
            
            // Update manifest with new projectContext
            const manifestPath = path.join(outputDir, 'manifest.json');
            if (fs.existsSync(manifestPath)) {
                try {
                    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
                    manifest.projectContext = projectContext;
                    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
                } catch (e) {
                    logger.error('Explore', 'Failed to update manifest with context', e);
                }
            }

            sendEvent('done', { 
                domain, 
                steps: currentStep, 
                newPages: capturedPages.length,
                projectContext,
                reason: currentStep >= maxSteps ? 'Max steps reached' : 'Goal accomplished'
            });

        } finally {
            await context.close();
        }
    } catch (error: any) {
        logger.error('Explore', 'Fatal error during exploration', { error: error.message });
        sendEvent('error', { message: error.message });
    } finally {
        clearInterval(heartbeat);
        res.end();
    }
});

// ── Scene Builder: Gemini-Driven Dynamic Scene Recording (SSE) ──
app.post('/api/build-scenes', async (req, res) => {
    let { url, domain, scenePrompt, maxScenes = 5, headless = true, specificUrls, jobId } = req.body;
    if (!url || !domain || !scenePrompt) {
        return res.status(400).json({ error: 'url, domain, and scenePrompt are required' });
    }

    // Auto-generate Job ID if frontend didn't send one (e.g. first call)
    if (!jobId) jobId = uuidv4();
    jobKills.set(jobId, false);

    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
        'X-Job-ID': jobId, // Helpful for debugging
    });

    const sendEvent = (step: string, data: any) => {
        res.write(`data: ${JSON.stringify({ step, jobId, ...data })}\n\n`);
    };

    try {
        // Load existing analyses as context (L1/L2)
        const outputDir = path.join(process.cwd(), 'output', domain);
        const manifestPath = path.join(outputDir, 'manifest.json');
        let analyses: any[] = [];
        if (fs.existsSync(manifestPath)) {
            try {
                const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
                analyses = manifest.analyses || [];
            } catch (e) {}
        }

        logger.info('SceneBuilder', 'Starting scene build', { url, domain, maxScenes, analysesCount: analyses.length });
        sendEvent('init', { domain, maxScenes });

        const scenes = await buildScenes({
            scenePrompt,
            domain,
            startUrl: url,
            maxScenes,
            headless: backendSettings.headless,
            analyses,
            specificUrls,
            jobId,
            onScene: (scene) => {
                sendEvent('scene', { scene });
            },
            onStatus: (msg, progress) => {
                sendEvent('status', { detail: msg, progress });
            },
            onLog: (msg) => {
                sendEvent('log', { message: msg });
            },
            onQuestion: (text, options) => {
                sendEvent('question', { text, options });
            }
        });

        sendEvent('done', { domain, totalScenes: scenes.length, scenes });
    } catch (error: any) {
        logger.error('SceneBuilder', 'Fatal error', { error: error.message });
        sendEvent('error', { message: error.message });
    } finally {
        res.end();
    }
});

// ── Answer AI Question (Unpauses Scene Builder) ──
app.post('/api/scene-answer', (req, res) => {
    const { answer, jobId } = req.body;
    if (!answer || !jobId) return res.status(400).json({ error: 'answer and jobId required' });

    const success = resolveSceneAnswer(jobId, answer);
    if (success) {
        res.json({ success: true });
    } else {
        res.status(404).json({ error: 'No active question waiting for an answer.' });
    }
});

// ── Produce Video from Scene Videos: Stitch + TTS (SSE) ──
app.post('/api/produce-scenes', async (req, res) => {
    const { domain, scenes, jobId } = req.body;
    if (!domain || !scenes || scenes.length === 0) {
        logger.error('Produce', 'Invalid Generate payload received', { domain: !!domain, scenesLen: scenes?.length, jobId: !!jobId });
        return res.status(400).json({ error: `Payload Invalid! domain: ${!!domain}, scenes_length: ${scenes ? scenes.length : 'undefined'}. Please check frontend state.` });
    }

    if (jobId) jobKills.set(jobId, false);

    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
    });

    const sendEvent = (step: string, data: any) => {
        res.write(`data: ${JSON.stringify({ step, jobId, ...data })}\n\n`);
    };

    // Import promisify and exec for async child process execution
    const { promisify } = await import('util');
    const { exec } = await import('child_process');
    const execAsync = promisify(exec);

    try {
        const outputDir = jobId ? path.join(process.cwd(), 'output', `${domain}_${jobId}`) : path.join(process.cwd(), 'output', domain);
        fs.mkdirSync(outputDir, { recursive: true });
        const audioDir = path.join(outputDir, 'audio');
        const paddedDir = path.join(outputDir, 'padded_clips');
        fs.mkdirSync(audioDir, { recursive: true });
        fs.mkdirSync(paddedDir, { recursive: true });

        // Phase 1: Generate TTS for each scene narration
        sendEvent('status', { detail: '🎙️ Generating narration audio...', progress: 10 });

        const audioStreams: { path: string, duration: number }[] = [];
        const { synthesizeSpeech } = await import('./utils/gcp_utils.js');

        for (let i = 0; i < scenes.length; i++) {
            if (jobKills.get(jobId)) {
                logger.warn('Produce', `Job ${jobId} was killed mid-way.`);
                break;
            }
            const scene = scenes[i];
            const audioPath = path.join(audioDir, `scene_${i}.mp3`);
            
            try {
                sendEvent('status', { detail: `🎙️ Narrating scene ${i + 1}/${scenes.length}...`, progress: 10 + (i / scenes.length) * 20 });
                await synthesizeSpeech(scene.narration, audioPath);
                
                // Get exact audio duration
                const { stdout: dur } = await execAsync(`ffprobe -v quiet -show_entries format=duration -of csv=p=0 "${audioPath}"`);
                audioStreams.push({ path: audioPath, duration: parseFloat(dur) || 5 });
            } catch (err: any) {
                logger.warn('Produce', `TTS failed for scene ${i + 1}, using silence: ${err.message}`);
                const fallbackDur = 5;
                await execAsync(`ffmpeg -f lavfi -i anullsrc=r=44100:cl=mono -t ${fallbackDur} -q:a 9 "${audioPath}" -y`);
                audioStreams.push({ path: audioPath, duration: fallbackDur });
            }
        }

        // Phase 2: Prepare & Pad Video Clips
        sendEvent('status', { detail: '🎬 Aligning video clips to audio...', progress: 40 });
        const paddedVideoPaths: string[] = [];

        for (let i = 0; i < scenes.length; i++) {
            if (jobKills.get(jobId)) {
                logger.warn('Produce', `Job ${jobId} was killed mid-way.`);
                break;
            }
            const scene = scenes[i];
            const audioData = audioStreams[i];
            
            logger.info('Produce', `[Scene ${i+1}/${scenes.length}] Resolving source video...`);
            sendEvent('status', { detail: `🎬 [Scene ${i+1}/${scenes.length}] Prepping video clip...`, progress: 40 + (i/scenes.length)*30 });
            
            // Resolve source video path
            let sourceVideoPath = '';
            if (scene.previewVideo) {
                sourceVideoPath = path.join(process.cwd(), scene.previewVideo.replace(/^\//, ''));
            } else {
                const clipFiles = fs.readdirSync(outputDir).filter(f => f.startsWith(`scene_clip_${scene.sceneIndex || i}_`) && f.endsWith('.mp4'));
                if (clipFiles.length > 0) sourceVideoPath = path.join(outputDir, clipFiles[clipFiles.length - 1]);
            }

            if (!sourceVideoPath || !fs.existsSync(sourceVideoPath)) {
                logger.warn('Produce', `Scene ${i} has no video, creating visual placeholder`);
                sourceVideoPath = path.join(paddedDir, `placeholder_${i}.mp4`);
                // Create a 1-second colored placeholder if missing
                await execAsync(`ffmpeg -f lavfi -i color=c=black:s=1280x720:d=1 -pix_fmt yuv420p -y "${sourceVideoPath}"`);
            }

            // Get video duration
            const { stdout: vDurStr } = await execAsync(`ffprobe -v quiet -show_entries format=duration -of csv=p=0 "${sourceVideoPath}"`);
            const vDur = parseFloat(vDurStr) || 1;
            const targetDur = audioData.duration + 0.5; // Add 0.5s tail buffer for comfort

            const paddedPath = path.join(paddedDir, `padded_${i}.mp4`);
            
            if (targetDur > vDur) {
                // PAD: Freeze last frame to match audio
                const padAmount = (targetDur - vDur).toFixed(3);
                logger.info('Produce', `[Scene ${i+1}] Padding short video: ${vDur.toFixed(2)}s -> ${targetDur.toFixed(2)}s via FFmpeg tpad...`);
                sendEvent('status', { detail: `🏗️ [Scene ${i+1}] Extending short video...` });
                await execAsync(`ffmpeg -i "${sourceVideoPath}" -vf "tpad=stop_mode=clone:stop_duration=${padAmount}" -c:v libx264 -pix_fmt yuv420p -profile:v main -movflags +faststart -preset superfast -crf 23 -y "${paddedPath}"`);
                logger.info('Produce', `[Scene ${i+1}] Padding complete.`);
            } else {
                // No padding needed (audio is shorter than UI actions)
                // We still re-encode to ensure consistent codec/params for concat
                logger.info('Produce', `[Scene ${i+1}] Re-encoding clip to standardize codec format for merging...`);
                sendEvent('status', { detail: `⚙️ [Scene ${i+1}] Formatting video...` });
                await execAsync(`ffmpeg -i "${sourceVideoPath}" -t ${targetDur.toFixed(3)} -c:v libx264 -pix_fmt yuv420p -profile:v main -movflags +faststart -preset superfast -crf 23 -y "${paddedPath}"`);
                logger.info('Produce', `[Scene ${i+1}] Formatting complete.`);
            }
            paddedVideoPaths.push(paddedPath);
        }

        // Phase 3: Stitch & Mix
        // Phase 3: Stitch & Mix
        logger.info('Produce', `Gluiing ${paddedVideoPaths.length} padded fragments into one continuous video...`);
        sendEvent('status', { detail: '🔗 Gluing scenes together (ffmpeg concat)...', progress: 75 });
        const concatListPath = path.join(outputDir, 'padded_concat.txt');
        fs.writeFileSync(concatListPath, paddedVideoPaths.map(p => `file '${p}'`).join('\n'));

        const stitchedVideoPath = path.join(outputDir, 'stitched_padded.mp4');
        await execAsync(`ffmpeg -f concat -safe 0 -i "${concatListPath}" -c copy -y "${stitchedVideoPath}"`);
        logger.info('Produce', `Finished stitching master video.`);

        sendEvent('status', { detail: '🎶 Mixing narrative audio tracks (ffmpeg amix)...', progress: 85 });
        const finalPath = path.join(outputDir, 'explainer.mp4');
        
        // Build mix filter: align audio tracks to the exact start of their padded video segments
        let currentOffset = 0;
        const inputs = [`-i "${stitchedVideoPath}"`];
        const delays: string[] = [];
        const amixInputs: string[] = [];

        for (let i = 0; i < audioStreams.length; i++) {
            inputs.push(`-i "${audioStreams[i].path}"`);
            const delayMs = Math.round(currentOffset * 1000);
            delays.push(`[${inputs.length - 1}:a]adelay=${delayMs}|${delayMs}[a${i}]`);
            amixInputs.push(`[a${i}]`);
            
            // Advance offset by the exact PADDED video length (which matches targetDur)
            currentOffset += audioStreams[i].duration + 0.5;
        }

        const filterComplex = `${delays.join('; ')}; ${amixInputs.join('')}amix=inputs=${amixInputs.length}:normalize=0[aout]`;
        logger.info('Produce', `Executing final audio-delay mix command...`);
        sendEvent('status', { detail: '🎧 Compiling final composition...', progress: 95 });
        await execAsync(`ffmpeg ${inputs.join(' ')} -filter_complex "${filterComplex}" -map 0:v -map "[aout]" -c:v copy -c:a aac -y "${finalPath}"`);
        logger.info('Produce', `Final video compilation complete! 🎉`);

        sendEvent('status', { detail: '✅ Final video ready!', progress: 100 });
        const stats = fs.statSync(finalPath);
        sendEvent('done', {
            video: jobId ? `/output/${domain}_${jobId}/explainer.mp4` : `/output/${domain}/explainer.mp4`,
            fileSizeMB: (stats.size / 1024 / 1024).toFixed(2),
            duration: Math.round(currentOffset),
        });

    } catch (error: any) {
        logger.error('Produce', 'Finalization failed', { error: error.message });
        sendEvent('error', { detail: error.message });
    } finally {
        res.end();
    }
});

// ── Generate Script Only (for user preview/editing) ──

app.post('/api/generate-script', async (req, res) => {
    const { domain, pages, prompt } = req.body;
    if (!domain || !prompt) return res.status(400).json({ error: 'domain and prompt required' });

    try {
        console.log(`\n✍️ [API] Generate script for: ${domain}`);
        const outputDir = path.join(process.cwd(), 'output', domain);
        const manifestPath = path.join(outputDir, 'manifest.json');
        if (!fs.existsSync(manifestPath)) {
            return res.status(400).json({ error: 'Run discover first' });
        }
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

        // Derive Global Context from Landing Page or first analysis
        const landingPage = manifest.analyses.find((a: any) => a?.page?.path === '/' || a?.page?.path === '') || manifest.analyses[0];
        const globalContext = landingPage ? `Product Context: ${landingPage.purpose}` : "A modern SaaS platform.";

        let selectedAnalyses = [];
        if (pages && pages.length > 0) {
            logger.info('Script', `Searching for ${pages.length} pages in ${manifest.analyses.length} analyses`);
            selectedAnalyses = pages.map((pageId: string) => {
                const found = manifest.analyses.find((a: any) => 
                    a?.page?.screenshotPath === pageId || 
                    a?.page?.id === pageId ||
                    a?.page?.url === pageId || 
                    a?.page?.path === pageId
                );
                if (!found) logger.warn('Script', `Could not find analysis for pageId: ${pageId}`);
                return found;
            }).filter(Boolean);
        } else {
            selectedAnalyses = manifest.analyses;
        }

        logger.info('Script', `Generating script for ${selectedAnalyses.length} analyses`);
        const script = await generateScript(selectedAnalyses, prompt, outputDir, globalContext);
        console.log(`[API] ✅ Script generated: "${script.title}" (${script.segments.length} segments)`);

        res.json({ script });
    } catch (error: any) {
        logger.error('Script', 'Script Generation Error', { error: error.message });
        res.status(500).json({ error: error.message });
    }
});

// ── Generate with SSE Progress ──
app.post('/api/generate-stream', async (req, res) => {
    const { domain, pages, prompt, headless = true, jobId } = req.body;
    if (!domain || !prompt) return res.status(400).json({ error: 'domain and prompt required' });

    // Set up SSE
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
    });

    const sendProgress = (step: string, detail: string, progress: number) => {
        res.write(`data: ${JSON.stringify({ step, detail, progress })}\n\n`);
    };

    try {
        const outputDir = path.join(process.cwd(), 'output', domain);
        const manifestPath = path.join(outputDir, 'manifest.json');
        if (!fs.existsSync(manifestPath)) {
            sendProgress('error', 'Run discover first', 0);
            res.end();
            return;
        }
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

        // Filter and MAP analyses to exact requested order
        let selectedAnalyses = [];
        if (pages && pages.length > 0) {
            selectedAnalyses = pages.map((pageId: string) => 
                manifest.analyses.find((a: any) => 
                    a?.page?.screenshotPath === pageId || 
                    a?.page?.id === pageId ||
                    a?.page?.url === pageId || 
                    a?.page?.path === pageId
                )
            ).filter(Boolean);
        } else {
            selectedAnalyses = manifest.analyses;
        }

        // Derive Global Context from Manifest (preferred) or Landing Page
        const landingPage = manifest.analyses.find((a: any) => a?.page?.path === '/' || a?.page?.path === '') || manifest.analyses[0];
        const projectContext = manifest.projectContext || (landingPage ? `Product Context: ${landingPage.purpose}` : "A modern SaaS platform.");

        // Step 1: Get script (use confirmed script from request, or generate new one)
        let script;

        if (req.body.confirmedScript) {
            script = req.body.confirmedScript;
            sendProgress('script', `📝 Using your confirmed script (${script.segments.length} scenes)`, 10);
        } else {
            sendProgress('script', '📝 Writing voiceover script...', 10);
            script = await generateScript(selectedAnalyses, prompt, outputDir, projectContext);
        }
        sendProgress('script', `✅ Script: "${script.title}" (${script.segments.length} segments)`, 20);

        // EXTRA: Pre-calculate approximate durations for the recording phase if needed,
        // but we'll mostly rely on the script's estimated durations for the "B-roll" buffer.

        // Step 2: RECORD FIRST — capture exact action timestamps
        sendProgress('record', '🎥 Recording synced B-roll (Video-First)...', 25);
        const recordingUrl = selectedAnalyses[0]?.page?.url || `https://${domain}`;
        const recordActions: RecordingAction[] = [];

        let lastUrl = '';
        for (let i = 0; i < script.segments.length; i++) {
            if (jobId && jobKills.get(jobId)) {
                logger.warn('Generate Stream', `Job ${jobId} was killed mid-way.`);
                break;
            }
            const seg = script.segments[i];
            const analysis = manifest.analyses.find((a: any) => a?.page?.screenshotPath === seg.pageId) || selectedAnalyses[i];
            const pageUrl = (analysis?.page?.url || "").split('#')[0]; 
            
            // 1. NAVIGATION
            if (i === 0) {
                lastUrl = pageUrl;
            } else if (pageUrl && pageUrl !== lastUrl) {
                recordActions.push({ type: 'navigate', value: pageUrl, description: `Navigate to: ${seg.pageTitle}` });
                recordActions.push({ type: 'wait', duration: 1500, description: 'Wait for page load' });
                lastUrl = pageUrl;
            }

            // 2. SETUP (Pre-actions)
            if (analysis?.setupActions && analysis.setupActions.length > 0) {
                for (const act of analysis.setupActions) {
                    recordActions.push(act);
                    recordActions.push({ type: 'wait', duration: 600, description: 'Stabilize UI' });
                }
            }

            // 3. AUDIO SYNC & DYNAMIC MOTION SCALING
            const targetDurationMs = (seg.duration || 12) * 1000;
            
            // Subtitle marker for audio sync
            recordActions.push({
                type: 'subtitle',
                value: seg.narration.slice(0, 117) + (seg.narration.length > 117 ? '...' : ''),
                description: `Scene ${i+1}: ${seg.pageTitle}`,
                syncMarker: `audio_${i}`
            });

            // 4. PROCESS SEGMENT ACTIONS
            const rawActions = seg.actions || [];
            if (rawActions.length > 0) {
                // Heuristic: Estimate base time: moves (800), clicks (1500), type (2000), scroll (2000)
                let baseActionTime = 0;
                rawActions.forEach((a: any) => {
                    if (a.duration) baseActionTime += a.duration;
                    else if (a.type === 'click') baseActionTime += 1500;
                    else if (a.type === 'mouse-move') baseActionTime += 800;
                    else if (a.type === 'type') baseActionTime += 2000;
                    else if (a.type === 'scroll') baseActionTime += 2000;
                    else baseActionTime += 1000;
                });

                // Scale factor to fill duration (max 3x slowdown, min 1x)
                const scale = Math.min(3, Math.max(1, (targetDurationMs * 0.8) / Math.max(1, baseActionTime)));
                
                for (const act of rawActions) {
                    const scaledAct = { ...act };
                    if (scaledAct.type === 'mouse-move' || scaledAct.type === 'scroll') {
                        scaledAct.duration = Math.round((act.duration || (act.type === 'mouse-move' ? 800 : 2000)) * scale);
                    } else if (scaledAct.type === 'wait') {
                        scaledAct.duration = Math.round((act.duration || 1000) * scale);
                    }
                    recordActions.push(scaledAct);
                }
            } else {
                // FALLBACK: Move to focus element and "breathe"
                const focusElementSelector = seg.focusElementSelector || 'body';
                const moveTime = Math.min(3000, targetDurationMs * 0.3);
                const motionTime = Math.max(3000, targetDurationMs - moveTime - 1500); // Leave room for tail buffer
                
                recordActions.push({ 
                    type: 'mouse-move', 
                    selector: focusElementSelector, 
                    duration: moveTime, 
                    description: `Focus on ${seg.pageTitle}` 
                });

                recordActions.push({ 
                    type: 'wait', 
                    selector: focusElementSelector, 
                    duration: motionTime, 
                    motion: i % 2 === 0 ? 'circle' : 'jiggle',
                    description: `Highlighting ${seg.pageTitle}` 
                });
            }

            // 5. TAIL BUFFER (Ensure narration finishes)
            recordActions.push({ 
                type: 'wait', 
                duration: Math.max(1500, targetDurationMs * 0.15),
                description: 'End segment' 
            });
        }
        recordActions.push({ type: 'subtitle', value: '', description: 'Clear subtitle' });

        const recording = await recordInteractions(recordingUrl, recordActions, outputDir, 'explainer-raw', domain, jobId);
        sendProgress('record', `✅ Recording complete (${recording.duration}s)`, 50);

        // Step 3: NARRATE — aligned to recorded actions
        sendProgress('narrate', '🎙️ Generating AI voiceover...', 55);
        const narrations = await narrateScript(script, outputDir);
        sendProgress('narrate', `✅ ${narrations.length} audio segments ready`, 75);

        // Step 4: COMPILE — Precision sync using action markers from Step 2
        sendProgress('compile', '🎬 Compiling final video with precision sync...', 80);
        const result = await compileVideo(recording.videoPath, narrations, outputDir, 'final-explainer', recording.markers);
        sendProgress('complete', '🎉 Video ready!', 100);

        // Step 5: Metadata Export
        const metadataExport = narrations.map((n, i) => {
            const startTime = recording.markers[`audio_${i}`] / 1000 || 0;
            return {
                sceneIndex: i,
                pageTitle: n.segment.pageTitle,
                startTime: parseFloat(startTime.toFixed(3)),
                endTime: parseFloat((startTime + n.exactDuration).toFixed(3)),
                duration: parseFloat(n.exactDuration.toFixed(3)),
                focusElement: n.segment.focusElementSelector || 'none'
            };
        });

        const metadataPath = path.join(outputDir, '.metadata.json');
        fs.writeFileSync(metadataPath, JSON.stringify({ lastExport: metadataExport, videoType: 'v1_broll' }, null, 2));

        res.write(`data: ${JSON.stringify({
            step: 'done',
            video: `/output/${domain}/final-explainer.mp4`,
            script,
            duration: result.duration,
            fileSize: result.fileSize,
            fileSizeMB: (result.fileSize / 1024 / 1024).toFixed(2),
            v2Metadata: metadataExport
        })}\n\n`);

    } catch (error: any) {
        console.error('❌ Stream Error:', error);
        sendProgress('error', `❌ ${error.message}`, 0);
    } finally {
        res.end();
    }
});

// ── Generate: Script + Record + Narrate + Compile ──
app.post('/api/generate', async (req, res) => {
    const { domain, pages, prompt, actions, jobId } = req.body;
    if (!domain || !prompt) return res.status(400).json({ error: 'domain and prompt are required' });

    try {
        console.log(`\n🎬 [API] Generate video for: ${domain}`);
        const outputDir = path.join(process.cwd(), 'output', domain);

        // Read existing analyses
        const manifestPath = path.join(outputDir, 'manifest.json');
        if (!fs.existsSync(manifestPath)) {
            return res.status(400).json({ error: 'Run discover first' });
        }
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

        // Filter to selected pages if specified
        let selectedAnalyses = [];
        if (pages && pages.length > 0) {
            selectedAnalyses = pages.map((pageId: string) => 
                manifest.analyses.find((a: any) => a.page.screenshotPath === pageId)
            ).filter(Boolean);
        } else {
            selectedAnalyses = manifest.analyses;
        }

        // Step 1: Generate script
        console.log('📝 Generating script...');
        const script = await generateScript(selectedAnalyses, prompt, outputDir);

        // Step 2: Build script-driven recording actions (voice ↔ video sync)
        console.log('🎥 Building synced recording...');
        const recordingUrl = selectedAnalyses[0]?.page?.url || `https://${domain}`;
        const recordActions: RecordingAction[] = actions || [];

        // If no custom actions, build from script segments
        if (recordActions.length === 0) {
            for (let i = 0; i < script.segments.length; i++) {
                if (jobId && jobKills.get(jobId)) {
                    logger.warn('Generate', `Job ${jobId} was killed mid-way.`);
                    break;
                }
                const seg = script.segments[i];
                const analysis = selectedAnalyses[i];
                const pageUrl = analysis?.page?.url;
                const segDurationMs = (seg.duration || 12) * 1000;

                if (i > 0 && pageUrl) {
                    recordActions.push({ type: 'navigate', value: pageUrl, description: `Navigate to: ${seg.pageTitle}` });
                }

                const subtitleText = seg.narration.length > 120 ? seg.narration.slice(0, 117) + '...' : seg.narration;
                
                // Restore any steps (clicks/types) needed to reach this particular popup state
                if (analysis.setupActions && analysis.setupActions.length > 0) {
                    for (const act of analysis.setupActions) {
                        recordActions.push(act);
                        recordActions.push({ type: 'wait', duration: 1000, description: 'Wait after setup' });
                    }
                }

                recordActions.push({ type: 'subtitle', value: subtitleText, description: `Subtitle: ${seg.pageTitle}`, syncMarker: `audio_${i}` });

                const scrollTime = Math.floor(segDurationMs * 0.35);
                const waitTime = Math.floor(segDurationMs * 0.35);
                const pauseTime = segDurationMs - scrollTime - waitTime;

                recordActions.push({ type: 'wait', duration: waitTime, description: `Viewing: ${seg.pageTitle}` });
                recordActions.push({ type: 'scroll', duration: scrollTime, description: `Scrolling through ${seg.pageTitle}` });
                recordActions.push({ type: 'wait', duration: Math.max(pauseTime, 1000), description: `Pause on ${seg.pageTitle}` });
            }
            recordActions.push({ type: 'subtitle', value: '', description: 'Clear subtitle' });
        }
        const recording = await recordInteractions(recordingUrl, recordActions, outputDir, 'explainer-raw', domain, jobId);

        // Step 3: Narrate
        console.log('🎙️ Narrating...');
        const narrations = await narrateScript(script, outputDir);

        // Step 4: Compile with Precision Sync
        console.log('🎬 Compiling with precision sync...');
        const result = await compileVideo(recording.videoPath, narrations, outputDir, 'final-explainer', recording.markers);

        res.json({
            video: `/output/${domain}/final-explainer.mp4`,
            videoFallback: `/output/${domain}/final-explainer-fallback.webm`,
            script: script,
            duration: result.duration,
            fileSize: result.fileSize,
            fileSizeMB: (result.fileSize / 1024 / 1024).toFixed(2),
        });
    } catch (error: any) {
        console.error('❌ Generate error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ── Get Output: Serve existing results ──
app.get('/api/output/:domain', (req, res) => {
    const { domain } = req.params;
    const outputDir = path.join(process.cwd(), 'output', domain);
    const manifestPath = path.join(outputDir, 'manifest.json');

    if (!fs.existsSync(manifestPath)) {
        return res.status(404).json({ error: 'No data found for this domain' });
    }

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

    // Check for existing video
    const videoPath = path.join(outputDir, 'final-explainer.mp4');
    const hasVideo = fs.existsSync(videoPath);

    res.json({
        ...manifest,
        hasVideo,
        videoUrl: hasVideo ? `/output/${domain}/final-explainer.mp4` : null,
    });
});

// ── List all discovered domains ──
app.get('/api/domains', (_req, res) => {
    const outputDir = path.join(process.cwd(), 'output');
    if (!fs.existsSync(outputDir)) return res.json({ domains: [] });

    const domains = fs.readdirSync(outputDir)
        .filter(d => fs.existsSync(path.join(outputDir, d, 'manifest.json')));

    res.json({ domains });
});

// PORT is already declared at the top as 3001

const startServer = (port: number | string) => {
    try {
        const server = app.listen(port, () => {
            logger.info('System', `GENROLL Backend v1.1.0 running on port ${port}`);
            logger.info('System', `Health: http://localhost:${port}/api/health`);
        });

        server.on('error', (err: any) => {
            if (err.code === 'EADDRINUSE') {
                logger.warn('System', `Port ${port} is busy. Retrying...`);
                setTimeout(() => startServer(port), 1000);
            } else {
                logger.error('System', 'Server failed to start', { error: err.message });
            }
        });
    } catch (e: any) {
        logger.error('System', 'Failed to start server', { error: e.message });
    }
};

startServer(PORT);

// ── Clean shutdown for Cloud Run (Zombie Prevention) ──
const cleanup = async (signal: string) => {
    logger.info('System', `Cleanup triggered by ${signal}. Closing all resources...`);
    await browserRegistry.closeAll().catch(() => {});
    process.exit(0);
};

process.on('SIGINT', () => cleanup('SIGINT'));
process.on('SIGTERM', () => cleanup('SIGTERM'));
process.on('uncaughtException', (err) => {
    logger.error('System', 'Uncaught Exception!', { error: err.message, stack: err.stack });
    cleanup('uncaughtException');
});

// ── Global Error Handler ──
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    logger.error('CRITICAL', 'Unhandled Exception', {
        error: err.message,
        stack: err.stack,
        path: req.path,
        method: req.method
    });
    res.status(500).json({ error: 'Internal Server Error', detail: err.message });
});
