import { useState, useEffect } from 'react';
import './App.css';

const API_BASE = 'http://localhost:3001';




export interface VideoScript {
  id: string;
  title: string;
  objective: string;
  targetAudience: string;
  segments: any[];
}

interface BuiltScene {
  sceneIndex: number;
  narration: string;
  actions: { type: string; selector?: string; value?: string; duration?: number; description: string }[];
  previewScreenshot: string;
  previewVideo: string;
  pageUrl: string;
  duration: number;
}

// ── Error Boundary ──
import React from 'react';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; error: any }> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error('Frontend Crash:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="glass fade-in" style={{ padding: '40px', textAlign: 'center', margin: '40px' }}>
          <h1>🛑 Something went wrong</h1>
          <p style={{ opacity: 0.7 }}>The frontend crashed. Please refresh the page.</p>
          <pre style={{ textAlign: 'left', background: 'rgba(0,0,0,0.3)', padding: '20px', borderRadius: '10px', marginTop: '20px', overflowX: 'auto' }}>
            {this.state.error?.toString()}
          </pre>
          <button onClick={() => window.location.reload()} className="primary-btn" style={{ margin: '20px auto' }}>Refresh App</button>
        </div>
      );
    }
    return this.props.children;
  }
}

function useStickyState<T>(defaultValue: T, key: string): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    const stickyValue = window.localStorage.getItem(key);
    if (stickyValue !== null) {
      try {
        return JSON.parse(stickyValue);
      } catch (e) {
        console.error(`Error parsing sticky state for key "${key}":`, e);
        return defaultValue;
      }
    }
    return defaultValue;
  });

  useEffect(() => {
    window.localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);

  return [value, setValue];
}

function App() {
  const [url, setUrl] = useStickyState('', 'genroll_url');
  const [jobId, setJobId] = useStickyState('', 'genroll_job_id');

  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useStickyState('Ready to discover...', 'genroll_status');
  const [progress, setProgress] = useState(0);
  const [result] = useStickyState<any>(null, 'genroll_result');
  const [wizardStep, setWizardStep] = useStickyState<0 | 1 | 2 | 3>(0, 'genroll_wizard_step');
  const [generating, setGenerating] = useState(false);

  // Settings
  const [headless, setHeadless] = useState(true);

  // Login (auto-detect flow)
  const [loginState, setLoginState] = useState<'idle' | 'detected' | 'browser-open' | 'logged-in'>('idle');
  const [loginReason] = useState<string | null>(null);


  // Scene Builder
  const [builtScenes, setBuiltScenes] = useStickyState<BuiltScene[]>([], 'genroll_built_scenes');
  const [scenePrompt, setScenePrompt] = useStickyState('', 'genroll_prompt');
  const [sceneBuildLoading, setSceneBuildLoading] = useState(false);
  const [sceneMaxCount, setSceneMaxCount] = useStickyState(5, 'genroll_scene_max');
  const [previewScene, setPreviewScene] = useState<number | null>(null);
  const [sceneEditInstruction, setSceneEditInstruction] = useState('');

  const [videoUrl, setVideoUrl] = useStickyState<string | null>(null, 'genroll_video_url');
  const [videoError, setVideoError] = useState<string | null>(null);

  // Interactive AI & Wizard Flow State
  const [activeQuestion, setActiveQuestion] = useState<{ text: string, options: string[] } | null>(null);
  const [questionAnswerText, setQuestionAnswerText] = useState('');
  const [submittingAnswer, setSubmittingAnswer] = useState(false);

  // Sitemap & Selection State
  const [selectedPages, setSelectedPages] = useStickyState<string[]>([], 'genroll_selected_pages');
  const [streamedPages, setStreamedPages] = useStickyState<{id: string, url: string}[]>([], 'genroll_streamed_pages');
  const [sessionActive, setSessionActive] = useStickyState<boolean>(false, 'genroll_session_active');

  // Terminal Logs State
  const [systemLogs, setSystemLogs] = useStickyState<{ time: string, msg: string, level: 'INFO'|'SUCCESS'|'ERROR'|'AI' }[]>([], 'genroll_system_logs');
  const [isTerminalOpen, setIsTerminalOpen] = useStickyState(false, 'genroll_terminal_open');

  const addLog = (msg: string, level: 'INFO' | 'SUCCESS' | 'ERROR' | 'AI' = 'INFO') => {
    setSystemLogs(prev => [...prev, {
      time: new Date().toLocaleTimeString([], { hour12: false }),
      msg, level
    }]);
  };

  // Sync headless setting with backend immediately
  const updateHeadless = async (val: boolean) => {
    setHeadless(val);
    try {
      await fetch(`${API_BASE}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ headless: val }),
      });
    } catch (e) {
      console.error('Failed to sync settings:', e);
    }
  };

  useEffect(() => {
    addLog('System started. Checking backend health...');
    fetch(`${API_BASE}/api/health`)
      .then(res => res.json())
      .then(data => {
        console.log('Backend connected:', data);
        addLog(`Backend Connected (v${data.version})`, 'SUCCESS');
      })
      .catch(err => {
        console.error('Backend connection failed:', err);
        addLog(`Backend Connection Failed: ${err.message}`, 'ERROR');
      });
  }, []);

  // Dynamically check login session and existing data based on URL
  useEffect(() => {
    if (!url) {
      setSessionActive(false);
      return;
    }
    const timer = setTimeout(async () => {
      // 1. Check session
      fetch(`${API_BASE}/api/check-session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url })
      })
      .then(res => res.json())
      .then(data => setSessionActive(data.hasSession))
      .catch(() => setSessionActive(false));

      // 2. Check for existing project data
      try {
        const domain = new URL(url.startsWith('http') ? url : `https://${url}`).hostname;
        const res = await fetch(`${API_BASE}/api/output/${domain}`);
        if (res.ok) {
          const data = await res.json();
          if (data.analyses && data.analyses.length > 0) {
            addLog(`Found existing data for ${domain}. Restoring...`, 'SUCCESS');
            // We set result but don't jump wizard automatically to avoid jarring UX
            // but the "Scene Builder" tab will now be enabled.
            if (!streamedPages.length) {
              setStreamedPages(data.analyses.map((a: any) => ({
                id: a.page.screenshotPath,
                url: a.page.url
              })));
            }
          }
        }
      } catch (e) {
        // Silently ignore if not found or invalid URL
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [url]);

  // --- LOGIN WORKFLOW ---
  const startLogin = async (loginUrl?: string) => {
    const targetUrl = loginUrl || url;
    if (!targetUrl) return;
    setStatus('🖥️ Browser opened — log in to the app, then click "I\'m Logged In" below');

    try {
      const res = await fetch(`${API_BASE}/api/login-start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
    } catch (err: any) {
      setStatus(`❌ ${err.message}`);
    }
  };

  // ── Sitemap: Fast discovery ──
  const fetchSitemap = async (skipCheck = false) => {
    if (!url) return;
    setLoading(true);
    setStreamedPages([]);
    setSelectedPages([]);
    setStatus('🔍 Fetching sitemap...');
    addLog(`Fetching sitemap for ${url}...`);

    try {
      const res = await fetch(`${API_BASE}/api/sitemap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, skipLoginCheck: skipCheck }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401 && data.error === 'auth_required') {
           setStatus(`🔐 ${data.reason} — Please log in to continue`);
           await startLogin(data.loginUrl || url);
           return;
        }
        throw new Error(data.error);
      }

      setStatus(`✅ Found ${data.pages.length} pages. Select which to analyze.`);
      addLog(`Sitemap found: ${data.pages.length} pages`, 'SUCCESS');
      const mapped = data.pages.map((p: any, i: number) => ({ id: `p${i}`, url: typeof p === 'string' ? p : (p.url || p.path || JSON.stringify(p)) }));
      setStreamedPages(mapped);
      setWizardStep(1); // Move to selection step
    } catch (err: any) {
      addLog(`Sitemap failed: ${err.message}`, 'ERROR');
      setStatus(`❌ Sitemap failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // ── Login: Confirm and capture cookies → auto re-discover ──
  const completeLogin = async () => {
    setStatus('⏳ Saving session...');

    try {
      const res = await fetch(`${API_BASE}/api/login-complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      // If the URL changed (e.g. from x.com to app.x.com), update it
      setSessionActive(true);
      if (data.redirectedTo && data.redirectedTo !== 'unknown') {
        const newUrl = data.redirectedTo;
        setUrl(newUrl);
        setStatus(`✅ Logged in! Switched to dashboard: ${newUrl}. Fetching sitemap...`);
        setTimeout(() => fetchSitemap(true), 500);
      } else {
        setStatus(`✅ Logged in successfully!`);
        await fetchSitemap(true);
      }
    } catch (err: any) {
      setStatus(`❌ ${err.message}`);
    }
  };

  const emergencyStop = async () => {
    setStatus('🚨 Requesting Emergency Stop...');
    try {
      const res = await fetch(`${API_BASE}/api/kill`, { method: 'POST' });
      const data = await res.json();
      setStatus(`🚨 ${data.message}`);
      setLoading(false);
      setGenerating(false);
      setProgress(0);
    } catch (err: any) {
      setStatus(`❌ Kill failed: ${err.message}`);
    }
  };

  const togglePage = (pageId: string) => {
    setSelectedPages(prev => {
      if (prev.includes(pageId)) return prev.filter(id => id !== pageId);
      return [...prev, pageId];
    });
  };

  const getSelectionIndex = (id: string) => {
    const idx = selectedPages.indexOf(id);
    return idx >= 0 ? idx + 1 : null;
  };

  // --- VIDEO PRODUCTION ---
  const generateVideo = async () => {
    setGenerating(true);
    setVideoUrl(null);
    setVideoError(null);
    setProgress(0);
    setStatus('🎬 Starting video production...');

    let domain = '';
    try {
      domain = new URL(url).hostname;
    } catch {
      const errMsg = 'Invalid or missing Target URL in Step 1. Please go back to Step 1 and provide the website URL before producing the video.';
      addLog(errMsg, 'ERROR');
      setStatus('❌ ' + errMsg);
      setVideoError(errMsg);
      setGenerating(false);
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/produce-scenes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain, scenes: builtScenes, jobId }),
      });

      if (!res.ok) {
        let errText = await res.text();
        try { errText = JSON.parse(errText).error || errText; } catch(e) {}
        throw new Error(`Server returned ${res.status}: ${errText}`);
      }

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          const text = decoder.decode(value);
          const lines = text.split('\n').filter(l => l.startsWith('data: '));

          for (const line of lines) {
            try {
              const data = JSON.parse(line.replace('data: ', ''));
              if (data.step === 'done') {
                setVideoUrl(`${API_BASE}${data.video}`);
                setStatus(`✅ Video ready! (${data.fileSizeMB} MB, ~${data.duration}s)`);
                setProgress(100);
              } else if (data.step === 'error') {
                setVideoError(data.detail);
                setStatus('');
              } else if (data.step === 'status') {
                setStatus(data.detail);
                if (data.progress !== undefined) setProgress(data.progress);
              }
            } catch (e) {
              console.error('Parse error:', e);
            }
          }
        }
      }
    } catch (err: any) {
      console.error(err);
      setVideoError(err.message);
      setStatus('');
    } finally {
      setGenerating(false);
    }
  };

  // ── Scene Builder: Gemini-Driven Dynamic Scene Recording ──
  const buildScenesSSE = async () => {
    if (!scenePrompt) {
      addLog('Please enter a scene prompt', 'ERROR');
      setStatus('⚠️ Please describe what you want the video to show.');
      return;
    }
    let domain = '';
    try {
      domain = new URL(url).hostname;
    } catch {
      addLog('Invalid URL provided.', 'ERROR');
      return;
    }

    const startUrl = url;

    setSceneBuildLoading(true);
    setBuiltScenes([]);
    setStatus('🎬 Scene Builder is working...');
    addLog(`Building scenes: "${scenePrompt}"`, 'AI');

    try {
      const res = await fetch(`${API_BASE}/api/build-scenes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: startUrl, domain, scenePrompt, maxScenes: sceneMaxCount, specificUrls: selectedPages, jobId }),
      });

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          const text = decoder.decode(value);
          const lines = text.split('\n').filter(l => l.startsWith('data: '));

          for (const line of lines) {
            try {
              const data = JSON.parse(line.replace('data: ', ''));
              if (data.jobId && !jobId) setJobId(data.jobId);

              if (data.step === 'scene') {
                // Upsert by sceneIndex to avoid duplicates
                setBuiltScenes(prev => {
                  const idx = prev.findIndex(s => s.sceneIndex === data.scene.sceneIndex);
                  if (idx >= 0) {
                    const updated = [...prev];
                    updated[idx] = { ...updated[idx], ...data.scene };
                    return updated;
                  }
                  return [...prev, data.scene];
                });
                addLog(`Scene ${data.scene.sceneIndex + 1} captured`, 'SUCCESS');
              } else if (data.step === 'question') {
                setActiveQuestion({ text: data.text, options: data.options || [] });
              } else if (data.step === 'status') {
                setStatus(data.detail);
                if (data.progress !== undefined) setProgress(data.progress);
              } else if (data.step === 'log') {
                addLog(data.message, 'AI');
              } else if (data.step === 'done') {
                setStatus(`✅ ${data.totalScenes} scenes built!`);
                addLog(`Scene Builder complete: ${data.totalScenes} scenes`, 'SUCCESS');
                setProgress(100);
              } else if (data.step === 'error') {
                addLog(`Scene Builder error: ${data.message}`, 'ERROR');
                setStatus(`❌ ${data.message}`);
              }
            } catch (e) {}
          }
        }
      }
    } catch (err: any) {
      setStatus(`❌ Scene Builder failed: ${err.message}`);
      addLog(`Scene Builder failed: ${err.message}`, 'ERROR');
    } finally {
      setSceneBuildLoading(false);
    }
  };

  // Scene reordering helpers
  const moveScene = (index: number, direction: 'up' | 'down') => {
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= builtScenes.length) return;
    const updated = [...builtScenes];
    [updated[index], updated[newIndex]] = [updated[newIndex], updated[index]];
    setBuiltScenes(updated);
  };

  const deleteScene = (index: number) => {
    setBuiltScenes(prev => prev.filter((_, i) => i !== index));
  };

  // Regenerate a single scene with user instruction
  const regenerateScene = async (sceneIdx: number) => {
    if (!sceneEditInstruction || sceneIdx === null) return;
    const domain = result?.domain || (url ? new URL(url).hostname : '');
    const scene = builtScenes[sceneIdx];
    if (!scene || !domain) return;

    setSceneBuildLoading(true);
    addLog(`Regenerating scene ${sceneIdx + 1}: "${sceneEditInstruction}"`, 'AI');

    try {
      const res = await fetch(`${API_BASE}/api/build-scenes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: scene.pageUrl,
          domain,
          scenePrompt: `${scenePrompt}\n\nSPECIFIC INSTRUCTION FOR THIS SCENE: ${sceneEditInstruction}`,
          maxScenes: 1,
          jobId
        }),
      });

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const text = decoder.decode(value);
          const lines = text.split('\n').filter(l => l.startsWith('data: '));
          for (const line of lines) {
            try {
              const data = JSON.parse(line.replace('data: ', ''));
              if (data.step === 'scene') {
                // Replace the scene at this index
                setBuiltScenes(prev => {
                  const updated = [...prev];
                  updated[sceneIdx] = { ...data.scene, sceneIndex: sceneIdx };
                  return updated;
                });
                addLog(`Scene ${sceneIdx + 1} regenerated!`, 'SUCCESS');
              } else if (data.step === 'log') {
                addLog(data.message, 'AI');
              }
            } catch {}
          }
        }
      }
      setSceneEditInstruction('');
    } catch (err: any) {
      addLog(`Regeneration failed: ${err.message}`, 'ERROR');
    } finally {
      setSceneBuildLoading(false);
    }
  };

  const submitAnswer = async (answer: string) => {
    if (!answer) return;
    setSubmittingAnswer(true);
    addLog(`Answering AI: "${answer}"`, 'INFO');
    try {
      await fetch(`${API_BASE}/api/scene-answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer, jobId }),
      });
      setActiveQuestion(null);
      setQuestionAnswerText('');
    } catch (e: any) {
      addLog(`Failed to submit answer: ${e.message}`, 'ERROR');
    } finally {
      setSubmittingAnswer(false);
    }
  };

  return (
    <div className="app-container" style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', background: '#f8fafc', overflowY: 'auto' }}>
      
      {/* ── Top Navigation Bar ── */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 40px', background: '#fff', borderBottom: '1px solid var(--border)', position: 'sticky', top: 0, zIndex: 10 }}>
        <div className="logo-section" style={{ marginBottom: 0 }}>
          <h1 style={{ cursor: 'pointer', margin: 0, fontSize: '20px' }} onClick={() => window.location.reload()}>GENROLL</h1>
        </div>
        
        <div style={{ display: 'flex', gap: '24px', alignItems: 'center' }}>
          {/* Step 1: Setup */}
          <div 
            onClick={() => setWizardStep(0)}
            style={{ 
              display: 'flex', alignItems: 'center', gap: '8px', 
              color: wizardStep === 0 ? 'var(--accent)' : 'var(--text-dim)', 
              fontWeight: wizardStep === 0 ? 700 : 500,
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}
            className="wizard-nav-item"
          >
            <div style={{ width: '24px', height: '24px', borderRadius: '50%', background: wizardStep === 0 ? 'var(--accent)' : '#e2e8f0', color: wizardStep === 0 ? '#fff' : 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px' }}>1</div>
            <span style={{ fontSize: '14px' }}>Setup</span>
          </div>

          <div style={{ width: '32px', height: '2px', background: 'var(--border)' }}></div>

          {/* Step 2: Discover */}
          <div 
            onClick={() => url && setWizardStep(1)}
            style={{ 
              display: 'flex', alignItems: 'center', gap: '8px', 
              color: wizardStep === 1 ? 'var(--accent)' : 'var(--text-dim)', 
              fontWeight: wizardStep === 1 ? 700 : 500,
              cursor: url ? 'pointer' : 'not-allowed',
              opacity: url ? 1 : 0.5,
              transition: 'all 0.2s'
            }}
            className="wizard-nav-item"
          >
            <div style={{ width: '24px', height: '24px', borderRadius: '50%', background: wizardStep === 1 ? 'var(--accent)' : '#e2e8f0', color: wizardStep === 1 ? '#fff' : 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px' }}>2</div>
            <span style={{ fontSize: '14px' }}>Discover</span>
          </div>

          <div style={{ width: '32px', height: '2px', background: 'var(--border)' }}></div>

          {/* Step 3: Scene Builder */}
          <div 
            onClick={() => (streamedPages.length > 0 || (result && result.analyses && result.analyses.length > 0)) && setWizardStep(2)}
            style={{ 
              display: 'flex', alignItems: 'center', gap: '8px', 
              color: wizardStep === 2 ? 'var(--accent)' : 'var(--text-dim)', 
              fontWeight: wizardStep === 2 ? 700 : 500,
              cursor: (streamedPages.length > 0 || (result && result.analyses && result.analyses.length > 0)) ? 'pointer' : 'not-allowed',
              opacity: (streamedPages.length > 0 || (result && result.analyses && result.analyses.length > 0)) ? 1 : 0.5,
              transition: 'all 0.2s'
            }}
            className="wizard-nav-item"
          >
            <div style={{ width: '24px', height: '24px', borderRadius: '50%', background: wizardStep === 2 ? 'var(--accent)' : '#e2e8f0', color: wizardStep === 2 ? '#fff' : 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px' }}>3</div>
            <span style={{ fontSize: '14px' }}>Scene Builder</span>
          </div>

          <div style={{ width: '32px', height: '2px', background: 'var(--border)' }}></div>

          {/* Step 4: Output */}
          <div 
            onClick={() => (videoUrl || builtScenes.length > 0) && setWizardStep(3)}
            style={{ 
              display: 'flex', alignItems: 'center', gap: '8px', 
              color: wizardStep === 3 ? 'var(--accent)' : 'var(--text-dim)', 
              fontWeight: wizardStep === 3 ? 700 : 500,
              cursor: (videoUrl || builtScenes.length > 0) ? 'pointer' : 'not-allowed',
              opacity: (videoUrl || builtScenes.length > 0) ? 1 : 0.5,
              transition: 'all 0.2s'
            }}
            className="wizard-nav-item"
          >
            <div style={{ width: '24px', height: '24px', borderRadius: '50%', background: wizardStep === 3 ? 'var(--accent)' : '#e2e8f0', color: wizardStep === 3 ? '#fff' : 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px' }}>4</div>
            <span style={{ fontSize: '14px' }}>Output</span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', justifyContent: 'flex-end', minWidth: '200px' }}>
           {sessionActive && (
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#059669', display: 'flex', alignItems: 'center', gap: '4px' }}>
                 <span style={{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: '#10b981' }}></span>
                 Session Active
              </div>
           )}
           {url && (
              <button 
                className="secondary-btn" 
                onClick={() => startLogin()}
                style={{ padding: '6px 12px', fontSize: '12px' }}
              >
                {sessionActive ? '🔄 Relogin' : '🔑 Log IN'}
              </button>
           )}
           <button 
             className="secondary-btn" 
             onClick={() => { window.localStorage.clear(); window.location.reload(); }}
             style={{ color: '#dc2626', borderColor: '#fee2e2', background: '#fef2f2', padding: '6px 12px', fontSize: '12px' }}
           >
             Clear All Data
           </button>
        </div>
      </header>

      {/* ── Main Wizard Content ── */}
      <main style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '40px 20px', width: '100%' }}>
        
        <div style={{ width: '100%', maxWidth: wizardStep === 2 ? '1000px' : '650px', transition: 'max-width 0.3s' }}>
          
          {/* STEP 0: SETUP */}
          {wizardStep === 0 && (
            <section className="section-card fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              <div style={{ textAlign: 'center', marginBottom: '16px' }}>
                <h2 style={{ fontSize: '28px', marginBottom: '8px' }}>Let's get started</h2>
                <p style={{ color: 'var(--text-dim)' }}>Enter your app details to prepare the agent.</p>
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-dim)', marginBottom: '8px', display: 'block' }}>APP DASHBOARD URL</label>
                <input 
                  type="url" 
                  autoFocus
                  value={url} 
                  onChange={e => setUrl(e.target.value)} 
                  placeholder="https://app.example.com/dashboard"
                  style={{ width: '100%', background: '#fff', border: '1px solid var(--border)', borderRadius: '12px', padding: '16px', fontSize: '16px', outline: 'none', boxShadow: '0 1px 2px rgba(0,0,0,0.02)' }}
                />
              </div>

              <div style={{ padding: '20px', background: 'var(--surface-muted)', borderRadius: '12px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 600 }}>Authentication (Optional)</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-dim)' }}>Log in so the agent can access internal pages.</div>
                  </div>
                  <button className="secondary-btn" onClick={() => startLogin()} disabled={!url} style={{ background: '#fff' }}>
                    🔑 Open Login Page
                  </button>
                </div>

                {(loginState === 'detected' || loginState === 'browser-open') && (
                  <div className="login-prompt-card fade-in" style={{ padding: '16px', background: 'var(--accent-soft)', borderRadius: '8px', border: '1px solid var(--accent)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                     <div style={{ fontWeight: 600, color: 'var(--accent)', fontSize: '14px' }}>🔐 {loginReason || 'Login Required'}</div>
                     <p style={{ fontSize: '13px', color: 'var(--text-dim)', margin: 0 }}>
                       {loginState === 'detected' ? 'Click the button above to open a browser.' : 'Log in within the visible browser, then click below.'}
                     </p>
                     {loginState === 'browser-open' && (
                       <button className="primary-btn" onClick={() => completeLogin()} style={{ justifyContent: 'center', background: '#059669', padding: '10px' }}>✅ I'm Logged In</button>
                     )}
                  </div>
                )}
              </div>

              <div style={{ padding: '20px', background: 'var(--surface-muted)', borderRadius: '12px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                 <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 600 }}>Agent Visibility</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-dim)' }}>Watch the AI work in a real browser window.</div>
                    </div>
                    <label className="toggle">
                       <input type="checkbox" checked={!headless} onChange={(e) => updateHeadless(!e.target.checked)} />
                       <span className="toggle-slider"></span>
                    </label>
                 </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', marginTop: '24px' }}>
                 <button 
                   className="primary-btn pulse" 
                   style={{ padding: '24px 48px', fontSize: '18px', width: '100%', justifyContent: 'center', fontWeight: 'bold', background: 'linear-gradient(135deg, var(--accent), #4f46e5)' }} 
                   disabled={!url || loading} 
                   onClick={() => fetchSitemap(true)}
                 >
                   {loading ? 'Discovering...' : '🚀 DISCOVER PAGES NOW'}
                 </button>
              </div>
            </section>
          )}

          {/* STEP 1: DISCOVER/SITEMAP */}
          {wizardStep === 1 && (
            <div className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              <button className="secondary-btn" onClick={() => setWizardStep(0)} style={{ alignSelf: 'flex-start', border: 'none', background: 'transparent', padding: 0 }}>
                ← Back to Setup
              </button>

              <section className="section-card">
                <h2 style={{ fontSize: '24px', marginBottom: '8px' }}>Select Pages</h2>
                <p style={{ color: 'var(--text-dim)', marginBottom: '24px' }}>Choose which pages the agent should interact with for the video sequences.</p>
                
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '400px', overflowY: 'auto', paddingRight: '8px' }}>
                  {streamedPages.map((page) => {
                    const idx = getSelectionIndex(page.id);
                    const isSelected = idx !== null;
                    return (
                      <div 
                        key={page.id}
                        onClick={() => togglePage(page.id)}
                        style={{ 
                          display: 'flex', alignItems: 'center', padding: '16px', background: isSelected ? '#f0fdf4' : '#fff', 
                          border: `1px solid ${isSelected ? '#86efac' : 'var(--border)'}`, borderRadius: '12px', cursor: 'pointer',
                          transition: 'all 0.2s',
                          gap: '16px'
                        }}
                      >
                        <div style={{ width: '24px', height: '24px', borderRadius: '6px', border: `2px solid ${isSelected ? '#10b981' : '#cbd5e1'}`, background: isSelected ? '#10b981' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {isSelected && <span style={{ color: '#fff', fontSize: '14px', fontWeight: 'bold' }}>✓</span>}
                        </div>
                        <div style={{ flexGrow: 1, overflow: 'hidden' }}>
                          <div style={{ fontWeight: 600, color: isSelected ? '#065f46' : 'inherit', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                            {page.url}
                          </div>
                        </div>
                        {isSelected && (
                          <div style={{ background: '#10b981', color: '#fff', fontSize: '11px', fontWeight: 800, padding: '4px 8px', borderRadius: '12px' }}>
                            ORDER #{idx}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {streamedPages.length === 0 && (
                    <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-dim)' }}>
                      No pages discovered. Try reloading.
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '24px' }}>
                  <button className="primary-btn" style={{ padding: '16px 32px' }} disabled={selectedPages.length === 0} onClick={() => setWizardStep(2)}>
                    Launch Scene Builder →
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* STEP 2: SCENE BUILDER */}
          {wizardStep === 2 && (
            <div className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              
              <button className="secondary-btn" onClick={() => setWizardStep(1)} style={{ alignSelf: 'flex-start', border: 'none', background: 'transparent', padding: 0 }}>
                ← Back to Selection
              </button>

              <section className="section-card">
                <h2 style={{ fontSize: '24px', marginBottom: '8px' }}>Scene Builder</h2>
                <p style={{ color: 'var(--text-dim)', marginBottom: '24px' }}>Describe your video flow. The AI will interact directly with your app to record it.</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div>
                  <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-dim)', marginBottom: '8px', display: 'block' }}>VIDEO INSTRUCTIONS (PROMPT)</label>
                  <textarea 
                   style={{ width: '100%', height: '120px', padding: '16px', borderRadius: '12px', border: '1px solid var(--border)', font: 'inherit', outline: 'none', background: '#fff', fontSize: '15px', lineHeight: '1.6' }}
                   value={scenePrompt}
                   onChange={e => setScenePrompt(e.target.value)}
                   placeholder="e.g. Explain how to create a comment-to-DM automation for a coffee shop owner..."
                   disabled={sceneBuildLoading}
                  />
                </div>
                
                <div style={{ display: 'flex', gap: '24px', alignItems: 'center' }}>
                   <div style={{ flexGrow: 1 }}>
                     <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                       <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--accent)' }}>MAX SCENES</label>
                       <span style={{ fontSize: '13px', color: 'var(--text-dim)', fontWeight: 600 }}>{sceneMaxCount} scenes</span>
                     </div>
                     <input type="range" min="2" max="10" value={sceneMaxCount} onChange={e => setSceneMaxCount(parseInt(e.target.value))} style={{ width: '100%', accentColor: 'var(--accent)' }} />
                   </div>
                   
                   <button className="primary-btn" style={{ padding: '16px 32px', justifyContent: 'center', whiteSpace: 'nowrap', fontSize: '16px' }} onClick={buildScenesSSE} disabled={sceneBuildLoading || !scenePrompt || !url}>
                     {sceneBuildLoading ? '🎬 Recording in progress...' : builtScenes.length > 0 ? '🔄 Re-Record Video' : '🎬 Start Recording'}
                   </button>
                 </div>
              </div>
            </section>

             {builtScenes.length > 0 && (
               <div className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ margin: 0 }}>🎞️ {builtScenes.length} Scenes</h3>
                    <span style={{ fontSize: '12px', color: 'var(--text-dim)' }}>Click a scene to preview & edit</span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    {builtScenes.map((scene, i) => (
                      <div key={i} style={{ display: 'flex', gap: '20px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '12px', padding: '16px' }}>
                        
                        {/* LEFT: Video Thumbnail */}
                        <div style={{ width: '220px', flexShrink: 0 }}>
                          <div 
                            className="screenshot-container" 
                            style={{ borderRadius: '8px', overflow: 'hidden', cursor: 'pointer', position: 'relative' }}
                            onClick={() => setPreviewScene(i)}
                            title="Click to preview video & regenerate"
                          >
                            <img src={`${API_BASE}${scene.previewScreenshot}`} alt={`Scene ${i+1}`} style={{ width: '100%', display: 'block' }} />
                            <div className="order-badge">#{i+1}</div>
                            <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: '36px', height: '36px', background: 'rgba(0,0,0,0.6)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontSize: '14px' }}>
                              ▶
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '4px', marginTop: '12px' }}>
                            <button onClick={(e) => { e.stopPropagation(); moveScene(i, 'up'); }} disabled={i === 0} className="secondary-btn" style={{ padding: '4px 8px', fontSize: '12px', opacity: i === 0 ? 0.3 : 1 }}>↑</button>
                            <button onClick={(e) => { e.stopPropagation(); moveScene(i, 'down'); }} disabled={i === builtScenes.length - 1} className="secondary-btn" style={{ padding: '4px 8px', fontSize: '12px', opacity: i === builtScenes.length - 1 ? 0.3 : 1 }}>↓</button>
                            <button onClick={(e) => { e.stopPropagation(); deleteScene(i); }} className="secondary-btn" style={{ padding: '4px 8px', fontSize: '12px', color: '#dc2626', background: '#fff1f1', border: 'none', marginLeft: 'auto' }}>✕</button>
                          </div>
                        </div>

                        {/* RIGHT: Audio Script & Actions */}
                        <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
                          <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--accent)', marginBottom: '8px' }}>AUDIO SCRIPT (NARRATION)</label>
                          <textarea
                            style={{ width: '100%', height: '80px', padding: '12px', borderRadius: '8px', border: '1px solid var(--border)', font: 'inherit', resize: 'vertical', fontSize: '14px', lineHeight: '1.5' }}
                            value={scene.narration}
                            onChange={(e) => {
                              const newNarration = e.target.value;
                              setBuiltScenes(prev => {
                                const updated = [...prev];
                                updated[i].narration = newNarration;
                                return updated;
                              });
                            }}
                          />
                          
                          <div style={{ marginTop: '16px' }}>
                            <label style={{ fontSize: '10px', fontWeight: 800, color: 'var(--text-dim)', marginBottom: '6px', display: 'block', textTransform: 'uppercase' }}>On-Screen Actions ({scene.actions.length})</label>
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              {scene.actions.map((a, j) => (
                                <span key={j} style={{ fontSize: '11px', padding: '4px 8px', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '4px', color: '#0369a1', fontWeight: 600 }}>
                                  {a.type.toUpperCase()}: {a.description}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>

                      </div>
                    ))}
                  </div>

                  <button className="primary-btn" style={{ width: '100%', padding: '18px', justifyContent: 'center', fontSize: '16px', background: '#10b981' }} onClick={() => { generateVideo(); setWizardStep(3); }} disabled={generating || sceneBuildLoading || builtScenes.length === 0}>
                    {generating ? '🎬 Producing Final Video...' : `Continue to Production (${builtScenes.length} scenes) →`}
                  </button>
               </div>
             )}
            </div>
          )}

        {/* Scene Preview Popup */}
        {previewScene !== null && builtScenes[previewScene] && (
          <div className="modal-overlay" onClick={() => setPreviewScene(null)}>
            <div className="modal-card fade-in" style={{ maxWidth: '800px', maxHeight: '90vh', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ padding: '4px 10px', borderRadius: '6px', background: 'var(--accent)', color: 'white', fontWeight: '800', fontSize: '11px' }}>SCENE {previewScene + 1}</div>
                  <span style={{ fontSize: '12px', color: 'var(--text-dim)' }}>{builtScenes[previewScene].pageUrl}</span>
                </div>
                <button onClick={() => setPreviewScene(null)} style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: 'var(--text-dim)' }}>✕</button>
              </div>

              <div style={{ width: '100%', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border)', marginBottom: '20px', background: '#000' }}>
                {builtScenes[previewScene].previewVideo ? (
                  <video 
                    src={`${API_BASE}${builtScenes[previewScene].previewVideo}`} 
                    controls 
                    autoPlay 
                    loop
                    style={{ width: '100%', display: 'block' }} 
                  />
                ) : (
                  <img src={`${API_BASE}${builtScenes[previewScene].previewScreenshot}`} alt="" style={{ width: '100%', display: 'block' }} />
                )}
              </div>

              <label style={{ display: 'block', fontSize: '10px', fontWeight: 800, color: 'var(--accent)', marginBottom: '6px' }}>NARRATION</label>
              <textarea
                value={builtScenes[previewScene].narration}
                onChange={e => {
                  const updated = [...builtScenes];
                  updated[previewScene] = { ...updated[previewScene], narration: e.target.value };
                  setBuiltScenes(updated);
                }}
                style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid var(--border)', font: 'inherit', background: '#fff', outline: 'none', resize: 'none', fontSize: '14px', lineHeight: '1.6', height: '70px', marginBottom: '16px' }}
              />

              <label style={{ display: 'block', fontSize: '10px', fontWeight: 800, color: 'var(--accent)', marginBottom: '6px' }}>ACTIONS</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '20px' }}>
                {builtScenes[previewScene].actions.map((act, j) => (
                  <div key={j} style={{ fontSize: '11px', padding: '5px 10px', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '6px', color: '#0369a1' }}>
                    <span style={{ fontWeight: 800, textTransform: 'uppercase', fontSize: '9px', marginRight: '4px' }}>{act.type}</span>
                    {act.description}
                  </div>
                ))}
              </div>

              <div style={{ background: 'var(--bg)', borderRadius: '12px', padding: '16px', border: '1px solid var(--border)' }}>
                <label style={{ display: 'block', fontSize: '10px', fontWeight: 800, color: 'var(--accent)', marginBottom: '6px' }}>🔄 REGENERATE THIS SCENE</label>
                <p style={{ fontSize: '12px', color: 'var(--text-dim)', marginBottom: '10px' }}>Give Gemini specific instructions to change this scene.</p>
                <textarea
                  value={sceneEditInstruction}
                  onChange={e => setSceneEditInstruction(e.target.value)}
                  style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border)', font: 'inherit', background: '#fff', outline: 'none', resize: 'none', fontSize: '13px', height: '60px', marginBottom: '10px' }}
                  placeholder="e.g. Select 'Any Option' instead of 'Specific Keywords' for the trigger type"
                />
                <button className="primary-btn" style={{ width: '100%', padding: '12px', justifyContent: 'center', fontSize: '13px' }} onClick={() => regenerateScene(previewScene)} disabled={sceneBuildLoading || !sceneEditInstruction}>
                  {sceneBuildLoading ? 'Regenerating...' : '🔄 Regenerate Scene'}
                </button>
              </div>
            </div>
          </div>
        )}


        {/* Interactive Question Modal */}
        {activeQuestion !== null && (
          <div className="modal-overlay" style={{ background: 'rgba(0,0,0,0.8)', zIndex: 9999 }}>
            <div className="modal-card fade-in" style={{ maxWidth: '500px', width: '100%', padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
               <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                 <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px' }}>🤖</div>
                 <div>
                   <h3 style={{ margin: 0, fontSize: '18px' }}>The AI needs your help</h3>
                   <div style={{ fontSize: '12px', color: 'var(--text-dim)' }}>To continue recording scenes, please provide context.</div>
                 </div>
               </div>

               <div style={{ padding: '16px', background: 'var(--bg)', borderRadius: '12px', border: '1px solid var(--border)', fontSize: '15px', fontWeight: 500 }}>
                 "{activeQuestion.text}"
               </div>

               {activeQuestion.options && activeQuestion.options.length > 0 && (
                 <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                   <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-dim)' }}>QUICK SELECT</label>
                   {activeQuestion.options.map((opt, i) => (
                     <button
                       key={i}
                       className="secondary-btn"
                       style={{ padding: '12px 16px', justifyContent: 'flex-start', fontSize: '14px', background: '#fff', textAlign: 'left' }}
                       onClick={() => submitAnswer(opt)}
                       disabled={submittingAnswer}
                     >
                       {opt}
                     </button>
                   ))}
                   <div style={{ textAlign: 'center', fontSize: '11px', color: 'var(--text-dim)', margin: '8px 0' }}>— OR —</div>
                 </div>
               )}

               <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                 <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-dim)' }}>CUSTOM ANSWER</label>
                 <textarea
                   style={{ width: '100%', height: '80px', padding: '12px', borderRadius: '8px', border: '1px solid var(--border)', font: 'inherit', resize: 'none' }}
                   placeholder="Type your answer or instruction here..."
                   value={questionAnswerText}
                   onChange={e => setQuestionAnswerText(e.target.value)}
                   disabled={submittingAnswer}
                 />
                 <button 
                   className="primary-btn" 
                   style={{ justifyContent: 'center', padding: '14px' }} 
                   onClick={() => submitAnswer(questionAnswerText)}
                   disabled={submittingAnswer || !questionAnswerText.trim()}
                 >
                   {submittingAnswer ? 'Sending...' : 'Send Answer & Continue'}
                 </button>
               </div>
            </div>
          </div>
        )}


        {/* STEP 3: OUTPUT */}
        {wizardStep === 3 && (
          <div className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '24px', width: '100%', maxWidth: '800px', margin: '0 auto' }}>
            <button className="secondary-btn" onClick={() => setWizardStep(2)} style={{ alignSelf: 'flex-start', border: 'none', background: 'transparent', padding: 0 }}>
              ← Back to Scenes
            </button>
            
            {!videoUrl && !videoError && (
              <section className="section-card fade-in" style={{ textAlign: 'center', padding: '60px 20px' }}>
                <div className="spinner" style={{ margin: '0 auto 20px', width: '40px', height: '40px', border: '4px solid var(--accent-soft)', borderTopColor: 'var(--accent)', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
                <h3 style={{ fontSize: '20px', marginBottom: '8px' }}>Producing Final Video...</h3>
                <p style={{ color: 'var(--text-dim)', maxWidth: '400px', margin: '0 auto' }}>We are generating the voiceover and stitching all your scenes together.</p>
              </section>
            )}

            {videoError && (
              <section className="section-card fade-in" style={{ textAlign: 'center', padding: '60px 20px', border: '2px solid #ef4444' }}>
                <div style={{ fontSize: '48px', marginBottom: '16px' }}>❌</div>
                <h3 style={{ fontSize: '20px', marginBottom: '8px', color: '#ef4444' }}>Production Failed</h3>
                <p style={{ color: '#7f1d1d', maxWidth: '600px', margin: '0 auto', marginBottom: '24px', padding: '12px', background: '#fef2f2', borderRadius: '8px', border: '1px solid #fecaca', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{videoError}</p>
                <button className="primary-btn" onClick={generateVideo} style={{ margin: '0 auto', background: '#ef4444' }}>🔄 Retry Production</button>
              </section>
            )}

            {videoUrl && (
              <section className="section-card fade-in" style={{ textAlign: 'center', background: '#000', overflow: 'hidden', padding: 0, borderRadius: '16px' }}>
                <div style={{ padding: '24px', background: '#111', borderBottom: '1px solid #333', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                   <h2 style={{ color: '#fff', fontSize: '20px', margin: 0 }}>Final Render Complete</h2>
                   <a href={`${API_BASE}${videoUrl}`} download className="primary-btn" style={{ background: 'var(--accent)', textDecoration: 'none' }}>⬇️ Download MP4</a>
                </div>
                <video 
                  controls 
                  src={`${API_BASE}${videoUrl}?t=${Date.now()}`} 
                  style={{ width: '100%', maxHeight: '60vh', display: 'block' }}
                />
              </section>
            )}
          </div>
        )}
        </div>
      </main>

      {/* Floating Status Bar */}
      {status && (loading || generating || sceneBuildLoading) && (
        <div className="status-bar fade-in">
           <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flexGrow: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div className="progress-circle"></div>
                <div style={{ fontSize: '14px', fontWeight: 600 }}>{status}</div>
              </div>
              {(progress > 0 && progress < 100) && (
                <div className="progress-container">
                  <div className="progress-bar-fill" style={{ width: `${progress}%` }}></div>
                </div>
              )}
           </div>
           <button onClick={emergencyStop} style={{ background: '#fee2e2', color: '#dc2626', border: 'none', padding: '6px 12px', borderRadius: '8px', fontWeight: 'bold', fontSize: '11px', cursor: 'pointer' }}>STOP</button>
        </div>
      )}

      {/* Login Wall Modal */}
      {loginState !== 'idle' && loginState !== 'logged-in' && (
        <div className="modal-overlay">
           <div className="modal-card fade-in" style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '48px', marginBottom: '16px' }}>🔐</div>
              <h2>Login Required</h2>
              <p style={{ color: 'var(--text-dim)', marginBottom: '32px' }}>{loginReason || "Please authenticate to access the dashboard."}</p>
              
              {loginState === 'detected' ? (
                <button className="primary-btn" style={{ width: '100%', justifyContent: 'center' }} onClick={() => startLogin()}>Launch Secure Browser</button>
              ) : (
                <div style={{ display: 'flex', gap: '12px' }}>
                  <button className="primary-btn" style={{ flexGrow: 1, background: '#22c55e', justifyContent: 'center' }} onClick={completeLogin}>I'm Logged In</button>
                  <button className="secondary-btn" style={{ flexGrow: 1, justifyContent: 'center' }} onClick={() => setLoginState('idle')}>Cancel</button>
                </div>
              )}
           </div>
        </div>
      )}

      <style>{`
        @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
      `}</style>

      {/* ── Backend Status Dropdown / Bottom Terminal ── */}
      <div style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          background: '#1e1e1e',
          color: '#d4d4d4',
          borderTop: '1px solid #333',
          zIndex: 100,
          fontFamily: 'monospace',
          transition: 'height 0.3s',
          height: isTerminalOpen ? '300px' : '40px',
          display: 'flex',
          flexDirection: 'column'
      }}>
          <div 
             style={{ padding: '0 20px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', background: '#252526', borderBottom: isTerminalOpen ? '1px solid #333' : 'none' }}
             onClick={() => setIsTerminalOpen(!isTerminalOpen)}
          >
             <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                 <span style={{ color: '#4ade80', fontWeight: 'bold' }}>TERMINAL</span>
                 <span style={{ fontSize: '12px', color: '#888' }}>{systemLogs.length} events logged</span>
             </div>
             <div style={{ fontSize: '12px', color: '#888' }}>
                {isTerminalOpen ? '▼ Collapse' : '▲ Expand'}
             </div>
          </div>
          
          {isTerminalOpen && (
              <div className="terminal-content" style={{ flexGrow: 1, padding: '16px 20px', overflowY: 'auto', fontSize: '13px', lineHeight: '1.6', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                 {systemLogs.map((log, i) => (
                    <div key={i} style={{ display: 'flex', gap: '12px' }}>
                       <span style={{ color: '#888', flexShrink: 0 }}>[{log.time}]</span>
                       <span style={{ 
                           color: log.level === 'ERROR' ? '#ef4444' : 
                                  log.level === 'SUCCESS' ? '#22c55e' : 
                                  log.level === 'AI' ? '#c084fc' : '#d4d4d4',
                           fontWeight: log.level !== 'INFO' ? 700 : 400
                       }}>
                         {log.level !== 'INFO' ? `[${log.level}] ` : ''}{log.msg}
                       </span>
                    </div>
                 ))}
                 {systemLogs.length === 0 && <div style={{ color: '#666' }}>Waiting for logs...</div>}
              </div>
          )}
      </div>

      <style>{`
        .terminal-content { scroll-behavior: smooth; }
      `}</style>
    </div>
  );
}

export default function Root() {
  return (
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}
