import { chromium, Page } from 'playwright';
import { applySession } from '../utils/session.js';
import { analyzeImage } from '../utils/gemini.js';
import { extractInteractiveElements, ScannedElement } from '../utils/dom_scanner.js';
import { logger } from '../utils/logger.js';
import * as path from 'path';
import * as fs from 'fs';
import { execSync } from 'child_process';
import { browserRegistry } from '../utils/browser_registry.js';
import { jobKills } from '../server.js';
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

// Global Map for human-in-the-loop answers (isolates users by Job ID)
export const jobAnswerResolvers = new Map<string, (answer: string) => void>();

// Expose a way to resolve it from the Express route
export const resolveSceneAnswer = (jobId: string, answer: string) => {
    const resolver = jobAnswerResolvers.get(jobId);
    if (resolver) {
        resolver(answer);
        jobAnswerResolvers.delete(jobId);
        return true;
    }
    return false;
};

export interface ScenePlan {
    sceneIndex: number;
    narration: string;
    actions: SceneAction[];
    previewScreenshot: string;  // thumbnail for the card grid
    previewVideo: string;       // video clip URL for popup preview
    pageUrl: string;
    duration: number;
}

export interface SceneAction {
    type: 'click' | 'type' | 'scroll' | 'wait' | 'mouse-move';
    selector?: string;
    value?: string;
    duration?: number;
    description: string;
}

interface SceneBuilderOptions {
    scenePrompt: string;
    domain: string;
    startUrl: string;
    maxScenes: number;
    headless: boolean;
    analyses?: any[];
    specificUrls?: string[];
    onScene: (scene: ScenePlan) => void;
    onStatus: (msg: string, progress: number) => void;
    onLog: (msg: string) => void;
    onQuestion?: (text: string, options: string[]) => void;
    jobId: string;
}

/**
 * Scene Builder: Uses Gemini + live DOM to dynamically build and RECORD scenes.
 * 
 * KEY DESIGN: Uses ONE continuous video recording across all scenes so that
 * state (open modals, filled forms, navigation) carries between scenes.
 * After recording, the single video is split into per-scene clips using ffmpeg.
 */
export async function buildScenes(options: SceneBuilderOptions): Promise<ScenePlan[]> {
    const { scenePrompt, domain, startUrl, maxScenes, headless, analyses, onScene, onStatus, onLog, onQuestion, jobId } = options;
    
    // Unique output directory for this specific job execution
    const outputDir = path.join(process.cwd(), 'output', `${domain}_${jobId}`);
    const videoDir = path.join(outputDir, 'scene_videos');
    fs.mkdirSync(videoDir, { recursive: true });

    // Build context from existing analyses (L1/L2)
    let contextSummary = 'No prior analysis available.';
    if (analyses && analyses.length > 0) {
        contextSummary = analyses.map((a: any, i: number) => 
            `Page ${i + 1}: ${a.page?.url || 'unknown'}\n  Purpose: ${a.purpose || 'unknown'}\n  Elements: ${(a.interactiveElements || []).map((el: any) => `[${el.type}] ${el.label}`).join(', ')}`
        ).join('\n\n');
    }

    if (options.specificUrls && options.specificUrls.length > 0) {
        contextSummary += `\n\nUSER SELECTED FOCUS PAGES:\n${options.specificUrls.join('\n')}\n(The user explicitly wants the AI to interact with these pages for the video scenes.)`;
    }

    const browser = await chromium.launch({ headless });
    browserRegistry.registerBrowser(jobId, browser);
    
    // ONE context with video recording — state carries between all scenes
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        recordVideo: {
            dir: videoDir,
            size: { width: 1280, height: 720 },
        },
    });
    browserRegistry.registerContext(jobId, context);
    if (domain) await applySession(context, domain);
    const page = await context.newPage();

    const scenes: ScenePlan[] = [];
    // Track timestamps for splitting the video later
    const sceneTimestamps: { startMs: number; endMs: number }[] = [];
    const recordingStartTime = Date.now();

    try {
        onStatus('Navigating to start URL...', 5);
        await page.goto(startUrl, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {
            return page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
        });
        await page.waitForTimeout(2000);

        // Inject overlays with persistence
        await setupRecordingOverlays(page);
        console.log(`[Recorder] ✅ Overlays setup (cursor auto-persistence enabled)`);

        let sceneIdx = 0;
        while (sceneIdx < maxScenes) {
            if (jobKills.get(jobId)) {
                onLog(`🛑 Job ${jobId} canceled. Aborting scene build.`);
                break;
            }
            onStatus(`Building scene ${sceneIdx + 1}/${maxScenes}...`, 10 + (sceneIdx / maxScenes) * 70);

            // Mark scene start time
            const sceneStartMs = Date.now() - recordingStartTime;

            // 1. Extract live DOM (same page, state carries from previous scene!)
            const elements = await extractInteractiveElements(page);
            onLog(`Scene ${sceneIdx + 1}: ${elements.length} elements on ${page.url()}`);

            // 2. Screenshot for Gemini context
            const contextSS = path.join(outputDir, `scene_ctx_${sceneIdx}_${Date.now()}.png`);
            await page.screenshot({ path: contextSS, fullPage: false }); // Optimizes token size

            // 3. Ask Gemini to plan actions OR ask a question
            const geminiPrompt = buildScenePrompt(
                scenePrompt, sceneIdx, maxScenes, elements, contextSummary, page.url(),
                scenes.map(s => s.narration)
            );

            let plan: { narration?: string; actions?: SceneAction[]; done?: boolean, question?: string, options?: string[] };
            try {
                const response = await analyzeImage(contextSS, geminiPrompt);
                const cleanJson = response.replace(/```json\n?/, '').replace(/\n?```/, '').trim();
                plan = JSON.parse(cleanJson);
            } catch (err: any) {
                onLog(`⚠️ Gemini failed, retrying: ${err.message}`);
                await page.waitForTimeout(3000);
                try {
                    const response = await analyzeImage(contextSS, geminiPrompt);
                    const cleanJson = response.replace(/```json\n?/, '').replace(/\n?```/, '').trim();
                    plan = JSON.parse(cleanJson);
                } catch (retryErr: any) {
                    onLog(`❌ Scene ${sceneIdx + 1} skipped: ${retryErr.message}`);
                    sceneIdx++;
                    continue;
                }
            }

            // HUMAN-IN-THE-LOOP CHECK
            if (plan.question) {
                if (onQuestion) {
                    onQuestion(plan.question, plan.options || []);
                    onStatus('Paused: Waiting for user input...', 50);
                    onLog(`🤖 AI asked: "${plan.question}"`);
                    
                    const answer = await new Promise<string>(resolve => {
                        jobAnswerResolvers.set(jobId, resolve);
                    });
                    
                    onLog(`👤 User answered: "${answer}"`);
                    // Append answer to context so the retry knows what to do
                    contextSummary += `\n\nAI Question: ${plan.question}\nUser Answer: ${answer}`;
                    // Retry building this exact same scene index
                    continue; 
                } else {
                    onLog(`⚠️ AI asked a question but UI handler missing. Falling back.`);
                }
            }

            if (plan.done) {
                onLog(`✅ Story complete at scene ${sceneIdx + 1}`);
                break;
            }

            if (!plan.actions || !plan.narration) {
                 onLog(`❌ Invalid plan received. Retrying.`);
                 continue;
            }

            onLog(`Scene ${sceneIdx + 1}: "${plan.narration}"`);
            onLog(`  Actions: ${plan.actions.map(a => `${a.type}(${actionText(a)})`).join(' → ')}`);

            // 4. Execute actions on the SAME page (being recorded!)
            for (const action of plan.actions) {
                try {
                    await executeSceneAction(page, action);
                } catch (err: any) {
                    onLog(`⚠️ Action failed: ${action.description} — ${err.message}`);
                }
            }

            // 5. Let page settle, take thumbnail
            await page.waitForTimeout(2000);
            await page.waitForLoadState('networkidle').catch(() => {});

            const thumbPath = path.join(outputDir, `scene_thumb_${sceneIdx}_${Date.now()}.png`);
            await page.screenshot({ path: thumbPath, fullPage: false });

            // Mark scene end time
            const sceneEndMs = Date.now() - recordingStartTime;
            sceneTimestamps.push({ startMs: sceneStartMs, endMs: sceneEndMs });

            const scene: ScenePlan = {
                sceneIndex: sceneIdx,
                narration: plan.narration,
                actions: plan.actions,
                previewScreenshot: `/output/${domain}_${jobId}/${path.basename(thumbPath)}`,
                previewVideo: '',  // will be filled after splitting
                pageUrl: page.url(),
                duration: Math.round((sceneEndMs - sceneStartMs) / 1000),
            };

            scenes.push(scene);
            onScene(scene);
            onLog(`✅ Scene ${sceneIdx + 1} recorded (${scene.duration}s)`);
            sceneIdx++;
        }

        onStatus('Finalizing recording...', 85);
    } catch (error: any) {
        logger.error('SceneBuilder', 'Fatal error', { error: error.message });
        onLog(`❌ Scene Builder error: ${error.message}`);
    }

    // Capture video path BEFORE closing
    const videoPath = await page.video()?.path();

    // Close context and browser via registry to finalize
    await browserRegistry.closeJob(jobId);

    // Split the single recording into per-scene clips
    if (videoPath && fs.existsSync(videoPath) && scenes.length > 0) {
        onStatus('Splitting video into scene clips...', 90);
        onLog(`📽️ Splitting ${path.basename(videoPath)} into ${scenes.length} clips...`);

        for (let i = 0; i < scenes.length; i++) {
            const ts = sceneTimestamps[i];
            if (!ts) continue;

            const startSec = (ts.startMs / 1000).toFixed(3);
            const durationSec = ((ts.endMs - ts.startMs) / 1000).toFixed(3);
            const clipName = `scene_clip_${i}_${Date.now()}.mp4`;
            const clipPath = path.join(outputDir, clipName);

            try {
                execSync(
                    `ffmpeg -i "${videoPath}" -ss ${startSec} -t ${durationSec} -c:v libx264 -preset fast -crf 23 -y "${clipPath}"`,
                    { stdio: 'pipe' }
                );
                scenes[i].previewVideo = `/output/${domain}_${jobId}/${clipName}`;
                onLog(`✅ Clip ${i + 1}: ${clipName} (${durationSec}s)`);
            } catch (err: any) {
                onLog(`⚠️ Clip ${i + 1} split failed: ${err.message}`);
                // Fallback: use the full video for this scene
                const fullVideoName = path.basename(videoPath);
                const fullVideoDest = path.join(outputDir, fullVideoName);
                if (!fs.existsSync(fullVideoDest) && fs.existsSync(videoPath)) {
                    fs.copyFileSync(videoPath, fullVideoDest);
                }
                scenes[i].previewVideo = `/output/${domain}_${jobId}/${fullVideoName}`;
            }
        }

        // Notify updated scenes with video URLs
        for (const scene of scenes) {
            onScene(scene);
        }
    }

    onStatus('Scene building complete!', 95);
    return scenes;
}

function buildScenePrompt(
    userPrompt: string,
    sceneIndex: number,
    maxScenes: number,
    elements: ScannedElement[],
    contextSummary: string,
    currentUrl: string,
    previousNarrations: string[] = [],
): string {
    const prevContext = previousNarrations.length > 0
        ? `\nPREVIOUS SCENES (do NOT repeat these):\n${previousNarrations.map((n, i) => `  Scene ${i + 1}: "${n}"`).join('\n')}`
        : '';

    return `You are a Scene Builder AI for an explainer video. Plan the NEXT scene's UI interactions.

USER'S VIDEO PROMPT:
"${userPrompt}"

SCENE: ${sceneIndex + 1} of ${maxScenes} max

CURRENT PAGE: ${currentUrl}
${prevContext}

KNOWN APP CONTEXT:
${contextSummary}

LIVE INTERACTIVE ELEMENTS ON THIS PAGE:
${elements.map(el => `  ${el.id}: [${el.type}] "${el.label}" (selector: ${el.selector})`).join('\n')}

YOUR JOB:
1. Based on the prompt, decide the NEXT logical step to demonstrate.
2. If you know what to do: Write a SHORT narration (max 25 words) and list 1-4 specific actions using ONLY selectors from the list above.
3. If you lack critical information (e.g. which plan to select) OR if you are confused by the UI:
   - Output a "question" asking the user for help.
   - Provide "options" (2-4 likely multiple choice answers, e.g. ["Basic", "Pro", "Enterprise"]) to make it easy for them.
4. 🛑 SECURITY & LOGIN: 
   - NEVER ask for a user's password. 
   - If you see a login screen or a "Save Password" prompt, ASK THE USER to perform the action manually in the browser.
   - Use a question like: "I've hit a login screen. Please log in so I can continue." with options like ["I've logged in", "Skip this scene"].
5. IMPORTANT: The page state carries from the previous scene — if a popup is open, it's still open. Work with the CURRENT visible state.
6. If the user's video prompt request is fully demonstrated, set "done": true.

${sceneIndex === 0 ? 'This is the FIRST scene — start with an engaging intro action.' : ''}
${sceneIndex === maxScenes - 1 ? 'This is the LAST scene — wrap up the demonstration.' : ''}

Respond in valid JSON only. Choose ONE of these two formats:

FORMAT A (Action):
{
  "narration": "Short narration for this scene",
  "actions": [
    { "type": "click", "selector": "exact selector from list", "description": "why", "duration": 1000 },
    { "type": "type", "selector": "exact selector", "value": "text to type", "description": "why" }
  ],
  "done": false
}

FORMAT B (Question/Help needed):
{
  "question": "Which plan should I select to demonstrate the upgrade flow?",
  "options": ["Basic", "Pro", "Enterprise"]
}

RULES:
- For "type" actions, provide realistic demo values from the user's prompt (or ask a question if unknown).
- Copy selectors EXACTLY from the elements list.
- Keep actions natural — every action advances the story.
- Do NOT repeat actions from previous scenes.
- If the desired result is already visible, set "done": true.`;
}

// Helper for log clarity
function actionText(a: SceneAction) {
    if (a.type === 'type') return `"${a.value}" -> ${a.selector}`;
    return a.selector || 'page';
}

async function executeSceneAction(page: Page, action: SceneAction): Promise<void> {
    switch (action.type) {
        case 'click': {
            if (!action.selector) break;
            try {
                // Wait for element
                const el = await page.waitForSelector(action.selector, { state: 'visible', timeout: 5000 });
                if (el) {
                    await el.scrollIntoViewIfNeeded();
                    await page.waitForTimeout(500);

                    // Get center and move smoothly (duration 1000ms for slow motion)
                    const box = await el.boundingBox();
                    if (box) {
                        const cx = box.x + box.width / 2;
                        const cy = box.y + box.height / 2;
                        await moveCursorTo(page, cx, cy, 1000);
                        await page.waitForTimeout(400);
                        await showClickRipple(page, cx, cy);
                    }
                    
                    await page.click(action.selector, { timeout: 3000 });
                }
            } catch {
                await page.evaluate((sel: string) => {
                    const elem = document.querySelector(sel) as HTMLElement;
                    if (elem) elem.click();
                }, action.selector).catch(() => {});
            }
            await page.waitForTimeout(action.duration || 1500);
            break;
        }
        case 'type': {
            if (!action.selector || !action.value) break;
            try {
                const el = await page.waitForSelector(action.selector, { timeout: 5000 });
                if (el) {
                    await el.scrollIntoViewIfNeeded();
                    await page.waitForTimeout(500);
                    
                    const box = await el.boundingBox();
                    if (box) {
                        const cx = box.x + box.width / 2;
                        const cy = box.y + box.height / 2;
                        await moveCursorTo(page, cx, cy, 1000);
                        await page.waitForTimeout(300);
                        await showClickRipple(page, cx, cy);
                    }
                }
                await page.fill(action.selector, '');
                await page.type(action.selector, action.value, { delay: 60 });
            } catch {}
            await page.waitForTimeout(action.duration || 1000);
            break;
        }
        case 'scroll': {
            const duration = action.duration || 2500;
            // Move mouse to a neutral observing position
            await moveCursorTo(page, 640, 450, 800);
            
            await page.evaluate(() => {
                window.scrollBy({ top: window.innerHeight * 0.6, behavior: 'smooth' });
            });
            await page.waitForTimeout(duration);
            break;
        }
        case 'wait': {
            const waitTime = action.duration || 2000;
            if (action.selector) {
                const el = await page.locator(action.selector).first();
                const box = await el.boundingBox();
                if (box) {
                    const cx = box.x + box.width / 2;
                    const cy = box.y + box.height / 2;
                    await moveCursorTo(page, cx, cy, 1000);
                    // Add a little jiggle to make it feel "active"
                    await jiggleMouse(page, cx, cy, Math.min(waitTime, 1500));
                }
            }
            await page.waitForTimeout(waitTime);
            break;
        }
        case 'mouse-move': {
            if (!action.selector) break;
            try {
                const el = await page.waitForSelector(action.selector, { timeout: 3000 });
                if (el) {
                    const box = await el.boundingBox();
                    if (box) {
                        await moveCursorTo(page, box.x + box.width / 2, box.y + box.height / 2, action.duration || 1200);
                    }
                }
            } catch {}
            await page.waitForTimeout(action.duration || 500);
            break;
        }
    }
}
