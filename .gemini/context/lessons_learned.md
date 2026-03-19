# 🧠 Lessons Learned & Pattern Analysis

This file tracks architectural decisions, recurring bugs, and "gotchas" to improve my performance over time.

## 🐞 Bug Patterns & Fixes

### GCP SDK gRPC Local Hangups (Mac)
- **Root Cause**: `@google-cloud/text-to-speech` SDK hangs for 5-10 minutes on local macOS development due to underlying gRPC networking issues.
- **Fix**: Replaced SDK with direct HTTP REST `fetch` calls using `google-auth-library` to acquire Bearer tokens. Solved the 10-minute TTS generating freeze.
- **File**: `gcp_utils.ts`

### FFmpeg Non-blocking Media Processing
- **Root Cause**: Long-running `execSync` for FFmpeg/probe blocked the single-threaded Node event loop, causing the Express server to freeze for other users or concurrent SSE events.
- **Fix**: Replaced all `execSync` media commands with `execAsync` (`util.promisify`).
- **File**: `server.ts`

### Multi-User Concurrency (Cloud Run Isolation)
- **Root Cause**: Saving files to `/output/{domain}/` and using global memory variables meant multiple users requesting videos for the same domain would overwrite files and bleed state into each other.
- **Fix**: Implemented strict UUID `jobId` isolation (`/output/{domain}_{jobId}`). Handled legacy fallback natively for old sessions.
- **Files**: `server.ts`, `scene_builder.ts`, `App.tsx`

### Infinite Frontend Loading Spinner Ghosting
- **Root Cause**: When the backend threw an error (e.g. 400 Bad Request if URL was invalid), the `fetch` stream exited and called `setGenerating(false)`, which hid the floating error bar, leaving the user permanently trapped staring at the fallback video loader.
- **Fix**: Reworked `App.tsx` step 3 renderer to explicitly catch and preserve `videoError`, showing a massive red error card with a retry button.
- **File**: `App.tsx`

### React Video Player "Black Screen" Cache & Codec Issue
- **Root Cause 1**: FFmpeg `libx264` retained the lossless `yuv444p` profile from raw screen recordings, which Chrome/Safari natively reject (showing a black/grey 0:00 player).
- **Fix 1**: Forced `-pix_fmt yuv420p` and `-profile:v main -movflags +faststart` during video re-encoding to guarantee web-safe files.
- **Root Cause 2**: Even after the backend fix, the browser persistently loaded the old `yuv444p` file from disk cache since the URL filename was identical.
- **Fix 2**: Appended a cache-busting timestamp to the React video player `src={\`${API_BASE}${videoUrl}?t=${Date.now()}\`}`.
- **File**: `App.tsx`, `server.ts`

### Video only 10 seconds (truncated)
- **Root Cause**: Server hardcoded only 3 recording actions (~6s total).
- **Fix**: Generate smart recording actions dynamically from analyses. Each page gets navigate→wait→scroll→pause (~9s per page).
- **File**: `genroll/server.ts`

### Scene Continuity (Popups disappear between scenes)
- **Root Cause**: Creating a fresh Playwright browser context per scene wiped out active page state (open modals, filled forms, current URL).
- **Fix**: Use ONE continuous Playwright context with `recordVideo` turned on for all scenes. After the flow is complete, use ffmpeg to split the single large `.webm` into per-scene clips based on recorded timestamps. The AI also needs a memory of `previousNarrations` so it doesn't repeat actions on the persistent page.
- **File**: `scene_builder.ts`

### SSE React State Duplicates
- **Root Cause**: An append-only state transition `setScenes(p => [...p, new])` will duplicate data if the backend re-emits the same object (e.g. notifying the UI that a video URL has been added to an existing scene).
- **Fix**: Use "Upsert" logic (`findIndex`) tied to a unique identifier (`sceneIndex`).
- **File**: `App.tsx`

### ffmpeg Concat Crashing on Empty Paths
- **Root Cause**: When a scene building process fails or is interrupted, the frontend state might pass an empty `previewVideo` path to the compiler. Ffmpeg crashes when concatenating missing or blank paths.
- **Fix**: The compiler endpoint (`/produce-scenes`) must validate every filepath. If missing, it should fallback to scanning the output directory `fs.readdirSync` for matching scene files, or omit the video clip gracefully.
- **File**: `server.ts`

### TTS audio silent
- **Root Cause**: Gemini TTS API rate limits (429 errors) with free-tier key.
- **Mitigation**: Code has fallback to silent segments. Fix requires billing-enabled API key.

### Audio-video out of sync
- **Root Cause**: Video was recorded with *estimated* durations (e.g., 12s per page), but actual TTS audio duration varied (e.g., 8.7s). The `-shortest` ffmpeg flag just truncated, it didn't align segments.
- **Fix**: **Narrate FIRST**, use `ffprobe` to get exact audio duration, then record video timed to those exact durations. Pipeline reorder: Script → Narrate → Record → Compile.
- **Files**: `narrator.ts` (added `probeAudioDuration`), `server.ts` (reordered pipeline)

### Dashboard pages not captured after login
- **Root Cause 1**: `screenshotAllPages` called `createPage()` WITHOUT domain → no session cookies applied.
- **Root Cause 2**: Stale `.session.json` on disk from a failed login caused `hasSession()` to return `true`, skipping login detection entirely.
- **Fix 1**: Pass `domain` to `screenshotAllPages` → `createPage(domain)` → cookies applied.
- **Fix 2**: Always check page (even with session). If login still detected with session → session is stale → auto-clear and re-prompt login.
- **Files**: `screenshotter.ts`, `server.ts`

### CSS cursor teleportation
- **Root Cause**: CSS `transition` on cursor position made it "slide" but looked robotic.
- **Fix**: Removed CSS transition. Added JS-stepped movement with 10-13 steps, ease-in-out quadratic easing, and ±2px random wobble for human feel.
- **File**: `recorder.ts`

### Video recorder lands on login page (not dashboard)
- **Root Cause**: `recorder.ts` creates its own `chromium.launch()` directly — never uses session cookies. So navigating to dashboard URLs redirects to login.
- **Fix**: Added `domain` param to `recordInteractions()`, imported `applySession()`, and apply session cookies to the recorder's browser context.
- **Files**: `recorder.ts`, `server.ts`

### Global CSS inheritance breaks "Light Mode" parity
- **Root Cause**: `index.css` had `color-scheme: dark` and `#030305` background hardcoded. This caused browser-level overrides (grey input backgrounds, forced white text) even when `App.css` tried to set light styles.
- **Fix**: Updated `index.css` to `color-scheme: light` and default slate colors to match the premium "white paper" aesthetic.
- **Files**: `index.css`

### Sitemap scraper finds "Forgot Password" but not "Dashboard"
- **Root Cause**: Fast sitemap extractor (`/api/sitemap`) didn't check for auth walls. It would scrape the login page's links instead of asking for credentials.
- **Fix**: Added Step 0 (Login Check) to `/api/sitemap` to match `/api/discover-stream`. Frontend now handles `401 auth_required` consistently across both manual and automated crawls.
- **Files**: `server.ts`, `App.tsx`

### Level 2 (Popup) Thumbnails Stay as Dashboard
- **Root Cause**: UI matched script segments to pages by `pageTitle` or `path`. Since popups often share the same title/path as the parent dashboard, the UI would "find" and display the Level 1 dashboard instead of the specific Level 2 popup screenshot.
- **Fix**: Introduced `pageId` (mapped to `screenshotPath`) in the `ScriptSegment` model. Backend now populates `pageId` during script generation, and frontend uses it for strict 1:1 matching.
- **Files**: `schemas.ts`, `scriptwriter.ts`, `server.ts`, `App.tsx`

### UI Console Lag / Bloat
- **Root Cause**: Storing thousands of logs in React state caused the sidebar to lag durante long discovery sessions.
- **Fix**: Implemented a `slice(-50)` history cap in `addLog` to keep only the most recent activity. Added a manual "CLEAR" button for user control.
- **File**: `App.tsx`

### Level 2 Context Blank Narrations
- **Root Cause**: The scriptwriter didn't know *why* the agent navigated to a Level 2 page, resulting in generic narrations like "Next, we go here."
- **Fix**: Captured `intent` and `explorationContext` during the exploration loop in `server.ts` and passed them to the `scriptwriter.ts` LLM prompt.
- **Files**: `server.ts`, `scriptwriter.ts`

### Login Strategy: Smart Auto-Detect (chosen) vs. Manual Button
- **Decision**: Auto-detect login by checking redirect, password field, and title hints.
- **Why**: Seamless UX — no extra button for public sites, automatic prompt for private sites. Demo-friendly.
- **Alternative rejected**: Manual "Login" button always visible — wastes time on public sites.

### AV Sync: Narrate-First (chosen) vs. Record-First
- **Decision**: Generate audio FIRST, then record video timed to exact audio durations.
- **Why**: Impossible for audio and video to desync when recording length = audio length.
- **Alternative rejected**: Record first with estimated timing, then narrate separately.

### Script Editor: Two-Step Flow (chosen)
- **Decision**: Generate Script → User Edits → Confirm & Generate Video.
- **Why**: Users can review and edit narration before spending time on TTS and video recording.

### Redundant Scene Duplication
- **Root Cause**: Exploration loops capture multiple screenshots of the same page state (e.g., sequence of clicks). Narrating each as a 12s scene makes the video feel repetitive and slow.
- **Fix**: Implemented `mergeSimilarAnalyses` in `scriptwriter.ts` to group consecutive identical paths/purposes into single logical segments.
- **File**: `scriptwriter.ts`

### Interaction Centering (Visual Robustness)
- **Root Cause**: Playwright's default `click()` scrolls elements to the nearest edge, which can look "cut off" in a video. 
- **Fix**: Explicitly used `scrollIntoViewIfNeeded()` in `recorder.ts` to center the target element before every interaction, ensuring maximum "wow" factor.
- **File**: `recorder.ts`

### Smart Interaction Recovery
- **Root Cause**: Recording "stuck" when selectors were temporarily missing due to dynamic loading or hidden fields.
- **Fix**: Added a "Search Scroll" recovery loop in `recorder.ts` that tries scrolling down/up to reveal elements before failing.
- **File**: `recorder.ts`

### Structured Action Generation (chosen)
- **Decision**: Instruct Gemini to output specific UI actions (CLICK, TYPE, SCROLL) in a JSON list for each script segment.
- **Why**: Allows the recorder to perform precise, grounded interactions instead of just "smoothly panning" over the page.
- **Files**: `scriptwriter.ts`, `server.ts`, `schemas.ts`

### Narrative Storytelling (chosen)
- **Decision**: Assigned `sceneRole` (INTRO, ACTION_STEP, OUTRO) to segments.
- **Why**: Creates a professional narrative arc with high-energy hooks and summarized closings.
- **File**: `scriptwriter.ts`

### Prioritizing pageId for Scene Matching (chosen)
- **Decision**: Use `pageId` (unique screenshot path) as the primary key for associating script segments with page data in the UI.
- **Why**: Handles duplicate titles and ensures Level 2 exploration popups are correctly visualized.
- **File**: `App.tsx`

### Project Structure
- **Decision**: Modular context files in `.gemini/context/`.
- **Reasoning**: Optimizes token usage by distributing context.

### Hackathon Strategy
- **Decision**: Focus on "Laser" (one core loop) instead of "Swiss Army Knife".
- **Decision**: Product Roadmap V1 (Explainer Engine) → V2 (Avatar Content Machine).

### SSE Progress
- **Decision**: Use Server-Sent Events for real-time progress.

## 💡 Key Constraints
- **Agent Environment**: macOS.
- **Ports**: 3001 (API), 5173 (frontend) — locked, never change.
- **Mandatory**: Must deploy to Google Cloud. Must use Gemini API.
- **Submission**: Need demo video (4 min max), architecture diagram, code on GitHub.
- **Grounded Vision (SoM)**: Asking an AI to guess web selectors from a raw screenshot is unreliable (hallucinations). Injecting visual "Set-of-Mark" (SoM) labels (#1, #2...) into the live DOM before screenshotting creates a 100% accurate mapping for agent actions.
