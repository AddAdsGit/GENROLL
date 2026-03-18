import { useState, useEffect } from 'react';
import './App.css';

const API_BASE = 'http://localhost:3001';

interface RecordingAction {
  type: 'click' | 'scroll' | 'wait' | 'navigate' | 'type' | 'subtitle' | 'mouse-move';
  selector?: string;
  value?: string;
  duration?: number;
  description: string;
}

interface ScriptSegment {
  pageId?: string;
  pageTitle: string;
  narration: string;
  duration: number;
  actions: string[];
  focusElementSelector?: string;
}


interface UIElement {
  type: string;
  label: string;
  description: string;
  selector: string;
}

interface PageResult {
  id: string;
  url: string;
  title: string;
  path: string;
  screenshot: string;
  purpose: string;
  tag: 'feature-rich' | 'simple' | 'login-required';
  elements: number;
  actions: number;
  interactiveElements: UIElement[];
  suggestedActions: string[];
  isExploreResult?: boolean;
  parentUrl?: string;
}

interface PageAnalysis {
  page: {
    url: string;
    path: string;
    id: string;
    screenshotPath: string;
  };
  purpose: string;
  tag: string;
  interactiveElements: UIElement[];
  suggestedActions: string[];
  intent?: string;
  explorationContext?: string;
}

interface DiscoverResult {
  domain: string;
  totalPages: number;
  analyzedPages: number;
  pages: PageResult[];
  analyses: PageAnalysis[];
}

interface VideoScript {
  title: string;
  tone: string;
  targetAudience: string;
  segments: ScriptSegment[];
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
    return stickyValue !== null ? JSON.parse(stickyValue) : defaultValue;
  });

  useEffect(() => {
    window.localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);

  return [value, setValue];
}

function App() {
  const [url, setUrl] = useStickyState('', 'genroll_url');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useStickyState('Ready to discover...', 'genroll_status');
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useStickyState<DiscoverResult | null>(null, 'genroll_result');
  const [selectedPages, setSelectedPages] = useStickyState<string[]>([], 'genroll_selected_pages');
  const [prompt, setPrompt] = useStickyState('', 'genroll_prompt');
  const [videoUrl, setVideoUrl] = useStickyState('', 'genroll_video_url');
  const [generating, setGenerating] = useState(false);

  // Settings
  const [headless, setHeadless] = useState(true);

  // Level 1 + Level 2 storage
  const [streamedPages, setStreamedPages] = useStickyState<PageResult[]>([], 'genroll_streamed_pages');
  const [exploringPage, setExploringPage] = useState<PageResult | null>(null);
  const [explorePrompt, setExplorePrompt] = useStickyState('', 'genroll_explore_prompt');
  const [exploreMaxSteps, setExploreMaxSteps] = useStickyState(3, 'genroll_explore_steps');
  const [systemLogs, setSystemLogs] = useStickyState<{ time: string, level: string, msg: string }[]>([], 'genroll_logs');

  // Level 1 Sitemap
  const [sitemap, setSitemap] = useStickyState<any[]>([], 'genroll_sitemap');
  const [selectedSitemapUrls, setSelectedSitemapUrls] = useStickyState<string[]>([], 'genroll_sitemap_selected');
  const [sitemapLoading, setSitemapLoading] = useState(false);
  const [sitemapSearch, setSitemapSearch] = useState('');

  // Phase 3: Persona / Action
  const [personaText, setPersonaText] = useStickyState('', 'genroll_persona_text');
  const [actionText, setActionText] = useStickyState('', 'genroll_action_text');
  const [selectedElementHints, setSelectedElementHints] = useStickyState<string[]>([], 'genroll_element_hints');

  const addLog = (msg: string, level: 'INFO' | 'SUCCESS' | 'ERROR' | 'AI' = 'INFO') => {
    setSystemLogs(prev => [...prev, {
      time: new Date().toLocaleTimeString(),
      level,
      msg
    }].slice(-50)); // Keep last 50
  };

  const clearLogs = () => {
    setSystemLogs([]);
    addLog('System activity cleared', 'SUCCESS');
  };

  // Login (auto-detect flow)
  const [loginState, setLoginState] = useState<'idle' | 'detected' | 'browser-open' | 'logged-in'>('idle');
  const [loginReason, setLoginReason] = useState('');

  // Script editor
  const [scriptPreview, setScriptPreview] = useStickyState<VideoScript | null>(null, 'genroll_script_preview');
  const [scriptLoading, setScriptLoading] = useState(false);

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

  // ── Sitemap: Fast discovery ──
  const fetchSitemap = async (skipCheck = false) => {
    if (!url) return;
    setSitemapLoading(true);
    setSitemap([]);
    setResult(null);
    setStreamedPages([]);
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
           setLoginState('detected');
           setLoginReason(data.reason);
           setStatus(`🔐 ${data.reason} — Please log in to continue`);
           await startLogin(data.loginUrl || url);
           return;
        }
        throw new Error(data.error);
      }

      setSitemap(data.pages);
      // Auto-select first few
      setSelectedSitemapUrls(data.pages.slice(0, 5).map((p: any) => p.url));
      setStatus(`✅ Found ${data.pages.length} pages. Select which to analyze.`);
      addLog(`Sitemap found: ${data.pages.length} pages`, 'SUCCESS');
    } catch (err: any) {
      addLog(`Sitemap failed: ${err.message}`, 'ERROR');
      setStatus(`❌ Sitemap failed: ${err.message}`);
    } finally {
      setSitemapLoading(false);
    }
  };

  // ── Discover: SSE Streaming ──
  const discover = async (skipLoginCheck = false, specificUrls?: string[]) => {
    if (!url && !specificUrls) return;
    setLoading(true);
    setStatus('🔍 Starting discovery...');
    setResult(null);
    setStreamedPages([]);
    setVideoUrl('');
    setScriptPreview(null);
    setProgress(0);

    try {
      const res = await fetch(`${API_BASE}/api/discover-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, skipLoginCheck, headless, specificUrls }),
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
              
              if (data.step === 'init') {
                setResult({ domain: data.domain, pages: [], totalPages: 0, analyzedPages: 0, analyses: [] });
              } else if (data.step === 'status') {
                setStatus(data.detail);
                if (data.progress !== undefined) setProgress(data.progress);
              } else if (data.step === 'analyzed') {
                setStreamedPages(prev => [...prev, data.page]);
                // Store the analysis object as well
                setResult(prev => {
                   if (!prev) return prev;
                   return {
                     ...prev,
                     analyses: [...(prev.analyses || []), data.page]
                   };
                });
                // Auto-select feature-rich pages
                if (data.page.tag === 'feature-rich') {
                  setSelectedPages(prev => prev.includes(data.page.id) ? prev : [...prev, data.page.id]);
                }
              } else if (data.step === 'auth_required') {
                setLoginState('detected');
                setLoginReason(data.reason);
                setStatus(`🔐 ${data.reason} — Please log in to continue`);
                await startLogin(data.loginUrl || url);
                return;
              } else if (data.step === 'done') {
                setStatus(`✅ Discovery complete on ${data.domain || 'domain'}`);
                addLog(`Discovery complete: Found ${data.domain}`, 'SUCCESS');
                setProgress(100);
              }
            } catch (e: any) {
              addLog(`Parse error: ${e.message}`, 'ERROR');
              console.error('Parse error:', e);
            }
          }
        }
      }
    } catch (err: any) {
      setStatus(`❌ Error: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // ── Explore: Prompt-Driven Level 2 ──
  const explore = async () => {
    if (!exploringPage || !actionText) {
      addLog('Missing action text for exploration', 'ERROR');
      return;
    }
    const parentUrl = exploringPage.url;
    setLoading(true);
    setStatus(`🧭 Exploring: ${explorePrompt}...`);
    
    try {
      const customPrompt = `
Goal: ${actionText}
Persona/Audience: ${personaText}
${selectedElementHints.length > 0 ? `Important Elements to consider interacting with:
${selectedElementHints.join(', ')}` : ''}
      `.trim();

      const res = await fetch(`${API_BASE}/api/explore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          url: parentUrl, 
          prompt: customPrompt, 
          domain: result?.domain || new URL(url).hostname || 'unknown', 
          maxSteps: exploreMaxSteps,
          persona: { name: 'Custom User', description: personaText }
        }),
      });

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();

      if (reader) {
        addLog('📡 Starting exploration agent...', 'INFO');
        setExploringPage(null); // Close modal
        setExplorePrompt('');
        
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
 
          const text = decoder.decode(value);
          const lines = text.split('\n').filter(l => l.startsWith('data: '));
 
          for (const line of lines) {
            try {
              const data = JSON.parse(line.replace('data: ', ''));
              if (data.step === 'status') {
                setStatus(data.detail);
                if (data.progress !== undefined) setProgress(data.progress);
                addLog(data.detail, 'INFO');
              } else if (data.step === 'log') {
                addLog(data.message, 'AI');
              } else if (data.step === 'analyzed') {
                setStreamedPages(prev => [...prev, data.page]);
                setSelectedPages(prev => prev.includes(data.page.id) ? prev : [...prev, data.page.id]);
                
                // CRITICAL: Also update the local result.analyses so the Script Editor can see the elements!
                setResult(prev => {
                  if (!prev) return prev;
                  // Construct a PageAnalysis object matching the schema
                  const newAnalysis = {
                    page: {
                      url: data.page.url,
                      path: data.page.path,
                      id: data.page.id,
                      screenshotPath: data.page.screenshotPath || data.page.id
                    },
                    purpose: data.page.purpose,
                    tag: data.page.tag,
                    interactiveElements: data.page.interactiveElements || [],
                    suggestedActions: data.page.suggestedActions || [],
                    intent: data.page.intent,
                    explorationContext: data.page.explorationContext
                  };
                  return {
                    ...prev,
                    analyses: [...(prev.analyses || []), newAnalysis]
                  };
                });
                
                addLog(`Captured: ${data.page.title || data.page.path}`, 'SUCCESS');
              } else if (data.step === 'auth_required') {
                setLoginState('detected');
                setLoginReason(data.reason);
                setStatus(`🔐 ${data.reason} — Please log in to continue`);
                startLogin(data.loginUrl);
                return; // Stop exploration
              }
            } catch (e) { }
          }
        }
        setStatus('✅ Exploration complete!');
      } else {
        throw new Error('Could not connect to exploration stream.');
      }
    } catch (err: any) {
      console.error('Explore failed:', err);
      setStatus(`❌ Explore failed: ${err.message}`);
      addLog(`Explore failed: ${err.message}`, 'ERROR');
    } finally {
      setLoading(false);
    }
  };

  // ── Login: Open headed browser ──
  const startLogin = async (loginUrl?: string) => {
    const targetUrl = loginUrl || url;
    if (!targetUrl) return;
    setLoginState('browser-open');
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
      setLoginState('idle');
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

      setLoginState('logged-in');
      
      // If the URL changed (e.g. from x.com to app.x.com), update it and fetch sitemap
      if (data.redirectedTo && data.redirectedTo !== 'unknown') {
        const newUrl = data.redirectedTo;
        setUrl(newUrl);
        setStatus(`✅ Logged in! Switched to dashboard: ${newUrl}. Fetching sitemap...`);
        // We use a small timeout to let the state update settle, then fetch sitemap manually
        setTimeout(() => {
          fetchSitemap(true); // Pass skipLoginCheck: true
        }, 500);
      } else {
        setStatus(`✅ Logged in! Re-discovering pages...`);
        await fetchSitemap(true); // Pass skipLoginCheck: true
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
      setScriptLoading(false);
      setProgress(0);
    } catch (err: any) {
      setStatus(`❌ Kill failed: ${err.message}`);
    }
  };

  const togglePage = (pageId: string) => {
    setSelectedPages(prev => {
      if (prev.includes(pageId)) {
        return prev.filter(id => id !== pageId);
      } else {
        return [...prev, pageId];
      }
    });
  };

  const getSelectionIndex = (id: string) => {
    const idx = selectedPages.indexOf(id);
    return idx >= 0 ? idx + 1 : null;
  };

  // ── Generate Script (preview only) ──
  const generateScriptPreview = async () => {
    if (selectedPages.length === 0) {
      addLog('No pages selected for script generation', 'ERROR');
      setStatus('⚠️ Please select at least one page first.');
      return;
    }
    if (!prompt) {
      addLog('Missing project prompt', 'ERROR');
      setStatus('⚠️ Please describe your story goal first.');
      return;
    }
    setScriptLoading(true);
    setStatus('✍️ Generating script...');

    try {
      const res = await fetch(`${API_BASE}/api/generate-script`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: result?.domain || new URL(url).hostname,
          pages: Array.from(selectedPages),
          prompt,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      setScriptPreview(data.script);
      setStatus(`✅ Script ready: "${data.script.title}" — Review and edit below`);
    } catch (err: any) {
      setStatus(`❌ ${err.message}`);
    } finally {
      setScriptLoading(false);
    }
  };

  // ── Edit script ──
  const updateSegmentNarration = (index: number, narration: string) => {
    if (!scriptPreview) return;
    const updated = { ...scriptPreview };
    updated.segments = [...updated.segments];
    updated.segments[index] = { ...updated.segments[index], narration };
    setScriptPreview(updated);
  };

  const updateSegmentPageId = (segmentIdx: number, pageId: string) => {
    if (!scriptPreview) return;
    const newSegments = [...scriptPreview.segments];
    const newPage = streamedPages.find(p => p.id === pageId);
    newSegments[segmentIdx].pageId = pageId;
    if (newPage) {
       newSegments[segmentIdx].pageTitle = newPage.title || newPage.path;
       newSegments[segmentIdx].focusElementSelector = ''; // Reset focus when page changes
    }
    setScriptPreview({ ...scriptPreview, segments: newSegments });
  };

  const updateSegmentFocusElement = (segmentIdx: number, selector: string) => {
    if (!scriptPreview) return;
    const newSegments = [...scriptPreview.segments];
    newSegments[segmentIdx].focusElementSelector = selector;
    setScriptPreview({ ...scriptPreview, segments: newSegments });
  };

  const deleteSegment = (index: number) => {
    if (!scriptPreview) return;
    const updated = { ...scriptPreview };
    updated.segments = updated.segments.filter((_, i) => i !== index);
    setScriptPreview(updated);
  };

  const moveSegment = (index: number, direction: 'up' | 'down') => {
    if (!scriptPreview) return;
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= scriptPreview.segments.length) return;
    const updated = { ...scriptPreview };
    const segs = [...updated.segments];
    [segs[index], segs[newIndex]] = [segs[newIndex], segs[index]];
    updated.segments = segs;
    setScriptPreview(updated);
  };

  // ── Generate Video ──
  const generateVideo = async () => {
    if (!result) return;
    setGenerating(true);
    setVideoUrl('');
    setProgress(0);
    setStatus('🎬 Starting video generation...');

    try {
      const res = await fetch(`${API_BASE}/api/generate-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: result.domain,
          pages: selectedPages,
          prompt,
          headless,
          confirmedScript: scriptPreview || undefined,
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
              if (data.step === 'done') {
                setVideoUrl(`${API_BASE}${data.video}`);
                setStatus(`✅ Video ready! (${data.fileSizeMB} MB, ~${data.duration}s)`);
                setProgress(100);
              } else if (data.step === 'error') {
                setStatus(`❌ ${data.detail}`);
              } else {
                setStatus(`${data.detail}`);
              }
            } catch (e) {
              console.error('Parse error:', e);
            }
          }
        }
      }
    } catch (err: any) {
      setStatus(`❌ Error: ${err.message}`);
    } finally {
      setGenerating(false);
    }
  };


  const totalScriptDuration = scriptPreview?.segments.reduce((s, seg) => s + seg.duration, 0) || 0;

  const currentStep = !result ? 1 : (scriptPreview ? 3 : (videoUrl ? 4 : 2));

  return (
    <div className="app-container">
      {/* ── Fixed Sidebar ── */}
      <aside className="sidebar">
        <div className="logo-section">
          <h1 style={{ cursor: 'pointer' }} onClick={() => window.location.reload()}>GENROLL</h1>
          <p style={{ fontSize: '12px', color: 'var(--text-dim)' }}>AI Video Generator</p>
        </div>

        <nav className="nav-steps">
          <div className={`nav-item ${currentStep === 1 ? 'active' : ''}`}>
            <div className="nav-dot"></div>
            <span>1. Discovery</span>
          </div>
          <div className={`nav-item ${currentStep === 2 ? 'active' : ''}`}>
            <div className="nav-dot"></div>
            <span>2. Exploration</span>
          </div>
          <div className={`nav-item ${currentStep === 3 ? 'active' : ''}`}>
            <div className="nav-dot"></div>
            <span>3. Scripting</span>
          </div>
          <div className={`nav-item ${currentStep === 4 ? 'active' : ''}`}>
            <div className="nav-dot"></div>
            <span>4. Production</span>
          </div>
        </nav>

        <div className="sidebar-console">
          <div className="console-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>System Activity</span>
            <button onClick={clearLogs} style={{ background: 'none', border: 'none', color: 'var(--accent)', fontSize: '10px', cursor: 'pointer', opacity: 0.7, fontWeight: 700 }}>CLEAR</button>
          </div>
          <div className="console-list">
            {systemLogs.length === 0 ? (
              <div style={{ opacity: 0.4, padding: '10px' }}>Standing by...</div>
            ) : (
              systemLogs.map((log, i) => (
                <div key={i} className={`log-entry ${log.level.toLowerCase()}`} style={{ padding: '4px 0', borderBottom: '1px solid rgba(0,0,0,0.02)' }}>
                  <span style={{ opacity: 0.5, marginRight: '8px', fontSize: '10px' }}>[{log.time.split(' ')[0]}]</span>
                  {log.msg}
                </div>
              ))
            )}
            <div ref={(el) => {
              if (el) {
                // Smooth scroll to bottom when logs are added
                el.scrollIntoView({ behavior: 'smooth' });
              }
            }}></div>
          </div>
        </div>

        <div style={{ marginTop: '24px', borderTop: '1px solid var(--border)', paddingTop: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
           <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13px' }}>
              <span style={{ fontWeight: 600 }}>{headless ? '👻 Hidden Agent' : '🖥️ Visible Agent'}</span>
              <label className="toggle">
                 <input type="checkbox" checked={!headless} onChange={(e) => updateHeadless(!e.target.checked)} />
                 <span className="toggle-slider"></span>
              </label>
           </div>
           
           <button 
            className="secondary-btn" 
            onClick={() => {
              window.localStorage.clear();
              window.location.reload();
            }}
            style={{ 
              fontSize: '11px', 
              padding: '8px', 
              justifyContent: 'center', 
              color: '#dc2626', 
              borderColor: '#fee2e2',
              background: '#fef2f2'
            }}
           >
            🗑️ Clear Session & Start Over
           </button>
        </div>
      </aside>

      {/* ── Main Workspace ── */}
      <main className="content-area">
        {/* Step 1: Discover */}
        <section className="section-card fade-in">
          <span className="step-label">Step 1: Discover Sitemap</span>
          <h2 style={{ fontSize: '24px', marginBottom: '8px' }}>Which SaaS are we explaining?</h2>
          <p style={{ color: 'var(--text-dim)', marginBottom: '24px' }}>Enter the base URL to scan the application structure.</p>
          
          <div className="url-input-wrapper">
            <input 
              type="url" 
              value={url} 
              onChange={e => setUrl(e.target.value)} 
              placeholder="https://app.example.com"
              disabled={loading || sitemapLoading}
            />
            <button className="primary-btn" onClick={() => fetchSitemap()} disabled={!url || loading || sitemapLoading}>
              {sitemapLoading ? 'Scanning...' : 'Scan Application'}
            </button>
            <button className="secondary-btn" onClick={() => startLogin()} disabled={!url || loading || sitemapLoading} style={{ background: '#f8fafc' }}>
              🔑 Login First
            </button>
          </div>

          {(loginState === 'detected' || loginState === 'browser-open') && (
            <div className="login-prompt-card fade-in" style={{ marginTop: '20px', padding: '16px', background: 'var(--accent-soft)', borderRadius: '12px', border: '1px solid var(--accent)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
               <div style={{ fontWeight: 600, color: 'var(--accent)' }}>🔐 {loginReason || 'Login Required'}</div>
               <p style={{ fontSize: '13px', color: 'var(--text-dim)' }}>
                 The agent needs to be logged in to see the internal dashboard. 
                 {loginState === 'detected' ? 'Click the button below to open a browser.' : 'Log in in the visible browser, then click the confirmation button.'}
               </p>
               {loginState === 'detected' ? (
                 <button className="primary-btn" onClick={() => startLogin()} style={{ justifyContent: 'center' }}>Open Login Browser</button>
               ) : (
                 <button className="primary-btn" onClick={() => completeLogin()} style={{ justifyContent: 'center', background: '#059669' }}>✅ I'm Logged In</button>
               )}
            </div>
          )}

          {sitemapLoading && (
            <div style={{ marginTop: '24px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '12px' }}>
              {[1,2,3,4].map(i => <div key={i} className="skeleton" style={{ height: '50px', borderRadius: '12px' }}></div>)}
            </div>
          )}

          {sitemap.length > 0 && !sitemapLoading && (
            <div style={{ marginTop: '24px' }} className="fade-in">
               <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                  <h3 style={{ fontSize: '14px' }}>Discovery Results ({sitemap.length} pages)</h3>
                  <div style={{ display: 'flex', gap: '8px' }}>
                     <button className="secondary-btn" onClick={() => setSelectedSitemapUrls(sitemap.map(p => p.url))} style={{ fontSize: '11px', padding: '4px 10px' }}>Select All</button>
                     <button className="secondary-btn" onClick={() => setSelectedSitemapUrls(sitemap.filter(p => p.tag === 'feature-rich').map(p => p.url))} style={{ fontSize: '11px', padding: '4px 10px' }}>Feature-Rich</button>
                     <button className="secondary-btn" onClick={() => setSelectedSitemapUrls([])} style={{ fontSize: '11px', padding: '4px 10px' }}>Clear</button>
                  </div>
               </div>

               <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <input 
                    placeholder="Search sitemap..." 
                    value={sitemapSearch} 
                    onChange={e => setSitemapSearch(e.target.value)}
                    style={{ flexGrow: 1, padding: '10px 14px', borderRadius: '10px', border: '1px solid var(--border)', fontSize: '13px', outline: 'none', background: '#ffffff', color: 'var(--text)' }}
                  />
                  <div style={{ display: 'flex', gap: '8px', marginLeft: '12px' }}>
                    <button className="secondary-btn" style={{ padding: '6px 12px', fontSize: '11px' }} onClick={() => setSelectedSitemapUrls(sitemap.map(p => p.url))}>Select All</button>
                    <button className="secondary-btn" style={{ padding: '6px 12px', fontSize: '11px' }} onClick={() => setSelectedSitemapUrls([])}>None</button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', maxHeight: '300px', overflowY: 'auto', padding: '12px', background: '#ffffff', border: '1px solid var(--border)', borderRadius: '12px' }}>
                 {sitemap.filter(p => !sitemapSearch || p.path.toLowerCase().includes(sitemapSearch.toLowerCase())).map(p => {
                    const isSelected = selectedSitemapUrls.includes(p.url);
                    return (
                      <label 
                        key={p.url}
                        style={{
                          display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 12px', borderRadius: '8px',
                          cursor: 'pointer', transition: 'all 0.15s',
                          background: isSelected ? 'var(--accent-soft)' : 'transparent',
                          color: isSelected ? 'var(--accent)' : 'var(--text)'
                        }}
                      >
                        <input 
                          type="checkbox" 
                          checked={isSelected}
                          onChange={() => setSelectedSitemapUrls(prev => isSelected ? prev.filter(u => u !== p.url) : [...prev, p.url])}
                          style={{ accentColor: 'var(--accent)', width: '16px', height: '16px' }}
                        />
                        <span style={{ fontSize: '13px', fontWeight: isSelected ? 600 : 400 }}>{p.path}</span>
                        {p.tag === 'feature-rich' && <span style={{ fontSize: '10px', background: '#dcfce7', color: '#166534', padding: '1px 6px', borderRadius: '4px', marginLeft: 'auto' }}>FEATURE-RICH</span>}
                      </label>
                    );
                 })}
               </div>

               <button className="primary-btn" style={{ marginTop: '24px', width: '100%', padding: '16px', justifyContent: 'center' }} onClick={() => discover(false, selectedSitemapUrls)} disabled={selectedSitemapUrls.length === 0 || loading}>
                 📸 Capture {selectedSitemapUrls.length} Selected Pages
               </button>
            </div>
          )}
        </section>

        {/* Step 2: Explore & Capture */}
        {(streamedPages.length > 0) && (
          <section className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '16px' }}>
                <div>
                  <span className="step-label">Step 2: Deep Context</span>
                  <h2 style={{ fontSize: '24px' }}>Captured Pages ({streamedPages.length})</h2>
                </div>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '4px' }}>
                  <button className="secondary-btn" style={{ padding: '6px 12px', fontSize: '11px' }} onClick={() => setSelectedPages(streamedPages.filter(p => !p.isExploreResult).map(p => p.id))}>Select All</button>
                  <button className="secondary-btn" style={{ padding: '6px 12px', fontSize: '11px' }} onClick={() => setSelectedPages([])}>None</button>
                </div>
              </div>
            </div>
            
            <div className="grid-container">
              {streamedPages.filter(p => !p.isExploreResult).map(page => {
                const selIdx = getSelectionIndex(page.id);
                return (
                  <div key={page.id} className="page-group-container" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div className={`page-card ${selIdx ? 'selected' : ''}`} onClick={() => togglePage(page.id)}>
                      <div className="screenshot-container">
                        <img src={`${API_BASE}${page.screenshot}`} alt={page.title} />
                        {selIdx && <div className="order-badge">#{selIdx}</div>}
                      </div>
                      <div className="card-content">
                        <div className="card-title">{page.title}</div>
                        <div className={`card-tag ${page.tag}`} style={{ fontSize: '10px', padding: '2px 8px', borderRadius: '4px', background: 'var(--bg)', color: 'var(--text-dim)', border: '1px solid var(--border)', display: 'inline-block' }}>
                           {page.tag.replace('-', ' ')}
                        </div>
                        <button 
                          className="secondary-btn"
                          style={{ marginTop: '12px', width: '100%', padding: '8px', fontSize: '12px', justifyContent: 'center' }}
                          onClick={(e) => { e.stopPropagation(); setExploringPage(page); }}
                        >
                           🔍 Deep Dive
                        </button>
                      </div>
                    </div>
                    
                    {/* Branching exploration results */}
                    <div className="child-cards-grid" style={{ paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px', borderLeft: '2px solid var(--accent-soft)' }}>
                      {streamedPages.filter(c => c.isExploreResult && c.parentUrl === page.url).map(child => {
                        const childSelIdx = getSelectionIndex(child.id);
                        return (
                          <div key={child.id} className={`page-card ${childSelIdx ? 'selected' : ''}`} style={{ transform: 'scale(1)', borderStyle: 'solid' }} onClick={() => togglePage(child.id)}>
                             <div className="screenshot-container" style={{ height: '80px' }}>
                               <img src={`${API_BASE}${child.screenshot}`} alt={child.title} />
                               {childSelIdx && <div className="order-badge" style={{ width: '24px', height: '24px', fontSize: '10px' }}>#{childSelIdx}</div>}
                             </div>
                             <div style={{ padding: '8px', fontSize: '12px', fontWeight: 600 }}>{child.title}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
 
        {/* Step 3: Production Design */}
        {selectedPages.length > 0 && (
          <section className="section-card fade-in">
             <span className="step-label">Step 3: Storyteller</span>
             <h2 style={{ fontSize: '24px', marginBottom: '8px' }}>Design Your Story</h2>
             <p style={{ color: 'var(--text-dim)', marginBottom: '24px' }}>
               Tell the AI what aspects of these {selectedPages.length} pages to highlight.
             </p>
 
             <textarea 
              style={{ width: '100%', height: '100px', padding: '16px', borderRadius: '12px', border: '1px solid var(--border)', font: 'inherit', marginBottom: '24px', outline: 'none', background: '#fff' }}
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder="e.g. Focus on the automation builder and how easy it is to drag and drop nodes..."
             />
 
              <div style={{ display: 'flex', gap: '12px', marginBottom: '24px' }}>
                <button className="primary-btn" style={{ flexGrow: 1, padding: '16px', justifyContent: 'center' }} onClick={generateScriptPreview} disabled={scriptLoading}>
                  {scriptLoading ? 'Generating Script...' : scriptPreview ? '✨ Regenerate New Script' : '✍️ Draft Video Script'}
                </button>
              </div>
             {scriptPreview && (
                <div className="script-editor-container fade-in">
                   <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                      <h3 style={{ margin: 0 }}>📜 {scriptPreview.title}</h3>
                      <span style={{ fontSize: '12px', color: 'var(--text-dim)', fontWeight: 600 }}>{scriptPreview.segments.length} segments • ~{totalScriptDuration}s</span>
                   </div>
                   <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxHeight: '600px', overflowY: 'auto', padding: '16px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '16px' }}>
                      {scriptPreview.segments.map((seg, i) => {
                        const page = streamedPages.find(p => p.id === seg.pageId) || 
                                     streamedPages.find(p => p.title === seg.pageTitle || p.path === seg.pageTitle);
                        return (
                          <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: '16px', background: '#fff', padding: '20px', borderRadius: '16px', border: '1px solid var(--border)', boxShadow: 'var(--shadow-sm)' }}>
                             {/* Scene Header */}
                             <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                   <div style={{ padding: '4px 10px', borderRadius: '6px', background: 'var(--accent)', color: 'white', fontWeight: '800', fontSize: '10px' }}>SCENE {i+1}</div>
                                   {page?.isExploreResult && <div style={{ padding: '4px 8px', borderRadius: '6px', background: '#dcfce7', color: '#166534', fontWeight: '800', fontSize: '9px' }}>DEEP DIVE</div>}
                                   <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>{seg.pageTitle}</span>
                                </div>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                   <button onClick={() => moveSegment(i, 'up')} disabled={i === 0} className="secondary-btn" style={{ padding: '2px 8px', fontSize: '10px', opacity: i === 0 ? 0.3 : 1 }}>↑</button>
                                   <button onClick={() => moveSegment(i, 'down')} disabled={i === scriptPreview.segments.length - 1} className="secondary-btn" style={{ padding: '2px 8px', fontSize: '10px', opacity: i === scriptPreview.segments.length - 1 ? 0.3 : 1 }}>↓</button>
                                   <button onClick={() => deleteSegment(i)} className="secondary-btn" style={{ padding: '2px 8px', fontSize: '10px', color: '#dc2626', background: '#fff1f1', border: 'none' }}>Remove</button>
                                </div>
                             </div>
 
                             <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 1fr) 2fr 1fr', gap: '20px' }}>
                                {/* Column 1: Page Selection & Thumbnail */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                   <label style={{ display: 'block', fontSize: '10px', fontWeight: 800, color: 'var(--accent)', letterSpacing: '0.5px' }}>SCENE BACKGROUND (PAGE)</label>
                                   <div style={{ position: 'relative' }}>
                                      <select 
                                         value={page?.id || ''} 
                                         onChange={e => updateSegmentPageId(i, e.target.value)}
                                         style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border)', font: 'inherit', background: '#f8fafc', outline: 'none', cursor: 'pointer', fontSize: '12px', appearance: 'none' }}
                                      >
                                         <option value="">Select a page...</option>
                                         {streamedPages.map(p => (
                                            <option key={p.id} value={p.id}>
                                               {p.title || p.path} {p.isExploreResult ? '(Deep Dive)' : ''}
                                            </option>
                                         ))}
                                      </select>
                                      <div style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: 'var(--text-dim)' }}>▼</div>
                                   </div>
 
                                   {page ? (
                                     <div style={{ width: '100%', aspectRatio: '16/9', borderRadius: '10px', overflow: 'hidden', border: '1px solid var(--border)', background: '#fff', position: 'relative' }}>
                                       <img src={`${API_BASE}${page.screenshot}`} alt={seg.pageTitle} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                                     </div>
                                   ) : (
                                     <div style={{ width: '100%', aspectRatio: '16/9', borderRadius: '10px', border: '1px dashed var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-dim)', fontSize: '12px' }}>
                                        No Page Selected
                                     </div>
                                   )}
                                </div>
 
                                {/* Column 2: Narration Editor */}
                                <div style={{ display: 'flex', flexDirection: 'column' }}>
                                   <label style={{ display: 'block', fontSize: '10px', fontWeight: 800, color: 'var(--accent)', marginBottom: '12px', letterSpacing: '0.5px' }}>VOICE SCRIPT</label>
                                   <textarea 
                                    value={seg.narration} 
                                    onChange={e => updateSegmentNarration(i, e.target.value)}
                                    style={{ flexGrow: 1, width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid var(--border)', font: 'inherit', background: '#fff', outline: 'none', resize: 'none', fontSize: '14px', lineHeight: '1.6' }}
                                    placeholder="What should the AI say in this scene?"
                                   />
                                </div>
 
                                {/* Column 3: Scene Actions */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                   <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                      <label style={{ display: 'block', fontSize: '10px', fontWeight: 800, color: 'var(--accent)', marginBottom: '4px', letterSpacing: '0.5px' }}>SCENE ACTIONS</label>
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                         {seg.actions && seg.actions.length > 0 ? (
                                            seg.actions.map((act, idx) => (
                                               <div key={idx} style={{ fontSize: '11px', padding: '6px 10px', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '6px', color: '#0369a1', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                  <span style={{ fontWeight: 800, textTransform: 'uppercase', fontSize: '9px' }}>{act.type}</span>
                                                  <span>{act.description}</span>
                                               </div>
                                            ))
                                         ) : (
                                            <div style={{ fontSize: '11px', color: 'var(--text-dim)', fontStyle: 'italic', padding: '6px 10px', background: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: '6px' }}>
                                               Auto-motion (Smooth Movement)
                                            </div>
                                         )}
                                      </div>
                                      
                                      <div style={{ marginTop: '12px' }}>
                                         <label style={{ display: 'block', fontSize: '9px', fontWeight: 700, color: 'var(--text-dim)', marginBottom: '4px' }}>MANUAL FOCUS ELEMENT</label>
                                         <div style={{ position: 'relative' }}>
                                            <select 
                                             value={seg.focusElementSelector || ''} 
                                             onChange={e => updateSegmentFocusElement(i, e.target.value)}
                                             style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)', font: 'inherit', background: '#fff', outline: 'none', cursor: 'pointer', fontSize: '12px', appearance: 'none' }}
                                             disabled={!page}
                                            >
                                               <option value="">Default Focus</option>
                                               {page?.interactiveElements?.map(el => (
                                                 <option key={el.selector} value={el.selector}>
                                                   {el.label || el.type.toUpperCase()}
                                                 </option>
                                               ))}
                                            </select>
                                            <div style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: 'var(--text-dim)', fontSize: '10px' }}>▼</div>
                                         </div>
                                      </div>
                                   </div>
                                   <p style={{ fontSize: '11px', color: 'var(--text-dim)', margin: 0, lineHeight: '1.5' }}>
                                      Choose an element. The AI will perfectly sync a smooth mouse movement and click to this target while the voice script is read.
                                   </p>
                                </div>
                             </div>
                          </div>
                        );
                      })}
                   </div>
                   <button className="primary-btn" style={{ marginTop: '32px', width: '100%', padding: '18px', justifyContent: 'center', fontSize: '16px' }} onClick={generateVideo} disabled={generating}>
                     {generating ? '🎬 Producing Final Video...' : '🎬 Produce Final Video'}
                   </button>
                </div>
             )}
          </section>
        )}

        {/* Step 4: Final Preview */}
        {videoUrl && (
          <section className="section-card fade-in" style={{ textAlign: 'center', background: '#000' }}>
             <span className="step-label" style={{ background: '#22c55e', color: '#fff' }}>Step 4: Completion</span>
             <h2 style={{ fontSize: '24px', marginBottom: '24px', color: '#fff' }}>🎉 Your Video is Ready!</h2>
             <video controls src={videoUrl} style={{ width: '100%', borderRadius: '16px', boxShadow: '0 20px 40px rgba(0,0,0,0.5)' }} />
             <div style={{ marginTop: '24px' }}>
                <a href={videoUrl} download className="primary-btn" style={{ display: 'inline-flex', textDecoration: 'none', background: '#22c55e' }}>⬇️ Download Video (MP4)</a>
             </div>
          </section>
        )}
      </main>

      {/* Floating Status Bar */}
      {status && (loading || generating || sitemapLoading) && (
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

      {/* Explore Modal Redesign */}
      {exploringPage && (
        <div className="modal-overlay" onClick={() => setExploringPage(null)}>
           <div className="modal-card fade-in" onClick={e => e.stopPropagation()}>
              <h2 style={{ marginBottom: '8px', fontSize: '20px', color: 'var(--text)' }}>Deep Discovery Agent</h2>
              <p style={{ color: 'var(--text-dim)', fontSize: '13px', marginBottom: '24px' }}>Exploring: <span style={{ color: 'var(--text)', fontWeight: 600 }}>{exploringPage.title}</span></p>
              
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div className="input-group">
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: 'var(--accent)', marginBottom: '6px' }}>TARGET AUDIENCE</label>
                  <input style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid var(--border)', outline: 'none', background: '#fff' }} placeholder="e.g. CEO, Developer, Student" value={personaText} onChange={e => setPersonaText(e.target.value)} />
                </div>
                <div className="input-group">
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: 'var(--accent)', marginBottom: '6px' }}>SPECIFIC ACTION TO RECORD</label>
                  <textarea style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid var(--border)', outline: 'none', height: '80px', font: 'inherit', background: '#fff' }} placeholder="e.g. How do I configure a webhook?" value={actionText} onChange={e => setActionText(e.target.value)} />
                </div>

                <div className="input-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--accent)' }}>AI EXPLORATION DEPTH</label>
                    <span style={{ fontSize: '11px', color: 'var(--text-dim)' }}>{exploreMaxSteps} steps max</span>
                  </div>
                  <input 
                    type="range" 
                    min="1" 
                    max="10" 
                    value={exploreMaxSteps} 
                    onChange={e => setExploreMaxSteps(parseInt(e.target.value))} 
                    style={{ width: '100%', accentColor: 'var(--accent)' }}
                  />
                  <p style={{ fontSize: '10px', color: 'var(--text-dim)', marginTop: '4px' }}>Higher depth takes longer but captures more complex flows.</p>
                </div>

                {exploringPage.interactiveElements?.length > 0 && (
                  <div className="input-group">
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: 'var(--accent)', marginBottom: '6px' }}>SMART HINTS</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {exploringPage.interactiveElements.map(el => {
                        const id = `[${el.type}] ${el.label}`;
                        const isSel = selectedElementHints.includes(id);
                        return (
                          <button 
                            key={id}
                            onClick={() => setSelectedElementHints(prev => isSel ? prev.filter(x => x !== id) : [...prev, id])}
                            style={{ 
                              padding: '4px 10px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '11px',
                              background: isSel ? 'var(--accent)' : 'white', color: isSel ? 'white' : 'var(--text)',
                              cursor: 'pointer'
                            }}
                          >
                            {el.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: '12px', marginTop: '32px' }}>
                 <button className="primary-btn" style={{ flexGrow: 1, justifyContent: 'center' }} onClick={explore} disabled={!actionText || loading}>
                   {loading ? 'AGENT DEPLOYING...' : 'DEPLOY DISCOVERY AGENT'}
                 </button>
                 <button className="secondary-btn" style={{ flexGrow: 1, justifyContent: 'center' }} onClick={() => setExploringPage(null)}>Close</button>
               </div>
           </div>
        </div>
      )}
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
