import { chromium, BrowserContext, Page } from 'playwright';
import { applySession } from '../utils/session.js';
import * as path from 'path';
import * as fs from 'fs';

export interface RecordingAction {
    type: 'click' | 'scroll' | 'wait' | 'navigate' | 'type' | 'subtitle' | 'mouse-move';
    selector?: string;   // CSS selector for click/type/mouse-move/motion
    value?: string;       // URL for navigate, text for type/subtitle
    duration?: number;    // ms for wait/scroll
    description: string;  // Human-readable description
    syncMarker?: string;  // Unique ID to capture exact timestamp in the video
    motion?: 'jiggle' | 'circle'; // Special AI motion for 'wait' or 'scroll'
}

export interface RecordingResult {
    videoPath: string;
    duration: number;     // approximate seconds
    actions: RecordingAction[];
    markers: Record<string, number>; // exact timestamps (ms) for sync markers
}

// ── Overlay CSS + HTML injected into every page ──
const OVERLAY_CSS = `
/* GENROLL Visible Cursor */
#genroll-cursor {
    position: fixed;
    width: 20px; height: 20px;
    background: radial-gradient(circle, #6c5ce7 60%, rgba(108,92,231,0.3));
    border: 2px solid white;
    border-radius: 50%;
    pointer-events: none;
    z-index: 99999;
    /* No CSS transition — movement handled by JS steps for human-like feel */
    box-shadow: 0 0 12px rgba(108,92,231,0.6), 0 0 4px rgba(255,255,255,0.4);
    transform: translate(-50%, -50%);
    opacity: 0.95;
}

/* Click Ripple */
.genroll-ripple {
    position: fixed;
    pointer-events: none;
    z-index: 99998;
    border: 3px solid #6c5ce7;
    border-radius: 50%;
    transform: translate(-50%, -50%);
    animation: genroll-ripple-expand 0.7s ease-out forwards;
}
@keyframes genroll-ripple-expand {
    0%   { width: 10px; height: 10px; opacity: 1; }
    100% { width: 80px; height: 80px; opacity: 0; border-width: 1px; }
}

/* Subtitle Bar */
#genroll-subtitle {
    position: fixed;
    bottom: 36px;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(0, 0, 0, 0.82);
    color: #fff;
    padding: 10px 28px;
    border-radius: 10px;
    font-family: 'Inter', 'Segoe UI', system-ui, sans-serif;
    font-size: 17px;
    line-height: 1.4;
    max-width: 78%;
    text-align: center;
    z-index: 99997;
    opacity: 0;
    transition: opacity 0.4s ease;
    letter-spacing: 0.01em;
    box-shadow: 0 4px 24px rgba(0,0,0,0.4);
    border: 1px solid rgba(255,255,255,0.08);
}
#genroll-subtitle.visible { opacity: 1; }

/* Page transition overlay */
#genroll-transition {
    position: fixed;
    inset: 0;
    background: #0a0a0a;
    z-index: 99996;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.35s ease;
}
#genroll-transition.active { opacity: 1; }
`;

const OVERLAY_HTML = `
<div id="genroll-cursor"></div>
<div id="genroll-subtitle"></div>
<div id="genroll-transition"></div>
`;

/**
 * Inject visual overlays (cursor, subtitle, transition) into the page.
 */
async function injectOverlays(page: Page): Promise<void> {
    await page.evaluate(({ css, html }) => {
        // Inject CSS
        const style = document.createElement('style');
        style.id = 'genroll-styles';
        style.textContent = css;
        document.head.appendChild(style);

        // Inject HTML
        const container = document.createElement('div');
        container.id = 'genroll-overlay-root';
        container.innerHTML = html;
        document.body.appendChild(container);
    }, { css: OVERLAY_CSS, html: OVERLAY_HTML });
}

// Track cursor position for smooth stepping
let cursorX = 640;
let cursorY = 360;

/**
 * Set cursor position instantly (no animation).
 */
async function setCursorPos(page: Page, x: number, y: number): Promise<void> {
    cursorX = x;
    cursorY = y;
    await page.evaluate(({ x, y }) => {
        const cursor = document.getElementById('genroll-cursor');
        if (cursor) {
            cursor.style.left = x + 'px';
            cursor.style.top = y + 'px';
        }
    }, { x, y });
}

/**
 * Move the virtual cursor from current position to (targetX, targetY) smoothly.
 * The movement will take exactly 'duration' ms.
 */
async function moveCursorTo(page: Page, targetX: number, targetY: number, duration: number = 400): Promise<void> {
    const { x: startX, y: startY } = await page.evaluate(() => {
        const cursor = document.getElementById('genroll-cursor');
        if (!cursor) return { x: 640, y: 360 };
        return { 
            x: parseInt(cursor.style.left || '640'), 
            y: parseInt(cursor.style.top || '360') 
        };
    });

    const steps = Math.max(Math.floor(duration / 20), 5); // 20ms per step
    const stepTime = duration / steps;

    for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        // Ease-in-out cubic
        const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        
        const x = startX + (targetX - startX) * ease;
        const y = startY + (targetY - startY) * ease;

        await setCursorPos(page, Math.round(x), Math.round(y));
        await page.waitForTimeout(stepTime); 
    }

    await setCursorPos(page, targetX, targetY);
    await page.mouse.move(targetX, targetY);
}

/**
 * Agentic Motion: Jiggle the mouse left and right underneath an element.
 */
async function jiggleMouse(page: Page, x: number, y: number, duration: number): Promise<void> {
    const startTime = Date.now();
    const amplitude = 30;
    while (Date.now() - startTime < duration) {
        const elapsed = Date.now() - startTime;
        const offset = Math.sin(elapsed / 200) * amplitude;
        await setCursorPos(page, Math.round(x + offset), Math.round(y + 30));
        await page.waitForTimeout(30);
    }
}

/**
 * Agentic Motion: Circle around an element anti-clockwise.
 */
async function circleMouse(page: Page, x: number, y: number, duration: number): Promise<void> {
    const startTime = Date.now();
    const radius = 50;
    while (Date.now() - startTime < duration) {
        const elapsed = Date.now() - startTime;
        const angle = -(elapsed / 500) * 2 * Math.PI; // Anti-clockwise
        const ox = Math.cos(angle) * radius;
        const oy = Math.sin(angle) * radius;
        await setCursorPos(page, Math.round(x + ox), Math.round(y + oy));
        await page.waitForTimeout(30);
    }
}

/**
 * Show a click ripple effect at coordinates.
 */
async function showClickRipple(page: Page, x: number, y: number): Promise<void> {
    await page.evaluate(({ x, y }) => {
        const ripple = document.createElement('div');
        ripple.className = 'genroll-ripple';
        ripple.style.left = x + 'px';
        ripple.style.top = y + 'px';
        document.body.appendChild(ripple);
        setTimeout(() => ripple.remove(), 800);
    }, { x, y });
}

/**
 * Show/hide subtitle text.
 */
async function setSubtitle(page: Page, text: string): Promise<void> {
    await page.evaluate((text) => {
        const sub = document.getElementById('genroll-subtitle');
        if (sub) {
            if (text) {
                sub.textContent = text;
                sub.classList.add('visible');
            } else {
                sub.classList.remove('visible');
            }
        }
    }, text);
}

/**
 * Flash a page transition overlay (dark fade in/out).
 */
async function flashTransition(page: Page): Promise<void> {
    await page.evaluate(() => {
        const t = document.getElementById('genroll-transition');
        if (t) { t.classList.add('active'); }
    });
    await page.waitForTimeout(350);
}

/**
 * Get the bounding box center of a CSS selector, with fallback.
 */
async function getElementCenter(page: Page, selector: string): Promise<{ x: number; y: number } | null> {
    try {
        const el = await page.waitForSelector(selector, { timeout: 3000 });
        if (!el) return null;
        const box = await el.boundingBox();
        if (!box) return null;
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    } catch {
        return null;
    }
}

export async function recordInteractions(
    url: string,
    actions: RecordingAction[],
    outputDir: string,
    filename: string = 'recording',
    domain?: string
): Promise<RecordingResult> {
    // Ensure output dir exists
    fs.mkdirSync(outputDir, { recursive: true });

    const videoDir = path.join(outputDir, 'videos');
    fs.mkdirSync(videoDir, { recursive: true });

    // Launch browser with video recording enabled
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: {
            dir: videoDir,
            size: { width: 1280, height: 720 },
        },
    });

    // Apply session cookies if domain available (for authenticated dashboards)
    if (domain) {
        await applySession(context, domain);
        console.log(`[Recorder] ✅ Session cookies applied for ${domain}`);
    }

    const page = await context.newPage();
    let totalDuration = 0;
    const markers: Record<string, number> = {};
    let videoStartTime = 0;

    try {
        // Robust Login / Auth injection
        if (domain) {
            await applySession(context, domain);
            console.log(`[Recorder] ✅ Session cookies/storage injected for ${domain}`);
            
            // Navigate to the target URL and ENSURE we are not on login page
            console.log(`[Recorder] Pre-verification navigation to: ${url}`);
            await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
            
            const isLogin = await page.evaluate(() => {
                const text = document.body.innerText.toLowerCase();
                const hasPassword = !!document.querySelector('input[type="password"]');
                return hasPassword || (text.includes('login') && !text.includes('dashboard') && !text.includes('overview'));
            });

            if (isLogin) {
                console.error(`[Recorder] ❌ Auth FAILED! Stuck on login page despite session injection.`);
                // We'll proceed but the recording might be the login page...
            } else {
                console.log(`[Recorder] ✅ Auth Verified! Dashboard accessible.`);
            }
        } else {
            console.log(`[Recorder] Navigating to: ${url}`);
            await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
        }

        // Start the "clock" for sync markers
        videoStartTime = Date.now();
        console.log(`[Recorder] 🕒 Video sync clock started.`);

        await page.waitForTimeout(1000);

        // Inject overlays
        await injectOverlays(page);
        console.log(`[Recorder] ✅ Overlays injected (cursor, subtitle, transition)`);

        // Position cursor at center initially
        await moveCursorTo(page, 640, 360);
        await page.waitForTimeout(500);
        totalDuration += 2;

        // Execute each action
        for (const action of actions) {
            console.log(`[Recorder] Action: ${action.type} — ${action.description}`);

            // Capture sync marker if present
            if (action.syncMarker) {
                const elapsed = Date.now() - videoStartTime;
                markers[action.syncMarker] = elapsed;
                console.log(`   [Sync] Marker "${action.syncMarker}" captured at ${elapsed}ms`);
            }

            switch (action.type) {
                case 'click': {
                    if (action.selector) {
                        const center = await getElementCenter(page, action.selector);
                        if (center) {
                            // Move cursor to element (visible animation)
                            await moveCursorTo(page, center.x, center.y);
                            await page.waitForTimeout(400);

                            // Show ripple + click
                            await showClickRipple(page, center.x, center.y);
                            await page.click(action.selector);
                            await page.waitForTimeout(1200);
                            totalDuration += 2;
                        } else {
                            console.log(`[Recorder] ⚠️ Selector not found: ${action.selector}`);
                            await page.waitForTimeout(1000);
                            totalDuration += 1;
                        }
                    }
                    break;
                }

                case 'scroll': {
                    const scrollDuration = action.duration || 2000;
                    const startTime = Date.now();
                    
                    // Get total height
                    const { totalHeight, viewportHeight } = await page.evaluate(() => ({
                        totalHeight: document.body.scrollHeight,
                        viewportHeight: window.innerHeight
                    }));

                    const maxScroll = totalHeight - viewportHeight;
                    
                    // Move cursor to a neutral "watching" position
                    await moveCursorTo(page, 640, 400);

                    // Loop for smooth proportional scroll
                    while (Date.now() - startTime < scrollDuration) {
                        const elapsed = Date.now() - startTime;
                        const progress = elapsed / scrollDuration;
                        const currentScroll = Math.round(maxScroll * progress);
                        
                        await page.evaluate((top) => window.scrollTo(0, top), currentScroll);
                        
                        // Add some jiggle during scroll if wanted
                        if (action.motion === 'jiggle') {
                            const offset = Math.sin(elapsed / 150) * 15;
                            await setCursorPos(page, Math.round(640 + offset), 400);
                        }
                        
                        await page.waitForTimeout(30);
                    }
                    totalDuration += scrollDuration / 1000;
                    break;
                }

                case 'wait': {
                    const waitDuration = action.duration || 2000;
                    if (action.selector && action.motion) {
                        const center = await getElementCenter(page, action.selector);
                        if (center) {
                            await moveCursorTo(page, center.x, center.y);
                            if (action.motion === 'jiggle') {
                                await jiggleMouse(page, center.x, center.y, waitDuration);
                            } else if (action.motion === 'circle') {
                                await circleMouse(page, center.x, center.y, waitDuration);
                            }
                        } else {
                            await page.waitForTimeout(waitDuration);
                        }
                    } else {
                        await page.waitForTimeout(waitDuration);
                    }
                    totalDuration += waitDuration / 1000;
                    break;
                }

                case 'navigate': {
                    if (action.value) {
                        // Flash transition
                        await flashTransition(page);
                        await page.goto(action.value, { waitUntil: 'networkidle', timeout: 30000 });
                        await page.waitForTimeout(500);

                        // Re-inject overlays (new page = fresh DOM)
                        await injectOverlays(page);
                        await moveCursorTo(page, 640, 360);
                        await page.waitForTimeout(1000);
                        totalDuration += 3;
                    }
                    break;
                }

                case 'type': {
                    if (action.selector && action.value) {
                        const center = await getElementCenter(page, action.selector);
                        if (center) {
                            await moveCursorTo(page, center.x, center.y);
                            await page.waitForTimeout(300);
                            await showClickRipple(page, center.x, center.y);
                        }
                        await page.waitForSelector(action.selector, { timeout: 5000 }).catch(() => null);
                        await page.fill(action.selector, '');
                        await page.type(action.selector, action.value, { delay: 50 });
                        await page.waitForTimeout(1000);
                        totalDuration += action.value.length * 0.05 + 1.5;
                    }
                    break;
                }

                case 'subtitle': {
                    // Show subtitle text
                    const text = action.value || action.description;
                    await setSubtitle(page, text);
                    if (action.duration) {
                        await page.waitForTimeout(action.duration);
                        totalDuration += action.duration / 1000;
                    }
                    break;
                }

                case 'mouse-move': {
                    if (action.selector) {
                        const center = await getElementCenter(page, action.selector);
                        if (center) {
                            await moveCursorTo(page, center.x, center.y, action.duration || 500);
                        }
                    }
                    break;
                }
            }
        }

        // Clear subtitle and let final state settle
        await setSubtitle(page, '');
        await page.waitForTimeout(2000);
        totalDuration = (Date.now() - videoStartTime) / 1000;

    } catch (error) {
        console.error(`[Recorder] Error during recording:`, error);
    }

    // Close context to finalize video file
    await context.close();

    // Get the saved video path
    const videoFiles = fs.readdirSync(videoDir).filter(f => f.endsWith('.webm'));
    const latestVideo = videoFiles.sort().pop();

    let finalVideoPath = '';
    if (latestVideo) {
        const sourcePath = path.join(videoDir, latestVideo);
        finalVideoPath = path.join(outputDir, `${filename}.webm`);
        fs.renameSync(sourcePath, finalVideoPath);
        console.log(`[Recorder] Video saved: ${finalVideoPath}`);
    }

    await browser.close();

    return {
        videoPath: finalVideoPath,
        duration: Math.round(totalDuration),
        actions,
        markers,
    };
}
