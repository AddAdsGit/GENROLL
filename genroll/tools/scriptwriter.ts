import { analyzeImage } from '../utils/gemini.js';
import { PageAnalysis, VideoScript, ScriptSegment } from '../models/schemas.js';
import * as fs from 'fs';
import * as path from 'path';

function mergeSimilarAnalyses(analyses: PageAnalysis[]): PageAnalysis[] {
    if (analyses.length <= 1) return analyses;
    
    const merged: PageAnalysis[] = [];
    let current = analyses[0];
    
    for (let i = 1; i < analyses.length; i++) {
        const next = analyses[i];
        
        // Redundancy check: same path and similar purpose
        // We use a prefix match for purpose to capture similar descriptions
        const isSamePath = current.page.path === next.page.path;
        const currentPurp = (current.purpose || "").toLowerCase().trim();
        const nextPurp = (next.purpose || "").toLowerCase().trim();
        const isSimilarPurpose = currentPurp.slice(0, 15) === nextPurp.slice(0, 15);
        
        if (isSamePath && isSimilarPurpose) {
            console.log(`[Scriptwriter] 🔄 Merging redundant segments for: ${current.page.path}`);
            // Merge: use 'next' screenshot/metadata as the base (most advanced state)
            // but combine interactions and actions
            current = {
                ...next,
                interactiveElements: [...current.interactiveElements, ...next.interactiveElements],
                suggestedActions: Array.from(new Set([...(current.suggestedActions || []), ...(next.suggestedActions || [])])),
                mergedCount: (current as any).mergedCount ? (current as any).mergedCount + 1 : 2
            } as any;
        } else {
            merged.push(current);
            current = next;
        }
    }
    merged.push(current);
    return merged;
}

export async function generateScript(
    analyses: PageAnalysis[],
    userPrompt: string,
    outputDir: string,
    globalContext: string = ""
): Promise<VideoScript> {
    // Smart Deduplication/Merging
    const processedAnalyses = mergeSimilarAnalyses(analyses);
    console.log(`[Scriptwriter] Generating script for ${processedAnalyses.length} logical segments (from ${analyses.length} raw pages)...`);

    const segments: ScriptSegment[] = [];
    let totalDuration = 0;

    // We process each page individually to give Gemini visual context
    for (let i = 0; i < processedAnalyses.length; i++) {
        const analysis = processedAnalyses[i];
        const screenshotPath = analysis.page.screenshotPath;
        const isMerged = (analysis as any).mergedCount > 1;
        
        // Determine the role of this scene in the overall narrative
        let sceneRole = "ACTION_STEP";
        let roleInstruction = "Narrate the UI interactions exactly. Use phrases like 'Just click on...', 'Next, enter your...', 'Then select...'. Keep it helpful and instructional.";
        
        if (i === 0) {
            sceneRole = "INTRO";
            roleInstruction = "This is the INTRO. Hook the viewer! Mention the product name (if known) and the big value proposition. Use a high-energy opener like 'Hey, check out how you can...' or 'Tired of X? Watch this...'.";
        } else if (i === processedAnalyses.length - 1 && processedAnalyses.length > 1) {
            sceneRole = "OUTRO";
            roleInstruction = "This is the OUTRO. Summarize the rapid results and the power of the tool. End with a strong closing statement like 'That's it! You've just launched your first X. Grow faster with Y today.'";
        }

        const nextAnalysis = i < processedAnalyses.length - 1 ? processedAnalyses[i + 1] : null;
        const nextPageInfo = nextAnalysis ? `NEXT PAGE PREVIEW:
Title: ${nextAnalysis.page.title}
Purpose: ${nextAnalysis.purpose}` : "This is the final page.";

        const promptTemplate = `
You are a master explainer video scriptwriter and UI interaction designer. Your goal is to write a compelling 10-15 second scene and a sequence of UI interactions for the following page.

SCENE SEQUENCE: Step ${i + 1} of ${processedAnalyses.length}
SCENE ROLE: ${sceneRole}
NARRATION STYLE: ${roleInstruction}
${isMerged ? "NOTE: This scene represents MULTIPLE small steps on the same page. Narrate them as one continuous flow." : ""}

${nextPageInfo}

CORE BUSINESS ARCHITECTURE:
${globalContext || "A modern SaaS platform."}
(IMPORTANT: Use the above architecture to ground your narration. Do not hallucinate or guess the product purpose if it's already defined above.)

PAGE CONTEXT:
Title: ${analysis.page.title}
Path: ${analysis.page.path}
Purpose: ${analysis.purpose}
${analysis.intent ? `EXPLORATION INTENT: ${analysis.intent}` : ''}
${analysis.explorationContext ? `EXPLORATION REASONING: ${analysis.explorationContext}` : ''}

Available Interactive Elements:
${analysis.interactiveElements.map(el => `- [${el.type}] ${el.label} (Selector: ${el.selector})`).join('\n')}

Suggested Actions for this page:
${(analysis.suggestedActions || []).map(a => `- ${a}`).join('\n')}

USER INTENT/PROMPT: "${userPrompt}"

IMPORTANT NARRATION RULES:
1. DO NOT use words like "finish", "done", "final", or "last step" unless SCENE ROLE is "OUTRO". 
2. If this is an ACTION_STEP (Step ${i + 1} of ${processedAnalyses.length}), focus on TRANSITIONING to the next step. Use phrases like "Now that we've set this up, let's move on to...", "Next, we'll...", or "With that ready, it's time to...".
3. Use the NEXT PAGE PREVIEW above to write a natural leading sentence at the end of this scene.

IMPORTANT SELECTION RULES (ROBUSTNESS):
1. **Intent Alignment**: Look EXTREMELY closely at labels. If the user mentions "Keywords", do NOT select an element with a "Post" label, even if it looks similar. Prioritize elements that semantically match the user's intent.
2. **Visual Anchoring**: Choose elements that are unique and clearly visible. If you need to interact with a list, choose one item and explicitly describe why.
3. **Scrolling**: If the next likely interaction is off-screen, include a "scroll" action as the first step in this segment.

Your output must be a JSON object with:
- "narration": A natural, engaging marketing script (max 30 words). ${i === 0 ? "Name the product and its big promise." : "Reference the core value defined in the BUSINESS ARCHITECTURE."}
- "duration": Estimated duration in seconds (10-15).
- "focusElementSelector": The SINGLE most important selector from the list above to highlight initially.
- "actions": A list of 2-3 specific UI actions to perform during this scene. Use ONLY these types: "click", "mouse-move", "scroll", "wait", "type".
  Format for actions: {"type": "click", "selector": "...", "description": "...", "value": "optional", "duration": 1000}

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
                actions: segData.actions || [],
                focusElementSelector: segData.focusElementSelector
            });
            totalDuration += (segData.duration || 12);
        } catch (e) {
            console.error(`[Scriptwriter] Segment failed for ${analysis.page.path}:`, e);
            segments.push({
                pageId: analysis.page.screenshotPath,
                pageTitle: analysis.page.title || analysis.page.path,
                narration: i === 0 ? "Welcome to our platform." : (i === analyses.length - 1 ? "Start growing your business today." : "Let's configure this feature."),
                duration: 10,
                actions: [],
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
