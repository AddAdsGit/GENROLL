# 🎨 Design & Coding Conventions

## mk's Global Preferences
- **Simplicity**: Make it simple to understand, configure, and use.
- **Premium Design**: Always aim for a "WOW" factor. Use modern fonts, glassmorphism, and smooth animations.
- **AI-First**: Optimize for digital marketing agency workflows.

## 📖 GENROLL Jargon

### A-Roll & B-Roll
- **A-Roll**: AI Avatar / Presenter / Influencer (the person talking). *V2 feature.*
- **B-Roll**: SaaS app interactions (screen recordings, clicks, scrolls). *Current V1.*

### Scraping Levels
- **Level 1 — Surface Scrape**: Discovers pages, takes screenshots, analyzes each page at a high level. Like walking through a building and photographing each room. Tools: Crawler, Screenshotter, Analyzer.
- **Level 2 — Deep Dive**: Page-specific full interaction coverage — clicks every button, fills forms, opens dropdowns. Like actually using each room's features. Tools: Recorder (click, scroll, type actions). **Limitation**: Menus/nav should NOT be deep-dived since we access all pages via Level 1 anyway.

### Pipeline Phases
- **Discover**: Level 1 scrape → screenshots + analysis per page
- **Generate Script**: AI writes narration + **Structured Actions** (CLICK, TYPE) per page.
- **Narrate**: TTS audio generation per scene (done FIRST for sync)
- **Record**: Browser automation timed to exact audio durations
- **Compile**: ffmpeg merges video + audio into final MP4

## UX Principles
1. Simple terminology (no tech jargon unless necessary).
2. Visible sidebars/labels by default.
3. Responsive and snappy UI.
4. One-click flows — minimize user steps.
5. Smart defaults — auto-detect what's needed (e.g., login).
6. **White Paper Aesthetic**: Pure white backgrounds for all inputs and cards; no dark grey fields. High-contrast slate and indigo text specifically for "Light Mode" parity.

## Coding Standards
- Vanilla CSS for styling (unless Tailwind requested).
- Descriptive variable names.
- Clean, modular component structure.
- Ports locked: 3001 (API), 5173 (frontend).
- Always pass `domain` to any function that creates a browser page (for session cookies).
- **Auth Walls**: Always perform `isLoginPage` or manual 401 check before deep-diving or sitemap-scraping. Trigger the manual login modal immediately.
- **index.css**: Must maintain `color-scheme: light` to avoid browser inheritance conflicts.
