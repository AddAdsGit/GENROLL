import { analyzeImage } from '../utils/gemini.js';
import { PageAnalysis, VideoScript, ScriptSegment } from '../models/schemas.js';
import * as fs from 'fs';
import * as path from 'path';

export async function generateScript(
    analyses: PageAnalysis[],
    userPrompt: string,
    outputDir: string,
    globalContext: string = ""
): Promise<VideoScript> {
    console.log(`[Scriptwriter] Generating MULTIMODAL script for ${analyses.length} pages...`);

    const segments: ScriptSegment[] = [];
    let totalDuration = 0;

    // We process each page individually to give Gemini visual context
    for (const analysis of analyses) {
        const screenshotPath = analysis.page.screenshotPath;
        
        const promptTemplate = `
You are a master explainer video scriptwriter. Your goal is to write a compelling 10-15 second scene for the following page.

BUSINESS CONTEXT:
${globalContext || "A modern SaaS platform."}

PAGE CONTEXT:
Title: ${analysis.page.title}
Path: ${analysis.page.path}
Purpose: ${analysis.purpose}
${analysis.intent ? `EXPLORATION INTENT: ${analysis.intent}` : ''}
${analysis.explorationContext ? `EXPLORATION REASONING: ${analysis.explorationContext}` : ''}

Available Interactive Elements:
${analysis.interactiveElements.map(el => `- [${el.type}] ${el.label} (Selector: ${el.selector})`).join('\n')}

USER INTENT/PROMPT: "${userPrompt}"

Your output must be a JSON object with:
- "narration": A natural, engaging marketing script (max 30 words). Focus on the value provided by this specific page in the context of the business. Be specific!
- "duration": Estimated duration in seconds (10-15).
- "focusElementSelector": The SINGLE most important selector from the list above that the viewer should look at while this narration is playing. This MUST be a valid selector from the list above.

Return ONLY the JSON.
        `;

        try {
            const responseText = await analyzeImage(screenshotPath, promptTemplate);
            const cleanJson = responseText.replace(/```json|```/g, '').trim();
            
            const segData = JSON.parse(cleanJson);
            
            segments.push({
                pageId: analysis.page.screenshotPath,
                pageTitle: analysis.page.title || analysis.page.path,
                narration: segData.narration,
                duration: segData.duration || 12,
                actions: [],
                focusElementSelector: segData.focusElementSelector
            });
            totalDuration += (segData.duration || 12);
        } catch (e) {
            console.error(`[Scriptwriter] Segment failed for ${analysis.page.path}:`, e);
            segments.push({
                pageId: analysis.page.screenshotPath,
                pageTitle: analysis.page.title || analysis.page.path,
                narration: "Let's take a look at this feature.",
                duration: 10,
                actions: ["Show page"],
                focusElementSelector: analysis.interactiveElements[0]?.selector || ""
            });
            totalDuration += 10;
        }
    }

    const script: VideoScript = {
        title: `${analyses[0].page.title || "SaaS"} Introduction`,
        segments,
        totalDuration
    };

    // Save script
    const scriptPath = path.join(outputDir, 'script.json');
    fs.writeFileSync(scriptPath, JSON.stringify(script, null, 2));

    return script;
}
