# 🎮 MK's AI Workflow Cheatsheet

> **What is this?** A quick reference for how to talk to your AI coding assistant using the setup you built. Bookmark this file — future you will thank you.

---

## 🚀 Slash Commands (Your Remote Control)

| Command | When to Use | What It Does |
|---|---|---|
| `/start` | App isn't running or acting weird | Kills old servers, restarts everything fresh |
| `/save` | Done working, want to preserve progress | Saves current state to context files for next session |
| `/orchestrate` | Big feature, planning, or multi-file work | Reads ALL context files, plans before coding |
| `/clean` | Project feels bloated or messy | Finds dead files, temp scripts, console.logs |

---

## 💡 Common Scenarios (Copy-Paste Ready)

### "I want to start working on GENROLL"
```
/start
```
This kills any old servers and starts fresh. Opens the app at http://localhost:5173.

---

### "I want to add a big new feature"
```
/orchestrate
```
Then describe what you want. The AI will read all project context first, then plan before coding.

---

### "I want a small UI tweak"
Just ask directly. No slash command needed.
```
Make the Discover button bigger and green
```

---

### "I want to fix a bug"
Just describe it. For simple bugs, no setup needed.
```
The stop button doesn't appear during video generation
```

---

### "I'm done for today"
```
/save
```
This saves everything you worked on to the context files. Next session picks up where you left off.

---

### "The project has too many junk files"
```
/clean
```
Shows you what's junk. Only deletes what you approve.

---

### "I forgot what we already built"
```
Show me the active state
```
The AI will read `active_state.md` and tell you what's done and what's next.

---

### "I keep hitting the same bug"
```
Check lessons learned for [describe the bug]
```
The AI checks `lessons_learned.md` for known patterns.

---

## 📂 Where Things Live

```
GENROLL/
├── GEMINI.md              ← AI reads this first (project overview)
├── .gemini/context/       ← The "external brain"
│   ├── active_state.md    ← What's done, what's next
│   ├── lessons_learned.md ← Bug patterns & fixes
│   ├── conventions.md     ← Design rules & jargon
│   ├── project_map.md     ← File structure guide
│   ├── strategy.md        ← Scoring & roadmap
│   ├── hackathon.md       ← Contest rules
│   └── tech_stack.md      ← Tools & versions
├── .agent/
│   ├── workflows/         ← Slash commands live here
│   │   ├── start.md       ← /start
│   │   ├── save.md        ← /save
│   │   ├── orchestrate.md ← /orchestrate
│   │   └── clean.md       ← /clean
│   ├── skills/            ← AI capabilities
│   │   └── orchestrator/  ← Planning mode brain
│   └── rules/             ← Always-on guardrails
├── genroll/               ← Backend (Node + TypeScript)
├── client/                ← Frontend (React + Vite)
└── output/                ← Generated screenshots & videos
```

---

## 🧠 How the AI Remembers Things

```
You work → /save → Context files updated
                         ↓
            Next session → AI reads context files
                         ↓
            Picks up exactly where you left off
```

**Without `/save`:** AI starts fresh next time. All progress context is lost.
**With `/save`:** AI knows what's done, what's broken, what to avoid.

---

## 🎯 Quick Decision Guide

```
Small change?     → Just ask
Big feature?      → /orchestrate first
App broken?       → /start
Done for today?   → /save
Project messy?    → /clean
```

That's it. Keep it simple. 🚀
