# 📍 Active State

## 🎯 Current Focus
> [!IMPORTANT]
> **User Test Bug Fixes — all 5 bugs fixed.** Orchestrator workflow system created.
> Next: **restart server to apply fixes**, re-test login + video gen flow, then **Phase 4 — GCP Deployment + Submission.**

## 🛠 Completed Phases
- [x] **Phase 1: Engine** — Crawler, Screenshotter, Analyzer (Gemini Vision)
- [x] **Phase 2: Generator** — Scriptwriter, Recorder, Narrator (TTS), Compiler (ffmpeg)
- [x] **Phase 3A: API + Frontend** — Express API (port 3001), Vite React app (port 5173)
- [x] **Phase 3B: Polish + Progress** — SSE progress streaming, Settings panel, page title fix
- [x] **Phase 3C: Visual Overlays** — Cursor, click ripple, subtitle bar, transition overlay
- [x] **Phase 3D: Manual Login Flow** — Headed browser login, session cookies (per-domain)
- [x] **Phase 3E: Precise AV Sync** — Narrate-first pipeline, ffprobe exact durations, editable script editor
- [x] **Smart Login Auto-Detect** — Discover route checks redirect/password/title → auto-opens login browser
- [x] **Stale Session Fix** — Always verify page even with session, auto-clear stale cookies
- [x] **Realistic Cursor** — Human-like stepped movement with ease-in-out easing + wobble
- [x] **Screenshotter Auth Fix** — Screenshots now use session cookies (was missing domain param)
- [x] **Header Controls** — Headless toggle + emergency stop button moved to header (always visible)
- [x] **Recorder Session Fix** — Video recorder now applies session cookies via `applySession()`
- [x] **Analyzer Limits** — Increased from 10→20 elements, 5→10 actions
- [x] **Element Visibility** — Page cards now show expandable elements/actions details
- [x] **Orchestrator System** — `/orchestrate` workflow, orchestrator skill, `/clean` workflow, MK_CHEATSHEET

## 🏗 Architecture
```
User → React UI (5173) → Express API (3001) → Tools Pipeline
                                                 ├── Crawler (Playwright) [Level 1]
                                                 ├── Screenshotter (Playwright) [Level 1]
                                                 ├── Analyzer (Gemini Vision)
                                                 ├── Scriptwriter (Gemini Text)
                                                 ├── Recorder (Playwright video) [Level 2]
                                                 ├── Narrator (Gemini TTS)
                                                 └── Compiler (ffmpeg)
```

## Pipeline Order (Precise Sync)
```
Script → User Edits → Narrate (exact) → Record (timed to audio) → Compile
```

## Immediate Blockers
- Server needs restart to apply all bug fixes from this session
- Need to re-test video gen with session cookies (Bug #2 fix)
- TTS may be silent without billing-enabled API key

## Next Steps
- [ ] Restart server and test all 5 bug fixes end-to-end
- [ ] **Phase 4:** GCP Cloud Run deployment (mandatory for submission)
- [ ] Architecture diagram for submission
- [ ] Demo video (4 min max)
- [ ] Submit on Devpost

## Quick Start
Use `/start` workflow to launch both servers.
