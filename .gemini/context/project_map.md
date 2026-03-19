# 🗺 Project Map

## Directory Overview
- `GENROLL/`: Root directory.
  - `GEMINI.md`: Main context entry point for AI.
  - `MK_CHEATSHEET.md`: mk's personal reference for slash commands and workflow.
  - `.gemini/context/`: Modular state management files (7 files).
  - `.agent/workflows/`: Slash command definitions.
    - `start.md` → `/start` (restart servers)
    - `save.md` → `/save` (sync context)
    - `orchestrate.md` → `/orchestrate` (full context planning mode)
    - `clean.md` → `/clean` (find and remove junk files)
  - `.agent/skills/`: AI capabilities.
    - `orchestrator/` → Master context routing (opt-in only)
    - `user-side-testing/` → Generate testing checklists
  - `.agent/rules/`: Always-on AI guardrails.
    - `research_rules.md` → Date awareness, memory checks
  - `genroll/`: Backend (Node.js + TypeScript).
    - `server.ts` → Express API (port 3001)
    - `tools/` → crawler.ts, screenshotter.ts, analyzer.ts, scriptwriter.ts, recorder.ts, narrator.ts, compiler.ts, scene_builder.ts
    - `utils/` → browser.ts, session.ts, gemini.ts, gcp_utils.ts
    - `models/` → schemas.ts
    - `test_tts.ts` → Health check for GCP audio generation
  - `client/`: Frontend (React + Vite, port 5173).
    - `src/App.tsx` → Main UI
    - `src/App.css` → All styling
  - `output/`: Generated screenshots, videos, manifests (per domain).
