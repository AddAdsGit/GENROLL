import { useState, useEffect } from 'react';
import './App.css';

const API_BASE = 'http://localhost:3001';

interface UIElement {
  type: string;
  label: string;
  description: string;
}

interface PageResult {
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
}

interface DiscoverResult {
  domain: string;
  totalPages: number;
  analyzedPages: number;
  pages: PageResult[];
}

interface ScriptSegment {
  pageTitle: string;
  narration: string;
  duration: number;
  actions: string[];
}

interface VideoScript {
  title: string;
  tone: string;
  targetAudience: string;
  segments: ScriptSegment[];
}

function App() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<DiscoverResult | null>(null);
  const [selectedPages, setSelectedPages] = useState<Set<string>>(new Set());
  const [prompt, setPrompt] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [generating, setGenerating] = useState(false);

  // Settings
  const [showSettings, setShowSettings] = useState(false);
  const [headless, setHeadless] = useState(true);
  const [maxPages, setMaxPages] = useState(10);

  // Login (auto-detect flow)
  const [loginState, setLoginState] = useState<'idle' | 'detected' | 'browser-open' | 'logged-in'>('idle');
  const [loginReason, setLoginReason] = useState('');

  // Script editor
  const [scriptPreview, setScriptPreview] = useState<VideoScript | null>(null);
  const [scriptLoading, setScriptLoading] = useState(false);

  useEffect(() => {
    fetch(`${API_BASE}/api/health`)
      .then(res => res.json())
      .then(data => console.log('Backend connected:', data))
      .catch(err => console.error('Backend connection failed:', err));
  }, []);

  // ── Discover (with auto login detection) ──
  const discover = async (skipLoginCheck = false) => {
    if (!url) return;
    setLoading(true);
    setStatus(skipLoginCheck ? '🔍 Re-discovering with session...' : '🔍 Checking page...');
    setResult(null);
    setVideoUrl('');
    setScriptPreview(null);
    setProgress(0);

    try {
      const res = await fetch(`${API_BASE}/api/discover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, maxPages, skipLoginCheck, headless }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      // ── Smart: Backend detected login required ──
      if (data.needsLogin) {
        setLoginState('detected');
        setLoginReason(data.reason);
        setStatus(`🔐 ${data.reason} — Please log in to continue`);
        setLoading(false);

        // Auto-open the login browser
        await startLogin(data.loginUrl || url);
        return;
      }

      // ── Normal: got pages back ──
      setResult(data);
      setLoginState('idle');
      setStatus(`✅ Found ${data.analyzedPages} pages on ${data.domain}`);

      const autoSelected = new Set<string>(
        data.pages.filter((p: PageResult) => p.tag === 'feature-rich').map((p: PageResult) => p.url)
      );
      setSelectedPages(autoSelected);
    } catch (err: any) {
      setStatus(`❌ Error: ${err.message}`);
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
      setStatus(`✅ ${data.message} — Re-discovering pages...`);

      // Auto re-discover WITH skipLoginCheck (don't detect login again!)
      await discover(true);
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
    } catch (err: any) {
      setStatus(`❌ Kill failed: ${err.message}`);
    }
  };

  const togglePage = (pageUrl: string) => {
    setSelectedPages(prev => {
      const next = new Set(prev);
      if (next.has(pageUrl)) next.delete(pageUrl);
      else next.add(pageUrl);
      return next;
    });
  };

  // ── Generate Script (preview only) ──
  const generateScriptPreview = async () => {
    if (!result || !prompt) return;
    setScriptLoading(true);
    setStatus('✍️ Generating script...');

    try {
      const res = await fetch(`${API_BASE}/api/generate-script`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: result.domain,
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
          pages: Array.from(selectedPages),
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
                setProgress(0);
              } else {
                setStatus(`${data.detail}`);
                setProgress(data.progress || 0);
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

  const getTagEmoji = (tag: string) => {
    switch (tag) {
      case 'feature-rich': return '🟢';
      case 'login-required': return '🔴';
      default: return '🟡';
    }
  };

  const totalScriptDuration = scriptPreview?.segments.reduce((s, seg) => s + seg.duration, 0) || 0;

  return (
    <div className="app">
      <header className="glass">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h1>🎬 GENROLL</h1>
            <p className="subtitle">AI SaaS Explainer Video Generator</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {/* Always-visible headless toggle */}
            <div
              title="Toggle browser visibility — takes effect on NEXT discover/record"
              style={{
                display: 'flex', alignItems: 'center', gap: '8px',
                background: 'rgba(255,255,255,0.06)', borderRadius: '20px',
                padding: '6px 14px', fontSize: '13px',
              }}
            >
              <span>{headless ? '👻' : '🖥️'}</span>
              <span style={{ opacity: 0.7 }}>{headless ? 'Hidden' : 'Visible'}</span>
              <label className="toggle" style={{ marginLeft: '4px' }}>
                <input type="checkbox" checked={!headless} onChange={() => setHeadless(!headless)} />
                <span className="toggle-slider" />
              </label>
            </div>

            {/* Emergency stop — always visible during activity */}
            {(loading || generating || scriptLoading) && (
              <button
                onClick={emergencyStop}
                className="emergency-btn"
                title="Stop all browser processes"
                style={{
                  background: 'linear-gradient(135deg, #ef4444, #dc2626)',
                  border: 'none', color: '#fff', padding: '8px 16px',
                  borderRadius: '20px', cursor: 'pointer', fontWeight: 'bold',
                  fontSize: '14px', animation: 'pulse 1.5s infinite',
                }}
              >
                🚨 Stop
              </button>
            )}
          </div>
        </div>
      </header>

      {/* URL Input */}
      <section className="input-section">
        <div className="url-input glass">
          <input
            type="url"
            value={url}
            onChange={e => setUrl(e.target.value)}
            placeholder="Enter SaaS URL (e.g., https://app.linear.app)"
            disabled={loading}
          />
          <button onClick={() => discover()} disabled={loading || !url} className="primary-btn">
            {loading ? <span className="loader"></span> : '🔍 Discover'}
          </button>
        </div>
      </section>

      {/* Settings Panel (page limit only — headless moved to header) */}
      <section className="settings-section">
        <button className="settings-toggle" onClick={() => setShowSettings(!showSettings)}>
          ⚙️ Settings {showSettings ? '▲' : '▼'}
        </button>
        {showSettings && (
          <div className="settings-panel glass fade-in">
            <div className="setting-row">
              <label>
                <span>📄 Page Limit</span>
                <small>How many pages to discover (1–20)</small>
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <input
                  type="range"
                  min={1}
                  max={20}
                  value={maxPages}
                  onChange={e => setMaxPages(Number(e.target.value))}
                  style={{ flex: 1 }}
                />
                <span style={{ fontWeight: 'bold', minWidth: '28px', textAlign: 'center' }}>{maxPages}</span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Status */}
      {status && (
        <div className="status glass">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="status-text">{status}</div>
            {(loading || generating || scriptLoading) && (
              <button 
                onClick={emergencyStop}
                className="emergency-btn"
                title="Stop all browser processes"
              >
                🚨 Stop
              </button>
            )}
          </div>
          {(loading || generating || scriptLoading) && (
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${progress}%` }}></div>
            </div>
          )}
        </div>
      )}

      {/* Login Required (auto-detected) */}
      {loginState !== 'idle' && loginState !== 'logged-in' && !result && (
        <section className="fade-in" style={{ marginTop: '24px' }}>
          <div className="glass" style={{ padding: '32px', textAlign: 'center' }}>
            <div style={{ fontSize: '48px', marginBottom: '16px' }}>🔐</div>
            <h2 style={{ margin: '0 0 8px' }}>Login Required</h2>
            <p style={{ opacity: 0.7, marginBottom: '4px' }}>{loginReason || 'This application requires authentication to access the dashboard.'}</p>
            
            {loginState === 'detected' ? (
              <div style={{ marginTop: '24px' }}>
                <button
                  onClick={() => startLogin()}
                  className="primary-btn"
                  style={{ fontSize: '16px', padding: '12px 32px' }}
                >
                  🖥️ Launch Login Browser
                </button>
              </div>
            ) : (
              <div style={{ marginTop: '24px' }}>
                <p style={{ opacity: 0.5, fontSize: '14px', marginBottom: '24px' }}>
                  A browser window has opened. Log in using any method (password, Google, SSO, etc.)
                </p>
                <div style={{ display: 'flex', justifyContent: 'center', gap: '12px' }}>
                  <button
                    onClick={completeLogin}
                    className="primary-btn"
                    style={{ background: 'linear-gradient(135deg, #10b981, #059669)', fontSize: '16px', padding: '12px 32px' }}
                  >
                    ✅ I'm Logged In
                  </button>
                  <button
                    onClick={() => { setLoginState('idle'); setStatus(''); }}
                    style={{ background: 'none', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', padding: '12px 20px', borderRadius: '8px', cursor: 'pointer' }}
                  >
                    ✖ Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Card Grid */}
      {result && (
        <div className="fade-in">
          <section className="card-grid">
            <div className="section-header">
              <h2>📸 Discovered Pages ({result.analyzedPages})</h2>
              <p className="hint">Select pages to include. Green dots = high-value pages.</p>
            </div>
            <div className="cards">
              {result.pages.map(page => (
                <div
                  key={page.url}
                  className={`card glass ${selectedPages.has(page.url) ? 'selected' : ''}`}
                  onClick={() => togglePage(page.url)}
                >
                  <div className="card-image-wrap">
                    <img
                      src={`${API_BASE}${page.screenshot}`}
                      alt={page.title}
                      loading="lazy"
                    />
                    <div className="card-badge">{getTagEmoji(page.tag)} {page.tag}</div>
                  </div>
                  <div className="card-info">
                    <h3>{page.title}</h3>
                    <p>{page.purpose}</p>
                    <div className="meta">
                      <span>🖱️ {page.elements} Elements</span>
                      <span>✨ {page.actions} Actions</span>
                    </div>
                    {/* Expandable element/action details */}
                    {(page.interactiveElements?.length > 0 || page.suggestedActions?.length > 0) && (
                      <details
                        style={{ marginTop: '8px', fontSize: '12px', color: 'rgba(255,255,255,0.6)' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <summary style={{ cursor: 'pointer', userSelect: 'none', opacity: 0.7 }}>View details</summary>
                        {page.interactiveElements?.length > 0 && (
                          <div style={{ marginTop: '6px' }}>
                            <div style={{ fontWeight: 600, marginBottom: '4px', opacity: 0.8 }}>Elements:</div>
                            {page.interactiveElements.map((el, i) => (
                              <div key={i} style={{ padding: '2px 0', display: 'flex', gap: '6px' }}>
                                <span style={{ opacity: 0.5, minWidth: '55px' }}>{el.type}</span>
                                <span>{el.label}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        {page.suggestedActions?.length > 0 && (
                          <div style={{ marginTop: '6px' }}>
                            <div style={{ fontWeight: 600, marginBottom: '4px', opacity: 0.8 }}>Actions:</div>
                            {page.suggestedActions.map((action, i) => (
                              <div key={i} style={{ padding: '2px 0' }}>→ {action}</div>
                            ))}
                          </div>
                        )}
                      </details>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Prompt + Script */}
          <section className="generate-section glass">
            <h2>🎬 Design Your Story</h2>
            <p className="hint">
              Tell GENROLL what to focus on. We'll generate a script for you to review.
            </p>
            <div className="selected-count">
              Selected <strong>{selectedPages.size}</strong> pages
            </div>
            <textarea
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder="E.g., Highlight the project management features and how easy it is to collaborate with teams."
              rows={3}
            />
            {!scriptPreview && (
              <button
                onClick={generateScriptPreview}
                disabled={scriptLoading || !prompt || selectedPages.size === 0}
                className="generate-btn primary-btn"
              >
                {scriptLoading ? (
                  <><span className="loader"></span> Generating Script...</>
                ) : (
                  '✍️ Generate Script'
                )}
              </button>
            )}
          </section>

          {/* Script Editor */}
          {scriptPreview && (
            <section className="script-editor fade-in" style={{ marginTop: '24px' }}>
              <div className="glass" style={{ padding: '24px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                  <div>
                    <h2 style={{ margin: 0 }}>📜 {scriptPreview.title}</h2>
                    <p style={{ opacity: 0.7, margin: '4px 0 0', fontSize: '14px' }}>
                      {scriptPreview.segments.length} scenes · ~{totalScriptDuration}s · {scriptPreview.tone}
                    </p>
                  </div>
                  <button
                    onClick={() => setScriptPreview(null)}
                    style={{ background: 'none', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', padding: '6px 14px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px' }}
                  >
                    🔄 Regenerate
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {scriptPreview.segments.map((seg, i) => (
                    <div
                      key={i}
                      style={{
                        background: 'rgba(255,255,255,0.04)',
                        borderRadius: '12px',
                        padding: '16px',
                        border: '1px solid rgba(255,255,255,0.08)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span style={{
                            background: 'linear-gradient(135deg, #6c5ce7, #a855f7)',
                            borderRadius: '50%',
                            width: '28px', height: '28px',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontSize: '13px', fontWeight: 'bold',
                          }}>{i + 1}</span>
                          <strong>{seg.pageTitle}</strong>
                          <span style={{ opacity: 0.5, fontSize: '13px' }}>~{seg.duration}s</span>
                        </div>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button onClick={() => moveSegment(i, 'up')} disabled={i === 0}
                            style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', opacity: i === 0 ? 0.3 : 0.8, fontSize: '16px' }}>↑</button>
                          <button onClick={() => moveSegment(i, 'down')} disabled={i === scriptPreview.segments.length - 1}
                            style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', opacity: i === scriptPreview.segments.length - 1 ? 0.3 : 0.8, fontSize: '16px' }}>↓</button>
                          <button onClick={() => deleteSegment(i)}
                            style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '16px' }}>✕</button>
                        </div>
                      </div>
                      <textarea
                        value={seg.narration}
                        onChange={e => updateSegmentNarration(i, e.target.value)}
                        rows={3}
                        style={{
                          width: '100%', background: 'rgba(0,0,0,0.3)',
                          border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px',
                          color: '#fff', padding: '10px 12px', fontSize: '14px',
                          lineHeight: '1.5', resize: 'vertical', fontFamily: 'inherit',
                        }}
                      />
                    </div>
                  ))}
                </div>

                <button
                  onClick={generateVideo}
                  disabled={generating || scriptPreview.segments.length === 0}
                  className="generate-btn primary-btn"
                  style={{ marginTop: '20px', width: '100%' }}
                >
                  {generating ? (
                    <><span className="loader"></span> Generating Video...</>
                  ) : (
                    `✅ Confirm & Generate Video (${scriptPreview.segments.length} scenes)`
                  )}
                </button>
              </div>
            </section>
          )}

          {/* Video Player */}
          {videoUrl && (
            <section className="video-section fade-in">
              <div className="glass video-container">
                <h2>🎉 Your Explainer Video is Ready!</h2>
                <video controls autoPlay src={videoUrl} className="main-video" />
                <div className="video-actions">
                  <a href={videoUrl} download className="download-btn">⬇️ Download Video</a>
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

export default App;
