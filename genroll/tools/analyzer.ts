import { analyzeImage } from '../utils/gemini.js';
import { PageInfo, PageAnalysis, UIElement } from '../models/schemas.js';
import * as fs from 'fs';
import * as path from 'path';

const ANALYSIS_PROMPT = `You are analyzing a screenshot of a SaaS application page.

Respond in valid JSON only (no markdown, no code fences). Use this exact structure:
{
  "purpose": "One sentence describing what this page is for",
  "tag": "feature-rich" OR "simple" OR "login-required",
  "interactiveElements": [
    {
      "type": "button|link|input|dropdown|toggle|tab|menu", 
      "label": "visible text", 
      "description": "what it does",
      "selector": "a highly specific playwright-compatible selector (e.g. 'text=Dashboard', 'button:has-text(\"Create\")', 'input[name=\"email\"]')"
    }
  ],
  "suggestedActions": ["Human-readable action descriptions like 'Click the Create Project button'"]
}

Rules for tagging:
- "feature-rich": Page has 3+ interactive elements (buttons, forms, dropdowns, tabs)
- "simple": Page is mostly static text/content with few interactions
- "login-required": Page shows a login form, signup form, or auth wall

List up to 20 interactive elements max. List up to 10 suggested actions max.`;

export async function analyzePage(pageInfo: PageInfo): Promise<PageAnalysis> {
    if (!pageInfo.screenshotPath || !fs.existsSync(pageInfo.screenshotPath)) {
        throw new Error(`Screenshot not found: ${pageInfo.screenshotPath}`);
    }

    console.log(`[Analyzer] Analyzing: ${pageInfo.title || pageInfo.path}...`);

    const responseText = await analyzeImage(pageInfo.screenshotPath, ANALYSIS_PROMPT);

    // Parse JSON from response (handle potential markdown wrapping)
    let jsonStr = responseText.trim();
    if (jsonStr.startsWith('```')) {
        jsonStr = jsonStr.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
    }

    try {
        const parsed = JSON.parse(jsonStr);

        const analysis: PageAnalysis = {
            page: pageInfo,
            purpose: parsed.purpose || 'Unknown',
            tag: parsed.tag || 'simple',
            interactiveElements: (parsed.interactiveElements || []).map((el: any): UIElement => ({
                type: el.type || 'unknown',
                label: el.label || '',
                description: el.description || '',
                selector: el.selector || (el.label ? `text="${el.label}"` : undefined),
            })),
            suggestedActions: parsed.suggestedActions || [],
        };

        return analysis;
    } catch (error) {
        console.error(`[Analyzer] Failed to parse JSON for ${pageInfo.url}:`, error);
        console.error(`[Analyzer] Raw response:`, responseText.slice(0, 500));

        // Return a fallback analysis
        return {
            page: pageInfo,
            purpose: 'Analysis failed - could not parse response',
            tag: 'simple',
            interactiveElements: [],
            suggestedActions: [],
        };
    }
}

export async function analyzeAllPages(pages: PageInfo[], outputDir: string): Promise<PageAnalysis[]> {
    const analyses: PageAnalysis[] = [];

    for (const pageInfo of pages) {
        try {
            const analysis = await analyzePage(pageInfo);
            analyses.push(analysis);

            // Save individual analysis JSON
            const safeName = pageInfo.path.replace(/\//g, '_').replace(/^_/, '') || 'home';
            const jsonPath = path.join(outputDir, `${safeName}.analysis.json`);
            fs.writeFileSync(jsonPath, JSON.stringify(analysis, null, 2));

            console.log(`   ✅ ${pageInfo.title || pageInfo.path} → [${analysis.tag}] ${analysis.purpose}`);
        } catch (error) {
            console.error(`   ❌ Failed to analyze ${pageInfo.url}:`, error);
        }
    }

    return analyses;
}
