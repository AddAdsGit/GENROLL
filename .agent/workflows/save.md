---
description: Summarize the current conversation and sync essential details to the project context files.
---

# /save Workflow

Use this workflow to ensure the "External Brain" (context files) is always in sync with our conversation.

## Steps

1. **Summarize**: Analyze the conversation history for:
   - New architectural decisions.
   - Identified bugs or "gotchas".
   - Finished tasks or milestones.
   - User preference updates.
   - New jargon or terminology.

2. **Sync Lessons**: Update [lessons_learned.md](file://../../.gemini/context/lessons_learned.md) with any new mistakes or chosen paths.

3. **Sync State**: Update [active_state.md](file://../../.gemini/context/active_state.md) to reflect the current progress and next steps.

4. **Sync Conventions**: If user stated any new preferences, jargon, or coding standards → update [conventions.md](file://../../.gemini/context/conventions.md).

5. **Sync Project Map**: If new files or directories were created → update [project_map.md](file://../../.gemini/context/project_map.md).

6. **Confirm**: Notify the user with a summary table showing what was saved to which file.
