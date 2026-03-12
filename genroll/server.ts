import express from 'express';
import cors from 'cors';
import * as path from 'path';
import * as fs from 'fs';
import { crawlApp } from './tools/crawler.js';
import { screenshotAllPages } from './tools/screenshotter.js';
import { analyzeAllPages } from './tools/analyzer.js';
import { recordInteractions, RecordingAction } from './tools/recorder.js';
import { generateScript } from './tools/scriptwriter.js';
import { narrateScript } from './tools/narrator.js';
import { compileVideo } from './tools/compiler.js';
import { closeBrowser, getBrowser, createPage } from './utils/browser.js';
import { saveSession, hasSession, clearSession, getDashboardUrl } from './utils/session.js';
import 'dotenv/config';

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

// Serve output files (screenshots, videos, etc.)
app.use('/output', express.static(path.join(process.cwd(), 'output')));

// ── Emergency Stop ──
app.post('/api/kill', async (_req, res) => {
    console.log('\n🚨 [API] Emergency Stop Requested!');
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

        console.log(`\n🔐 [API] Opening browser for manual login: ${domain}`);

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

        console.log(`[Login] 🖥️ Browser opened at: ${url}`);
        console.log(`[Login] Waiting for user to log in manually...`);

        res.json({
            success: true,
            domain,
            message: `Browser opened at ${url}. Log in manually, then click "I'm Logged In" in GENROLL.`,
        });
    } catch (error: any) {
        console.error('❌ Login-start error:', error);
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

        // Get current URL for confirmation
        const currentUrl = dashboardUrl || 'unknown';
        const pageTitle = activePage ? await activePage.title() : 'unknown';

        // Close the login browser
        await activeLoginContext.browser()?.close().catch(() => { });
        activeLoginContext = null;

        console.log(`[Login] ✅ Session saved! ${cookies.length} cookies, ${Object.keys(storageData).length} storage items for ${domain}`);
        res.json({
            success: true,
            domain,
            redirectedTo: currentUrl,
            pageTitle,
            cookieCount: cookies.length,
            storageCount: Object.keys(storageData).length,
            message: `Session saved for ${domain}. Discovery will now see dashboard pages.`,
        });
    } catch (error: any) {
        console.error('❌ Login-complete error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ── Discover: Crawl + Screenshot + Analyze (with smart login detection) ──
app.post('/api/discover', async (req, res) => {
    const { url, maxPages = 10, skipLoginCheck = false, headless = true } = req.body;
    if (!url) return res.status(400).json({ error: 'URL is required' });

    try {
        console.log(`\n🔍 [API] Discover: ${url}${skipLoginCheck ? ' (post-login, skipping auth check)' : ''}`);
        const domain = new URL(url).hostname;
        const outputDir = path.join(process.cwd(), 'output', domain);
        fs.mkdirSync(outputDir, { recursive: true });

        const hasSavedSession = hasSession(domain);

        // ── Helper: Check if a page is a login/auth page ──
        async function isLoginPage(page: any, originalUrl: string): Promise<{ isLogin: boolean; reason: string; loginUrl: string }> {
            const finalUrl = page.url();
            const enteredPath = new URL(originalUrl).pathname;
            const landedPath = new URL(finalUrl).pathname;

            // Check if we redirected to a login-looking page from a non-login page
            const redirectedToLogin = (landedPath.includes('login') || landedPath.includes('signin')) && 
                                     !(enteredPath.includes('login') || enteredPath.includes('signin'));

            const hasPasswordField = await page.evaluate(() =>
                document.querySelector('input[type="password"]') !== null
            );

            const title = (await page.title()).toLowerCase();
            const loginHints = ['login', 'log in', 'sign in', 'signin', 'auth', 'welcome back'];
            
            // Only flag title if it doesn't also mention dashboard/overview (common for logged in pages)
            const titleHint = loginHints.some(h => title.includes(h)) && 
                              !title.includes('dashboard') && 
                              !title.includes('overview') &&
                              !title.includes('home');

            if (redirectedToLogin || hasPasswordField || titleHint) {
                const reason = redirectedToLogin ? 'Page redirected to login'
                    : hasPasswordField ? 'Login form detected'
                    : 'Page title suggests login';
                return { isLogin: true, reason, loginUrl: finalUrl };
            }
            return { isLogin: false, reason: '', loginUrl: '' };
        }

        // ── Step 0: Check entry URL (SKIP if user just logged in) ──
        if (!skipLoginCheck) {
            console.log(`[Discover] Checking entry page: ${url} (headless=${headless})`);
            const { context: checkCtx, page: checkPage } = await createPage(hasSavedSession ? domain : undefined, headless);
            try {
                await checkPage.goto(url, { waitUntil: 'networkidle', timeout: 20000 });
                const loginCheck = await isLoginPage(checkPage, url);

                if (loginCheck.isLogin) {
                    if (hasSavedSession) {
                        console.log(`[Discover] ⚠️ Stale session for ${domain} — clearing`);
                        clearSession(domain);
                    }
                    console.log(`[Discover] 🔐 Entry page needs login: ${loginCheck.reason}`);
                    await checkCtx.close();
                    return res.json({
                        needsLogin: true,
                        domain,
                        loginUrl: loginCheck.loginUrl,
                        reason: loginCheck.reason,
                    });
                }
            } catch (err) {
                console.warn(`[Discover] Entry page check failed, proceeding`);
            } finally {
                await checkCtx.close();
            }
        } else {
            console.log(`[Discover] ✅ Post-login — skipping auth check, using saved session`);
        }

        // ── Step 1: Crawl ──
        const dashboardUrl = getDashboardUrl(domain);
        let pages = await crawlApp(url, domain);

        // Also crawl from dashboard URL if available
        if (dashboardUrl && dashboardUrl !== url) {
            console.log(`[Discover] Also crawling dashboard: ${dashboardUrl}`);
            const dashPages = await crawlApp(dashboardUrl, domain);
            const existing = new Set(pages.map(p => p.url));
            for (const dp of dashPages) {
                if (!existing.has(dp.url)) pages.push(dp);
            }
        }

        const pagesToProcess = pages.slice(0, maxPages);

        // ── Step 2: Screenshot with login detection per-page ──
        // Check each page — if any is a login page, STOP and ask for auth
        console.log(`[Discover] Screenshotting ${pagesToProcess.length} pages (headless=${headless})`)
        const screenshotted = [];
        for (const pageInfo of pagesToProcess) {
            const { context: ssCtx, page: ssPage } = await createPage(domain, headless);
            try {
                await ssPage.goto(pageInfo.url, { waitUntil: 'networkidle', timeout: 20000 });

                // Check if THIS page is a login page (skip if user just logged in)
                if (!skipLoginCheck) {
                    const loginCheck = await isLoginPage(ssPage, pageInfo.url);
                    if (loginCheck.isLogin) {
                        console.log(`[Discover] 🔐 Auth page hit during crawl: ${pageInfo.url} → ${loginCheck.reason}`);
                        await ssCtx.close();
                        await closeBrowser();

                        // Return what we have so far + needsLogin
                        return res.json({
                            needsLogin: true,
                            domain,
                            loginUrl: loginCheck.loginUrl,
                            reason: `${loginCheck.reason} (at ${pageInfo.path})`,
                            partialPages: screenshotted.length,
                        });
                    }
                }

                // Not a login page — take screenshot
                const safeName = pageInfo.path.replace(/\//g, '_').replace(/^_/, '') || 'home';
                const filepath = path.join(outputDir, `${safeName}.png`);
                await ssPage.screenshot({ path: filepath, fullPage: true });
                pageInfo.screenshotPath = filepath;
                screenshotted.push(pageInfo);
                console.log(`[Discover] ✅ ${pageInfo.path}`);
            } catch (err) {
                console.warn(`[Discover] ⚠️ Failed: ${pageInfo.url}`);
            } finally {
                await ssCtx.close();
            }
        }

        // ── Step 3: Analyze ──
        const analyses = await analyzeAllPages(screenshotted, outputDir);
        await closeBrowser();

        // Save manifest
        const manifest = {
            url, domain,
            totalPagesFound: pages.length,
            pagesProcessed: analyses.length,
            pages: screenshotted,
            analyses,
            createdAt: new Date().toISOString(),
        };
        fs.writeFileSync(path.join(outputDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

        // Return results with relative paths for the frontend
        const result = analyses.map(a => ({
            url: a.page.url,
            title: a.page.title || a.page.path,
            path: a.page.path,
            screenshot: `/output/${domain}/${path.basename(a.page.screenshotPath)}`,
            purpose: a.purpose,
            tag: a.tag,
            elements: a.interactiveElements.length,
            actions: a.suggestedActions.length,
            interactiveElements: a.interactiveElements,
            suggestedActions: a.suggestedActions,
        }));

        res.json({
            domain,
            totalPages: pages.length,
            analyzedPages: result.length,
            pages: result,
        });
    } catch (error: any) {
        console.error('❌ Discover error:', error);
        res.status(500).json({ error: error.message });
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

        let selectedAnalyses = manifest.analyses;
        if (pages && pages.length > 0) {
            selectedAnalyses = manifest.analyses.filter((a: any) =>
                pages.includes(a.page.url) || pages.includes(a.page.path)
            );
        }

        const script = await generateScript(selectedAnalyses, prompt, outputDir);
        console.log(`[API] ✅ Script generated: "${script.title}" (${script.segments.length} segments)`);

        res.json({ script });
    } catch (error: any) {
        console.error('❌ Script error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ── Generate with SSE Progress ──
app.post('/api/generate-stream', async (req, res) => {
    const { domain, pages, prompt, headless = true } = req.body;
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

        let selectedAnalyses = manifest.analyses;
        if (pages && pages.length > 0) {
            selectedAnalyses = manifest.analyses.filter((a: any) =>
                pages.includes(a.page.url) || pages.includes(a.page.path)
            );
        }

        // Step 1: Get script (use confirmed script from request, or generate new one)
        let script;
        if (req.body.confirmedScript) {
            script = req.body.confirmedScript;
            sendProgress('script', `📝 Using your confirmed script (${script.segments.length} scenes)`, 10);
        } else {
            sendProgress('script', '📝 Writing voiceover script...', 10);
            script = await generateScript(selectedAnalyses, prompt, outputDir);
        }
        sendProgress('script', `✅ Script: "${script.title}" (${script.segments.length} segments)`, 20);

        // Step 2: NARRATE FIRST — get exact audio durations
        sendProgress('narrate', '🎙️ Generating AI voiceover...', 25);
        const narrations = await narrateScript(script, outputDir);
        sendProgress('narrate', `✅ ${narrations.length} audio segments ready`, 45);

        // Step 3: Build recording actions using EXACT audio durations
        sendProgress('record', '🎥 Building synced recording plan...', 50);
        const recordingUrl = selectedAnalyses[0]?.page?.url || `https://${domain}`;

        const recordActions: RecordingAction[] = [];

        for (let i = 0; i < script.segments.length; i++) {
            const seg = script.segments[i];
            const analysis = selectedAnalyses[i];
            const pageUrl = analysis?.page?.url;
            // Use EXACT audio duration from ffprobe (not estimate)
            const exactMs = (narrations[i]?.exactDuration || seg.duration || 12) * 1000;

            // Navigate to page (except first)
            if (i > 0 && pageUrl) {
                recordActions.push({
                    type: 'navigate',
                    value: pageUrl,
                    description: `Navigate to: ${seg.pageTitle}`,
                });
            }

            // Show subtitle with narration text
            const subtitleText = seg.narration.length > 120
                ? seg.narration.slice(0, 117) + '...'
                : seg.narration;
            recordActions.push({
                type: 'subtitle',
                value: subtitleText,
                description: `Subtitle: ${seg.pageTitle}`,
                syncMarker: `audio_${i}`,
            });

            // Fill segment with wait + scroll timed to EXACT audio
            const waitTime = Math.floor(exactMs * 0.35);
            const scrollTime = Math.floor(exactMs * 0.35);
            const pauseTime = exactMs - scrollTime - waitTime;

            recordActions.push({
                type: 'wait',
                duration: waitTime,
                description: `Viewing: ${seg.pageTitle}`,
            });

            recordActions.push({
                type: 'scroll',
                duration: scrollTime,
                description: `Scrolling through ${seg.pageTitle}`,
            });

            recordActions.push({
                type: 'wait',
                duration: Math.max(pauseTime, 500),
                description: `Pause on ${seg.pageTitle}`,
            });
        }

        // Clear subtitle
        recordActions.push({ type: 'subtitle', value: '', description: 'Clear subtitle' });

        // Step 4: RECORD timed to exact audio
        sendProgress('record', `🎥 Recording ${script.segments.length} synced pages...`, 55);
        const recording = await recordInteractions(recordingUrl, recordActions, outputDir, 'explainer-raw', domain);
        sendProgress('record', `✅ Recording complete (${recording.duration}s)`, 75);

        // Step 5: Compile with Precision Sync
        sendProgress('compile', '🎬 Compiling final video with precision sync...', 80);
        const result = await compileVideo(recording.videoPath, narrations, outputDir, 'final-explainer', recording.markers);
        sendProgress('complete', '🎉 Video ready!', 100);

        // Send final result
        res.write(`data: ${JSON.stringify({
            step: 'done',
            video: `/output/${domain}/final-explainer.mp4`,
            script,
            duration: result.duration,
            fileSize: result.fileSize,
            fileSizeMB: (result.fileSize / 1024 / 1024).toFixed(2),
        })}\n\n`);

    } catch (error: any) {
        console.error('❌ Stream Error:', error);
        sendProgress('error', `❌ ${error.message}`, 0);
    }

    res.end();
});

// ── Generate: Script + Record + Narrate + Compile ──
app.post('/api/generate', async (req, res) => {
    const { domain, pages, prompt, actions } = req.body;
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
        let selectedAnalyses = manifest.analyses;
        if (pages && pages.length > 0) {
            selectedAnalyses = manifest.analyses.filter((a: any) =>
                pages.includes(a.page.url) || pages.includes(a.page.path)
            );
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
                const seg = script.segments[i];
                const analysis = selectedAnalyses[i];
                const pageUrl = analysis?.page?.url;
                const segDurationMs = (seg.duration || 12) * 1000;

                if (i > 0 && pageUrl) {
                    recordActions.push({ type: 'navigate', value: pageUrl, description: `Navigate to: ${seg.pageTitle}` });
                }

                const subtitleText = seg.narration.length > 120 ? seg.narration.slice(0, 117) + '...' : seg.narration;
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
        const recording = await recordInteractions(recordingUrl, recordActions, outputDir, 'explainer-raw');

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

// Safe port killing (optional diagnostic)
import { execSync } from 'child_process';
const killPort = (port: number) => {
    try {
        const pid = execSync(`lsof -ti :${port}`).toString().trim();
        if (pid) {
            console.log(`⚠️  Port ${port} in use by PID ${pid} — killing it...`);
            execSync(`kill -9 ${pid}`);
        }
    } catch { /* port is free */ }
};

console.log('🏁 Starting GENROLL Backend...');
killPort(PORT);

app.listen(PORT, () => {
    console.log(`\n🚀 GENROLL API running at http://localhost:${PORT}`);
    console.log(`   Health: http://localhost:${PORT}/api/health`);
    console.log(`   Output: http://localhost:${PORT}/output/\n`);
});
