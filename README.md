# 🎬 GENROLL - AI SaaS Explainer Video Generator

> Map any SaaS app. Analyze every page. Generate explainer videos with AI.

GENROLL is an intelligent engine that "crawls" your SaaS application, takes high-quality screenshots, and uses Gemini Vision AI to understand the purpose of every page. It then suggests which pages are best for explainer videos and identifies the key UI elements to showcase.

## 🚀 Quick Start

### 1. Prerequisites
- Node.js 20+
- A Google Gemini API Key

### 2. Setup
```bash
# Clone the repository
git clone <repo-url>
cd GENROLL

# Install dependencies
npm install

# Install Playwright browsers
npx playwright install chromium

# Set your API Key
cp .env.example .env
# Open .env and add your GOOGLE_API_KEY
```

### 3. Run the Engine
```bash
# Run the analysis on any public SaaS URL
npx tsx genroll/main.ts https://linear.app
```

## 🧠 How It Works

1. 🔍 **Page Discovery**: Automatically crawls the target URL to find all navigable sub-pages (e.g., `/features`, `/pricing`, `/docs`).
2. 📸 **Smart Screenshots**: Captures full-page screenshots using Playwright, handling dynamic content and lazy loading.
3. 👁️ **AI Analysis**: Uses **Gemini 2.5 Flash** to visually analyze each screenshot.
4. 🏷️ **Feature Tagging**: Automatically tags pages as:
   - 🟢 `feature-rich`: Complex dashboards or tool pages (High priority for videos).
   - 🟡 `simple`: Landing pages or high-level info.
   - 🔴 `login-required`: Auth walls or protected content.
5. 📋 **Action Scripts**: Suggests "Human-like" interactive steps (clicks, scrolls) for the next phase of video generation.

## 📂 Output Structure

All results are saved in the `output/` directory:
```
output/your-app.com/
├── home.png                    # Full-page screenshot
├── home.analysis.json          # AI analysis results
├── features.png
├── features.analysis.json
└── manifest.json               # Full project manifest
```

## 🛠 Tech Stack
- **Google ADK** (Agent Development Kit) — Orchestration
- **Gemini 2.5 Flash** — Vision & Analysis
- **Playwright** — Browser Automation
- **TypeScript** — Language

## 🏆 Built for the Gemini Live Agent Challenge
Developed by mk & Antigravity.
