# 📍 Active State

> [!IMPORTANT]
> **PRIMARY MISSIONS:** Complete V1 Engine & WIN THE HACKATHON. 🏆

## 🏔 Current Milestone: Phase 5 (E2E Verification & Launch) [/]
- **Phase 1-4:** Completed. Engine, Generator, Storyteller UX, and Sync Engine are fully operational.
- **Phase 5 (Polish):** Completed. Rich Level 2 context (titles/intent) and UI refinements (logs/progress).

## 🛠 Completed Phases
- [x] **Phase 1: Engine** — Crawler, Screenshotter, Analyzer (Gemini Vision)
- [x] **Phase 2: Generator** — Scriptwriter, Recorder, Narrator (TTS), Compiler (ffmpeg)
- [x] **Phase 3: API + Frontend**
    - [x] Unified manifest system.
    - [x] High-precision A/V sync.
    - [x] Set-of-Mark (SoM) Grounded Exploration (v1.1 upgrade).
    - [x] Real-time Agent Terminal & Controls.
- [x] **Phase 4: UI/UX** — Premium light theme ("White Paper"), high-contrast modals, script regeneration feature.
- [x] **Sitemap Auth Wall** — Pre-emptive login check for sitemap crawler; triggers login modal on 401.
- [x] **Global CSS Parity** — Fixed `index.css` dark-mode conflict causing grey inputs and white-on-white text.
- [x] **Stale Session Fix** — Always verify page even with session, auto-clear stale cookies
- [x] **Realistic Cursor** — Human-like stepped movement with ease-in-out easing + wobble
- [x] **Screenshotter Auth Fix** — Screenshots now use session cookies (was missing domain param)
- [x] **Header Controls** — Headless toggle + emergency stop button moved to header (always visible)
- [x] **Recorder Session Fix** — Video recorder now applies session cookies via `applySession()`
- [x] **Analyzer Limits** — Increased from 10→20 elements, 5→10 actions
- [x] **Element Visibility** — Page cards now show expandable elements/actions details
- [x] **Storyteller Mastery** — 3-column editor with "Scene Focus" element selection.
- [x] **Sync Engine** — Mathematically exact A/V alignment for fluid human-like cursor motion.
- [x] **Level 2 Rich Context** — Unique titles, intent tracking, and strict `pageId` matching.
- [x] **UI Polish** — Chronological logs, smooth progress bar, and 'Clear Logs' feature.
- [x] **Structured Scripting** — Gemini now generates specific UI actions (CLICK, TYPE) per scene.
- [x] **Scene UI Mapping** — Strict `pageId` matching ensures Level 2 popups show correct screenshots.
- [x] **JSX Recovery** — Restored `App.tsx` from major corruption; implemented robust block-replacement patterns.

## 🎯 Project Scope
- **V1 (Current):** The Hackathon Engine. Focus on perfect Playwright + Gemini sync for SaaS B-roll.
- **V2 (Planned):** The SaaS Social Agency. Focus on AI Avatars and viral split-screen social content.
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
- [x] GCP TTS "Permission Denied" — Fixed by switching to Service Account (gcp-key.json).

- [ ] Architecture diagram finalized in submission
- [x] GCP Integration & Deployment Setup
    - [x] Switched to professional Cloud TTS for reliability.
    - [x] Created production Dockerfile for Cloud Run.
    - [x] Added automated GCP setup guide for submission.

## Next Steps
- [ ] Record final 4-min demo video for Devpost
- [ ] Complete Devpost submission form
- [ ] Deploy live to Cloud Run (once gcp-key.json is provided)

## Quick Start
Use `/start` workflow to launch both servers.
