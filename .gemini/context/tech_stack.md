# 🛠 Tech Stack

## Core Technologies
- **Environment**: Node.js / TypeScript
- **Frontend**: *TBD (Wait for mk's preference)*
- **Automation**: n8n / Playwright (Based on mk's profile)

## Environment Setup
- `.env` (Ignored from agent context)
- Temp folders (Ignored)

## 🚀 Antigravity Skills & Pro Patterns
We follow the official **Google Antigravity** structure for modular skills.

### Directory Registry
- **Context**: [`.gemini/context/`](file://./.gemini/context/) (Modular state files).
- **Skills**: [`.agent/skills/`](file://./.agent/skills/) (On-demand capabilities).
- **Rules**: [`.agent/rules/`](file://./.agent/rules/) (Always-on guardrails).
- **Workflows**: [`.agent/workflows/`](file://./.agent/workflows/) (User-triggered macros).

### Pro Skills Registry (Essential for All Projects)
| Skill Name | Status | Why Pros Use It |
| :--- | :--- | :--- |
| **Context Orchestration** | ✅ Active | Managing sub-files (`active_state`, `lessons_learned`) to save tokens. |
| **Browser Subagent** | ✅ Active | Visual verification, n8n/valorant automation, and rapid research. |
| **Systematic Debugging** | ✅ Active | Tracking bug patterns in `lessons_learned.md` instead of brute-forcing fixes. |
| **Code Search (RG)** | ✅ Active | Instant pattern discovery across large codebases. |
| **Artifact Communication** | ✅ Active | Using Implementation Plans & Walkthroughs for human-agent alignment. |
| **User Testing** | ✅ Active | Generating non-developer checklists to ensure features "work" for mk. |

## 🌐 Agent Environment Context
- **Preferred Browser**: Chrome (via Subagent).
- **OS**: macOS (Silicon optimize if applicable).
