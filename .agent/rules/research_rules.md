# Research & Context Rules

These rules are ALWAYS active and govern how the agent performs research and handles session context.

## 🕒 Real-Time Present Practices
- **Date Awareness**: The current local time is **March 2026**.
- **Search Keywords**: When performing a `search_web` or `read_url_content` for tech practices, ALWAYS include "2026" or "latest" in the query.
- **Avoid Obsolescence**: Never provide solutions that were deprecated before 2025.

## 🧠 Memory Guardrails
- **Mistake Check**: Before starting any `EXECUTION` task, you MUST read [lessons_learned.md](file://../../.gemini/context/lessons_learned.md).
- **Preference Enforcement**: Always follow the "Simple & Premium" rules in [conventions.md](file://../../.gemini/context/conventions.md).
