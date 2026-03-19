import { chromium, Page, BrowserContext } from 'playwright';
import { createPage } from '../utils/browser.js';
import { browserRegistry } from '../utils/browser_registry.js';
import { injectSession } from '../utils/session.js';
import * as path from 'path';
import * as fs from 'fs';
import { 
    setupRecordingOverlays, 
    moveCursorTo, 
    setCursorPos, 
    showClickRipple, 
    setSubtitle, 
    flashTransition, 
    jiggleMouse, 
    circleMouse 
} from '../utils/visuals.js';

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
    actionMarkers: Array<{ actionIndex: number; start: number; end: number }>; // exact timestamps for each action
}

/**
 * Get the bounding box center of a CSS selector, with fallback.
 * Improved: Longer timeout and pre-emptive scroll check.
 */
async function getElementCenter(page: Page, selector: string): Promise<{ x: number; y: number } | null> {
    try {
        // Wait for element to be attached and visible
        const el = await page.waitForSelector(selector, { state: 'visible', timeout: 5000 });
        if (!el) return null;
        
        // Ensure it's in view
        await el.scrollIntoViewIfNeeded().catch(() => {});
        
        const box = await el.boundingBox();
        if (!box) return null;
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    } catch (e) {
        console.warn(`[Recorder] ⚠️ getElementCenter failed for ${selector}:`, (e as Error).message);
        return null;
    }
}

export async function recordInteractions(
    url: string, 
    actions: RecordingAction[], 
    outputDir: string, 
    filename: string = 'recording',
    domain?: string,
    jobId?: string
): Promise<RecordingResult> {
    // Ensure output dir exists
    fs.mkdirSync(outputDir, { recursive: true });

    const videoDir = path.join(outputDir, 'videos');
    fs.mkdirSync(videoDir, { recursive: true });

    // Launch browser with video recording enabled
    const { context, page } = await createPage(domain, true, jobId);

    let totalDuration = 0;
    const markers: Record<string, number> = {};
    const actionMarkers: Array<{ actionIndex: number; start: number; end: number }> = [];
    let videoStartTime = 0;

    try {
        // Robust Login / Auth injection
        if (domain) {
            await injectSession(context, domain);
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

        // Inject overlays with persistence
        await setupRecordingOverlays(page);
        console.log(`[Recorder] ✅ Overlays setup (cursor auto-persistence enabled)`);

        // Position cursor at center initially
        await moveCursorTo(page, 640, 360);
        await page.waitForTimeout(500);
        totalDuration += 2;

        // Execute each action


        for (let i = 0; i < actions.length; i++) {
            const action = actions[i];
            const actionStart = Date.now() - videoStartTime;
            console.log(`[Recorder] Action ${i}: ${action.type} — ${action.description} (Start: ${actionStart}ms)`);

            // Capture sync marker if present
            if (action.syncMarker) {
                markers[action.syncMarker] = actionStart;
                console.log(`   [Sync] Marker "${action.syncMarker}" captured at ${actionStart}ms`);
            }

            switch (action.type) {
                case 'click': {
                    if (action.selector) {
                        // Smart Recovery: Try to find the element, if not found, scroll a bit
                        let center = await getElementCenter(page, action.selector);
                        if (!center) {
                            console.log(`[Recorder] 🔍 Selector not found, attempting recovery scroll: ${action.selector}`);
                            await page.evaluate(() => window.scrollBy(0, 300));
                            await page.waitForTimeout(1000);
                            center = await getElementCenter(page, action.selector);
                            if (!center) {
                                await page.evaluate(() => window.scrollBy(0, -600));
                                await page.waitForTimeout(1000);
                                center = await getElementCenter(page, action.selector);
                            }
                        }

                        if (center) {
                            // ENSURE VISIBILITY: Scroll element to center of viewport
                            await page.locator(action.selector).scrollIntoViewIfNeeded().catch(() => {});
                            await page.waitForTimeout(500);
                            
                            // Re-get center after scroll
                            const finalCenter = await getElementCenter(page, action.selector) || center;

                            // Move cursor to element
                            await moveCursorTo(page, finalCenter.x, finalCenter.y);
                            await page.waitForTimeout(400);

                            // Show ripple + click
                            await showClickRipple(page, finalCenter.x, finalCenter.y);
                            await page.click(action.selector);
                            
                            // Stabilization wait
                            await page.waitForTimeout(1500); 
                            totalDuration += 2.0;
                        } else {
                            console.log(`[Recorder] ❌ Selector still not found after recovery: ${action.selector}`);
                            await page.waitForTimeout(1000);
                        }
                    }
                    break;
                }

                case 'scroll': {
                    const scrollDuration = action.duration || 2000;
                    const scrollStart = Date.now();
                    
                    // Get total height
                    const { totalHeight, viewportHeight } = await page.evaluate(() => ({
                        totalHeight: document.body.scrollHeight,
                        viewportHeight: window.innerHeight
                    }));

                    const maxScroll = totalHeight - viewportHeight;
                    
                    // Move cursor to a neutral "watching" position
                    await moveCursorTo(page, 640, 400);

                    // Loop for smooth proportional scroll
                    while (Date.now() - scrollStart < scrollDuration) {
                        const elapsed = Date.now() - scrollStart;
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
                    break;
                }

                case 'navigate': {
                    if (action.value) {
                        // Flash transition
                        await flashTransition(page);
                        await page.goto(action.value, { waitUntil: 'networkidle', timeout: 30000 });
                        await page.waitForTimeout(1000);

                        // Re-inject overlays (new page = fresh DOM)
                        await setupRecordingOverlays(page);
                        await moveCursorTo(page, 640, 360);
                        await page.waitForTimeout(1000);
                    }
                    break;
                }

                case 'type': {
                    if (action.selector && action.value) {
                        let center = await getElementCenter(page, action.selector);
                        if (!center) {
                            await page.evaluate(() => window.scrollBy(0, 300));
                            await page.waitForTimeout(1000);
                            center = await getElementCenter(page, action.selector);
                        }

                        if (center) {
                            await page.locator(action.selector).scrollIntoViewIfNeeded().catch(() => {});
                            await page.waitForTimeout(500);
                            const finalCenter = await getElementCenter(page, action.selector) || center;

                            await moveCursorTo(page, finalCenter.x, finalCenter.y);
                            await page.waitForTimeout(300);
                            await showClickRipple(page, finalCenter.x, finalCenter.y);
                        }
                        
                        await page.waitForSelector(action.selector, { timeout: 5000 }).catch(() => null);
                        await page.fill(action.selector, '');
                        await page.type(action.selector, action.value, { delay: 50 });
                        await page.waitForTimeout(1500);
                    }
                    break;
                }

                case 'subtitle': {
                    // Show subtitle text
                    const text = action.value || action.description;
                    await setSubtitle(page, text);
                    if (action.duration) {
                        await page.waitForTimeout(action.duration);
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
            
            const actionEnd = Date.now() - videoStartTime;
            actionMarkers.push({ actionIndex: i, start: actionStart, end: actionEnd });
            console.log(`   [Action] Marker stored: ${actionStart}ms - ${actionEnd}ms`);
        }

        // Clear subtitle and let final state settle
        await setSubtitle(page, '');
        await page.waitForTimeout(2000);
        totalDuration = (Date.now() - videoStartTime) / 1000;

    } catch (error) {
        console.error(`[Recorder] Error during recording:`, error);
    }

    // Close context and browser via registry to finalize video file
    if (jobId) {
        await browserRegistry.closeJob(jobId);
    } else {
        await context.close();
    }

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

    // browser is handled by browserRegistry or createPage cleanup

    return {
        videoPath: finalVideoPath,
        duration: Math.round(totalDuration),
        actions,
        markers,
        actionMarkers,
    };
}
