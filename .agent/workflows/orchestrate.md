---
description: Activate orchestrator mode — reads all context files, understands project state, plans before coding. Use for big features, multi-file changes, or strategy sessions. Skip for small fixes.
---

# /orchestrate — Full Context Mode

## When to Use
- Starting a new feature or phase
- Multi-file refactors
- Complex debugging (cross-file issues)
- Planning / strategy sessions

## Steps

1. **Read Project State**: Load [active_state.md](file://../../.gemini/context/active_state.md) — know WHERE we are.

2. **Read Mistakes**: Load [lessons_learned.md](file://../../.gemini/context/lessons_learned.md) — know WHAT to avoid.

3. **Read Preferences**: Load [conventions.md](file://../../.gemini/context/conventions.md) — know HOW we build.

4. **Acknowledge**: Tell the user what phase we're in and what the current blockers are. Ask what to work on.

5. **Plan First**: Enter PLANNING mode before writing any code. Get user approval on approach.

6. **Execute**: Write code, test, and update context files as needed.
