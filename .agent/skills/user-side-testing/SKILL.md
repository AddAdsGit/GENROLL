---
name: user-side-testing
description: Generates a non-developer friendly testing document and checklist by analyzing the codebase and historical mistakes.
---

# User-Side Testing & Verification

Use this skill whenever you need to provide mk with a clear, simple way to verify that a feature or automation works as intended.

## Core Objectives
1. **Analyze**: Scan the recent changes, `lessons_learned.md`, and relevant code sections for potential failure points.
2. **Synthesize**: Identify common automation pitfalls (e.g., missing error paths in n8n, data mapping errors, UX friction).
3. **Generate**: Create a `VERIFICATION_LOG.md` using the template in `resources/template.md`.

## Instructions for the Agent

### 1. Research Phase
- Check `active_state.md` for the current goal.
- Check `lessons_learned.md` for related past mistakes.
- Scan the code for:
    - **UI/UX**: Are button labels clear? Is the flow intuitive for a "vibe coder"?
    - **Logic**: Does the code handle edge cases (empty inputs, API timeouts)?
    - **Security**: Are keys properly stored? (Check `tech_stack.md` rules).

### 2. Drafting the Checklist
- **Avoid Jargon**: Instead of "API endpoint testing", use "Check if the connection to Google Maps is working."
- **Focus on Outcomes**: "Did the video generate?" rather than "Check if the Remotion render process exited with 0."
- **Actionable Steps**: Provide clear 1, 2, 3 steps for the user.

### 3. File Creation
- Write the final document to `VERIFICATION_LOG.md` in the project root or the current workspace.
- Embed the walkthrough from the current session if applicable.

## Common Mistake Categories to Check
- **n8n**: Merge nodes waiting forever, hardcoded credentials, missing global error triggers.
- **Automation**: N+1 request patterns, lack of retry logic.
- **UX**: Hidden sidebars, confusing status messages.
