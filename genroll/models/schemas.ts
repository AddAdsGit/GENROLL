export interface PageInfo {
    url: string;
    title: string;
    path: string;
    screenshotPath: string;
}

export interface UIElement {
    type: string;       // "button", "link", "input", "dropdown", etc.
    label: string;      // Text on the element
    description: string; // What it likely does
    selector?: string;  // Playwright-compatible selector
}

export interface PageAnalysis {
    page: PageInfo;
    purpose: string;          // "This is the project dashboard..."
    tag: "feature-rich" | "simple" | "login-required";
    interactiveElements: UIElement[];
    suggestedActions: string[];  // ["Click 'New Project'", "Open settings menu"]
    setupActions?: RecordingAction[]; // Actions required to reach this state
    intent?: string;             // The specific goal for this exploration step
    explorationContext?: string;  // Detailed reasoning/context from Gemini
}

export interface AppProfile {
    name: string;
    url: string;
    domain: string;
    pages: PageInfo[];
    analyses: PageAnalysis[];
    createdAt: string;
}

// Phase 2 types
export interface RecordingAction {
    type: 'click' | 'scroll' | 'wait' | 'navigate' | 'type' | 'subtitle' | 'mouse-move';
    selector?: string;
    value?: string;
    duration?: number;
    description: string;
    syncMarker?: string;
    motion?: 'jiggle' | 'circle';
}

export interface ScriptSegment {
    pageId?: string;        // Explicit link to a specific screenshot/analysis
    pageTitle: string;
    narration: string;
    duration: number;
    actions: RecordingAction[];
    focusElementSelector?: string; // The element the AI should focus/click on
}

export interface VideoScript {
    title: string;
    segments: ScriptSegment[];
    totalDuration: number;
}
