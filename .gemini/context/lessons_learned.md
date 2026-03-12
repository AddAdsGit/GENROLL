# 🧠 Lessons Learned & Pattern Analysis

This file tracks architectural decisions, recurring bugs, and "gotchas" to improve my performance over time.

## 🐞 Bug Patterns & Fixes

### Video only 10 seconds (truncated)
- **Root Cause**: Server hardcoded only 3 recording actions (~6s total).
- **Fix**: Generate smart recording actions dynamically from analyses. Each page gets navigate→wait→scroll→pause (~9s per page).
- **File**: `genroll/server.ts`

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

### Headless toggle doesn't take effect mid-scrape
- **Root Cause**: The toggle changes a React state variable, but the browser instance is already launched. Toggling only affects NEW browser instances.
- **Fix**: This is by design — you can't change a running browser from headed to headless. Added tooltip: "takes effect on NEXT discover/record".
- **Learning**: UX should communicate constraints, not hide them.

## 🛣 Chosen Paths vs. Alternatives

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

### Project Structure
- **Decision**: Modular context files in `.gemini/context/`.
- **Reasoning**: Optimizes token usage by distributing context.

### Hackathon Strategy
- **Decision**: Focus on "Laser" (one core loop) instead of "Swiss Army Knife".
- **Decision**: Product Roadmap V1 (Explainer Engine) → V2 (Avatar Content Machine).

### SSE Progress
- **Decision**: Use Server-Sent Events for real-time progress.
- **Reasoning**: Simpler than WebSocket, instant feedback to user.

## 💡 Key Constraints
- **Agent Environment**: macOS.
- **Ports**: 3001 (API), 5173 (frontend) — locked, never change.
- **Mandatory**: Must deploy to Google Cloud. Must use Gemini API.
- **Submission**: Need demo video (4 min max), architecture diagram, code on GitHub.
