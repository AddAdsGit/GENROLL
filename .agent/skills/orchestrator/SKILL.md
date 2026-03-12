---
name: orchestrator
description: Master context routing skill. Read this FIRST at session start. Tells the AI which context files to read, what role to play, and how to manage memory across conversations.
---

# 🧠 Orchestrator Skill

## ⚡ Activation
This skill is **OPT-IN ONLY**. It activates when the user explicitly mentions or tags this skill.

- **Tagged?** → Run the full startup protocol below.
- **NOT tagged?** → Act normally. Skip context reads. Just do the task.

> [!IMPORTANT]
> Do NOT auto-load context files for small tasks (UI tweaks, quick fixes, single-file edits). Only run the orchestrator protocol when explicitly invoked.

## When to Use Orchestrator
- 🟢 Starting a new feature or phase
- 🟢 Multi-file refactors
- 🟢 Debugging complex cross-file issues
- 🟢 Planning or strategy sessions
- 🟢 `/save` (always syncs context)
- 🔴 Small UI changes — skip orchestrator
- 🔴 Quick bug fixes — skip orchestrator
- 🔴 Answering questions — skip orchestrator

## Session Startup Protocol (only when activated)

1. **Read this skill** (you're doing it now ✅)
2. **Read** [active_state.md](file://../../.gemini/context/active_state.md) — know WHERE we are
3. **Read** [lessons_learned.md](file://../../.gemini/context/lessons_learned.md) — know WHAT to avoid
4. **Read** [conventions.md](file://../../.gemini/context/conventions.md) — know HOW we build
5. **Only then** start working on the user's request

> [!IMPORTANT]
> NEVER start coding without completing steps 1-4. This prevents repeating old mistakes and ensures consistent quality.

## Orchestrator vs Worker Roles

### 🧠 Orchestrator (YOU at session start)
- **Reads** context files to understand project state
- **Routes** tasks to the right context (which files to read/update)
- **Decides** approach before coding (PLANNING mode)
- **Saves** state at session end via `/save`
- **Prevents** mistakes by checking `lessons_learned.md`

### 🔧 Worker (YOU during execution)
- **Writes** code following `conventions.md`
- **Tests** changes before reporting
- **Logs** new mistakes to `lessons_learned.md`
- **Updates** `active_state.md` after milestones

## Context File Index

| File | When to Read | When to Write |
|---|---|---|
| `active_state.md` | Every session start | After every milestone |
| `lessons_learned.md` | Before any EXECUTION | When you find a bug pattern |
| `conventions.md` | Before styling/UX work | When user sets new preference |
| `project_map.md` | When exploring codebase | When files are added/moved |
| `strategy.md` | When prioritizing features | After strategy pivot |
| `hackathon.md` | Before submission tasks | Never (external rules) |
| `tech_stack.md` | Before adding dependencies | When stack changes |

## Decision Tree

```
User Request
├── Is it a question? → Answer directly (no context needed)
├── Is it about look/feel? → Read conventions.md first
├── Is it a bug fix? → Read lessons_learned.md first
├── Is it a new feature? → Read active_state.md + strategy.md first
├── Is it about deployment? → Read hackathon.md + tech_stack.md first
└── Is it about saving? → Run /save workflow
```

## Token Efficiency Rules
1. **Don't read files you don't need** — use the Decision Tree above
2. **Don't re-read files already in context** — check what you've already loaded
3. **Small context files > one giant file** — current 7-file split is correct
4. **Save to the right file** — don't dump everything into `active_state.md`
