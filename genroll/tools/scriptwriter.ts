import { generateText } from '../utils/gemini.js';
import { PageAnalysis } from '../models/schemas.js';
import * as fs from 'fs';
import * as path from 'path';

export interface ScriptSegment {
    pageTitle: string;
    narration: string;     // The voiceover text
    duration: number;       // Estimated seconds for this segment
    actions: string[];      // Actions happening on screen during narration
}

export interface VideoScript {
    title: string;
    segments: ScriptSegment[];
    totalDuration: number;
}

const SCRIPT_PROMPT = (analyses: PageAnalysis[], userPrompt: string) => `
You are a professional SaaS explainer video scriptwriter.

The user wants to create an explainer video. Here is their request:
"${userPrompt}"

Here are the pages and their analyses from the SaaS app:
${JSON.stringify(analyses.map(a => ({
    page: a.page.title || a.page.path,
    url: a.page.url,
    purpose: a.purpose,
    tag: a.tag,
    elements: a.interactiveElements.map(e => e.label),
    suggestedActions: a.suggestedActions,
})), null, 2)}

Write a voiceover script for the explainer video. The script should:
1. Sound natural and conversational (like a friendly product tour)
2. Be structured as segments — one segment per page
3. Each segment should narrate what the viewer sees on screen
4. Reference specific UI elements by name (buttons, menus, etc.)
5. Include timing — each segment should be 10-20 seconds of narration
6. Include "actions" — what the screen should show during each segment

Respond in valid JSON only (no markdown, no code fences). Use this exact structure:
{
  "title": "Video title",
  "segments": [
    {
      "pageTitle": "Page name",
      "narration": "The voiceover text for this segment...",
      "duration": 15,
      "actions": ["Navigate to page", "Scroll down slowly", "Highlight the Create button"]
    }
  ],
  "totalDuration": 60
}

Keep the total video under 2 minutes. Be concise but informative.`;

export async function generateScript(
    analyses: PageAnalysis[],
    userPrompt: string,
    outputDir: string
): Promise<VideoScript> {
    console.log(`[Scriptwriter] Generating script for ${analyses.length} pages...`);

    const prompt = SCRIPT_PROMPT(analyses, userPrompt);
    const responseText = await generateText(prompt);

    // Parse JSON from response
    let jsonStr = responseText.trim();
    if (jsonStr.startsWith('```')) {
        jsonStr = jsonStr.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
    }

    try {
        const script: VideoScript = JSON.parse(jsonStr);

        // Save script to file
        const scriptPath = path.join(outputDir, 'script.json');
        fs.writeFileSync(scriptPath, JSON.stringify(script, null, 2));
        console.log(`[Scriptwriter] Script saved: ${scriptPath}`);

        // Also save readable version
        const readablePath = path.join(outputDir, 'script.txt');
        let readable = `# ${script.title}\n\n`;
        for (const seg of script.segments) {
            readable += `## ${seg.pageTitle} (${seg.duration}s)\n`;
            readable += `${seg.narration}\n\n`;
            readable += `Actions: ${seg.actions.join(' → ')}\n\n`;
        }
        readable += `Total duration: ~${script.totalDuration} seconds`;
        fs.writeFileSync(readablePath, readable);
        console.log(`[Scriptwriter] Readable script: ${readablePath}`);

        return script;
    } catch (error) {
        console.error(`[Scriptwriter] Failed to parse script:`, error);
        console.error(`[Scriptwriter] Raw response:`, responseText.slice(0, 500));

        // Fallback: single segment
        return {
            title: 'SaaS Explainer Video',
            segments: [{
                pageTitle: 'Overview',
                narration: 'Welcome to this SaaS application. Let me walk you through the key features.',
                duration: 10,
                actions: ['Show homepage'],
            }],
            totalDuration: 10,
        };
    }
}
