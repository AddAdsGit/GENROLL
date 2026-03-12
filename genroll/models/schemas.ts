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
}

export interface PageAnalysis {
    page: PageInfo;
    purpose: string;          // "This is the project dashboard..."
    tag: "feature-rich" | "simple" | "login-required";
    interactiveElements: UIElement[];
    suggestedActions: string[];  // ["Click 'New Project'", "Open settings menu"]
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
    type: 'click' | 'scroll' | 'wait' | 'navigate' | 'type';
    selector?: string;
    value?: string;
    duration?: number;
    description: string;
}

export interface ScriptSegment {
    pageTitle: string;
    narration: string;
    duration: number;
    actions: string[];
}

export interface VideoScript {
    title: string;
    segments: ScriptSegment[];
    totalDuration: number;
}
