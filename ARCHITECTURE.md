# 🏗️ GENROLL Architecture

![GENROLL Detailed Architecture](architecture_diagram_detailed.png)

GENROLL is an agentic video generation engine. Unlike standard scrapers, it uses **Grounded Vision (SoM)** and **Duration-Linked Interaction** to create professional SaaS explainers.

## 🛠️ Detailed Technical Flow

```mermaid
graph TD
    User([SaaS Founder]) -->|URL| UI[React Dashboard]
    UI -->|SSE Stream| API[Express.js Server]
    
    subgraph "Phase 1: Discovery & Vision"
        API -->|utils/browser| Crawler[Playwright Crawler]
        Crawler -->|utils/dom_scanner| SoM[SoM Labeling Engine]
        SoM -->|Annotated Screenshots| Vision[Gemini 1.5 Pro Vision]
    end
    
    subgraph "Phase 2: Intelligent Planning"
        Vision -->|Page Map| Writer[Gemini Scriptwriter]
        Writer -->|Narration + Interaction Script| Narrator[GCP Text-to-Speech]
    end
    
    subgraph "Phase 3: Synchronized Capture"
        Narrator -->|Audio Duration| Recorder[Playwright Precision Recorder]
        Recorder -->|Human-like interactions| Captures[Raw Streams]
    end
    
    subgraph "Phase 4: Production & Delivery"
        Captures -->|tools/compiler| FFmpeg[FFmpeg Processing]
        FFmpeg -->|Sync'd Video| Storage[Google Cloud Storage]
        Storage -->|Public URL| User
    end
```

## 🧠 Advanced Engineering

### 1. Set-of-Mark (SoM) Grounding
We don't guess CSS selectors. GENROLL dynamically injects unique visual markers into the DOM before capture. Gemini Vision sees these marks and communicates which ID to interact with, ensuring the agent never misses a button.

### 2. Narrate-First Synchronization
To avoid the "laggy AI video" look, we generate the full high-quality voiceover **before** recording. Our `Recorder.ts` then uses that audio duration to time the Playwright interactions perfectly (e.g., if the AI says "Click settings" for 2 seconds, the cursor moves smoothly over 2 seconds).

### 3. Real-time Feedback Loop
Using Server-Sent Events (SSE), the internal logs of the Crawler and Analyzer are piped directly to the user's console in the terminal-style UI, making the AI's "thought process" transparent.

## ☁️ Google Cloud Stack
- **Cloud Run**: Scalable backend hosting.
- **Vertex AI / Gemini API**: Multi-modal reasoning.
- **GCP TTS**: Premium neural voiceovers.
- **Cloud Storage**: Reliable asset management.
