# 📍 Active State

> [!IMPORTANT]
> **PRIMARY MISSIONS:** Complete V1 Engine & WIN THE HACKATHON. 🏆

## 🏔 Current Milestone: Devpost Polish & Launch [/]
- **Phase 1-4:** Completed. Engine, Generator, Storyteller UX, and Sync Engine are fully operational.
- **Phase 5 (7 Critical Fixes):** Completed. Job Isolation (`jobId`), perfect v/audio padding (no overlapped adels), Async non-blocking FFmpeg, GCP REST fallback for TTS hangs, Zombie Playwright Prevention, UI Error loop fixes, and cross-browser Web-Safe Codec exports (`yuv420p`).

## 🛠 Completed Phases
- [x] **Phase 1: Engine** — Crawler, Screenshotter, Analyzer (Gemini Vision)
- [x] **Phase 2: Scene Builder** — Replaced old scriptwriter/recorder flow. Dynamic live-DOM execution and recording via `scene_builder.ts`.
- [x] **Phase 3: API + Frontend**
    - [x] Built scene building SSE (`/api/build-scenes`) and video production SSE (`/api/produce-scenes`).
    - [x] High-precision A/V sync via ffmpeg stitching.
    - [x] Set-of-Mark (SoM) Grounded Exploration.
- [x] **Phase 4: UI/UX** — Scene cards layout, popup video previews, per-scene regeneration.
- [x] **Phase 5: Cloud Run Production Tuning**
    - [x] `JobId` Scope Isolation (Cloud Run concurrency safety)
    - [x] Async Event-Loop unblocking (`exec` vs `execSync`)
    - [x] GCP TTS local REST fallback fix
    - [x] Web-safe `yuv420p` codec forcing
    - [x] Infinite UI Loading Trap fix
    - [x] Cross-browser video cache busting mechanism
- [x] **Sitemap Auth Wall** — Pre-emptive login check for sitemap crawler.
- [x] **Global CSS Parity** — Fixed `index.css` dark-mode conflict.
- [x] **Stale Session Fix** — Auto-clear stale cookies on startup.
- [x] **Realistic Cursor** — Human-like stepped movement.
- [x] **Analyzer Limits** — Increased from 10→20 elements.
- [x] **Element Visibility** — Page cards now show expandable elements/actions details
- [x] **Storyteller Mastery** — 3-column editor with "Scene Focus" element selection.
- [x] **Sync Engine** — Mathematically exact A/V alignment for fluid human-like cursor motion.
- [x] **Level 2 Rich Context** — Unique titles, intent tracking, and strict `pageId` matching.
- [x] **UI Polish** — Chronological logs, smooth progress bar, and 'Clear Logs' feature.
- [x] **Structured Scripting** — Gemini now generates specific UI actions (CLICK, TYPE) per scene.
- [x] **Scene UI Mapping** — Strict `pageId` matching ensures Level 2 popups show correct screenshots.
- [x] **JSX Recovery** — Restored `App.tsx` from major corruption; implemented robust block-replacement patterns.
- [x] **Dev Startup Fix** — Bypassed slow `concurrently` with native orchestrator; hardened frontend `localStorage` parsing.

## 🎯 Project Scope
- **V1 (Current):** The Hackathon Engine. Focus on perfect Playwright + Gemini sync for SaaS B-roll.
- **V2 (Planned):** The SaaS Social Agency. Focus on AI Avatars and viral split-screen social content.
```
User → React UI (5173) → Express API (3001) → Tools Pipeline
                                                 ├── Crawler / Screenshotter [Level 1/2]
                                                 ├── Analyzer (Gemini Vision for exploration)
                                                 ├── Scene Builder (Gemini planning + continuous Playwright record)
                                                 ├── Narrator (Gemini/GCP TTS)
                                                 └── Compiler (ffmpeg scene stitching + audio mix)
```

## Pipeline Order (The New Flow)
```
User Prompt → Build Scenes (Live Run/Record) → User Reviews Video Previews → Produce Video (TTS + Stitch)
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
