import { Page } from 'playwright';

// ── Overlay CSS + HTML injected into every page ──
export const OVERLAY_CSS = `
/* GENROLL Visible Cursor */
#genroll-cursor {
    position: fixed;
    width: 20px; height: 20px;
    background: radial-gradient(circle, #6c5ce7 60%, rgba(108,92,231,0.3));
    border: 2px solid white;
    border-radius: 50%;
    pointer-events: none;
    z-index: 99999;
    /* No CSS transition — movement handled by JS steps for human-like feel */
    box-shadow: 0 0 12px rgba(108,92,231,0.6), 0 0 4px rgba(255,255,255,0.4);
    transform: translate(-50%, -50%) scale(1);
    opacity: 0.95;
    display: block !important;
    transition: transform 0.2s ease, box-shadow 0.2s ease;
}

#genroll-cursor.moving {
    transform: translate(-50%, -50%) scale(1.4);
    box-shadow: 0 0 24px rgba(108,92,231,0.8), 0 0 8px rgba(255,255,255,0.6);
}

/* Click Ripple */
.genroll-ripple {
    position: fixed;
    pointer-events: none;
    z-index: 99998;
    border: 3px solid #6c5ce7;
    border-radius: 50%;
    transform: translate(-50%, -50%);
    animation: genroll-ripple-expand 0.7s ease-out forwards;
}
@keyframes genroll-ripple-expand {
    0%   { width: 10px; height: 10px; opacity: 1; }
    100% { width: 80px; height: 80px; opacity: 0; border-width: 1px; }
}

/* Subtitle Bar */
#genroll-subtitle {
    position: fixed;
    bottom: 36px;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(0, 0, 0, 0.82);
    color: #fff;
    padding: 10px 28px;
    border-radius: 10px;
    font-family: 'Inter', 'Segoe UI', system-ui, sans-serif;
    font-size: 17px;
    line-height: 1.4;
    max-width: 78%;
    text-align: center;
    z-index: 99997;
    opacity: 0;
    transition: opacity 0.4s ease;
    letter-spacing: 0.01em;
    box-shadow: 0 4px 24px rgba(0,0,0,0.4);
    border: 1px solid rgba(255,255,255,0.08);
}
#genroll-subtitle.visible { opacity: 1; }

/* Page transition overlay */
#genroll-transition {
    position: fixed;
    inset: 0;
    background: #0a0a0a;
    z-index: 99996;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.35s ease;
}
#genroll-transition.active { opacity: 1; }
`;

export const OVERLAY_HTML = `
<div id="genroll-cursor"></div>
<div id="genroll-subtitle"></div>
<div id="genroll-transition"></div>
`;

/**
 * Inject visual overlays (cursor, subtitle, transition) into the page.
 */
export async function injectOverlays(page: Page): Promise<void> {
    await page.evaluate(({ css, html }) => {
        // Inject CSS
        const style = document.createElement('style');
        style.id = 'genroll-styles';
        style.textContent = css;
        document.head.appendChild(style);

        // Inject HTML
        const container = document.createElement('div');
        container.id = 'genroll-overlay-root';
        container.innerHTML = html;
        document.body.appendChild(container);

        // Ensure cursor is visible
        const cursor = document.getElementById('genroll-cursor');
        if (cursor) {
            cursor.style.left = '640px';
            cursor.style.top = '360px';
        }
    }, { css: OVERLAY_CSS, html: OVERLAY_HTML });
}

/**
 * Enhanced visibility: Uses addInitScript to ensure overlays persist across navigations.
 */
export async function setupRecordingOverlays(page: Page): Promise<void> {
    await page.addInitScript(({ css, html }) => {
        window.addEventListener('DOMContentLoaded', () => {
            if (document.getElementById('genroll-overlay-root')) return;

            // Inject CSS
            const style = document.createElement('style');
            style.id = 'genroll-styles';
            style.textContent = css;
            document.head.appendChild(style);

            // Inject HTML
            const container = document.createElement('div');
            container.id = 'genroll-overlay-root';
            container.innerHTML = html;
            document.body.appendChild(container);
            
            // Initial position
            const cursor = document.getElementById('genroll-cursor');
            if (cursor) {
                cursor.style.left = '640px';
                cursor.style.top = '360px';
                cursor.style.display = 'block';
            }
        });
    }, { css: OVERLAY_CSS, html: OVERLAY_HTML });

    // Also call it immediately if page is already loaded
    await injectOverlays(page).catch(() => {});
}

/**
 * Move the virtual cursor smoothly.
 * default duration increased to 750ms for slower motion as requested.
 */
export async function moveCursorTo(page: Page, targetX: number, targetY: number, duration: number = 750): Promise<void> {
    await page.evaluate(`async ({ tx, ty, d }) => {
        const cursor = document.getElementById('genroll-cursor');
        if (!cursor) return;

        const startX = parseInt(cursor.style.left || '640');
        const startY = parseInt(cursor.style.top || '360');
        const startTime = performance.now();
        
        // Add moving class for zoom effect
        cursor.classList.add('moving');

        return new Promise((resolve) => {
            function step(now) {
                const elapsed = now - startTime;
                const t = Math.min(elapsed / d, 1);
                
                // Ease-in-out cubic
                const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
                
                const x = startX + (tx - startX) * ease;
                const y = startY + (ty - startY) * ease;

                cursor.style.left = x + 'px';
                cursor.style.top = y + 'px';

                if (t < 1) {
                    requestAnimationFrame(step);
                } else {
                    // Remove moving class for static reset
                    cursor.classList.remove('moving');
                    resolve();
                }
            }
            requestAnimationFrame(step);
        });
    }`, { tx: targetX, ty: targetY, d: duration });

    // Sync Playwright's mouse position at the end
    await page.mouse.move(targetX, targetY);
}

export async function setCursorPos(page: Page, x: number, y: number): Promise<void> {
    await page.evaluate(({ x, y }) => {
        const cursor = document.getElementById('genroll-cursor');
        if (cursor) {
            cursor.style.left = x + 'px';
            cursor.style.top = y + 'px';
        }
    }, { x, y });
}

export async function showClickRipple(page: Page, x: number, y: number): Promise<void> {
    await page.evaluate(({ x, y }) => {
        const ripple = document.createElement('div');
        ripple.className = 'genroll-ripple';
        ripple.style.left = x + 'px';
        ripple.style.top = y + 'px';
        document.body.appendChild(ripple);
        setTimeout(() => ripple.remove(), 800);
    }, { x, y });
}

export async function setSubtitle(page: Page, text: string): Promise<void> {
    await page.evaluate((text) => {
        const sub = document.getElementById('genroll-subtitle');
        if (sub) {
            if (text) {
                sub.textContent = text;
                sub.classList.add('visible');
            } else {
                sub.classList.remove('visible');
            }
        }
    }, text);
}

export async function flashTransition(page: Page): Promise<void> {
    await page.evaluate(() => {
        const t = document.getElementById('genroll-transition');
        if (t) { t.classList.add('active'); }
    });
    await page.waitForTimeout(350);
}

export async function jiggleMouse(page: Page, x: number, y: number, duration: number): Promise<void> {
    await page.evaluate(`async ({ startX, startY, d }) => {
        const cursor = document.getElementById('genroll-cursor');
        if (!cursor) return;
        const startTime = performance.now();
        const amplitude = 30;

        return new Promise((resolve) => {
            function step(now) {
                const elapsed = now - startTime;
                const offset = Math.sin(elapsed / 200) * amplitude;
                
                cursor.style.left = (startX + offset) + 'px';
                cursor.style.top = (startY + 30) + 'px';

                if (elapsed < d) {
                    requestAnimationFrame(step);
                } else {
                    resolve();
                }
            }
            requestAnimationFrame(step);
        });
    }`, { startX: x, startY: y, d: duration });
}

export async function circleMouse(page: Page, x: number, y: number, duration: number): Promise<void> {
    await page.evaluate(`async ({ startX, startY, d }) => {
        const cursor = document.getElementById('genroll-cursor');
        if (!cursor) return;
        const startTime = performance.now();
        const radius = 50;

        return new Promise((resolve) => {
            function step(now) {
                const elapsed = now - startTime;
                const angle = -(elapsed / 500) * 2 * Math.PI; // Anti-clockwise
                const ox = Math.cos(angle) * radius;
                const oy = Math.sin(angle) * radius;
                
                cursor.style.left = (startX + ox) + 'px';
                cursor.style.top = (startY + oy) + 'px';

                if (elapsed < d) {
                    requestAnimationFrame(step);
                } else {
                    resolve();
                }
            }
            requestAnimationFrame(step);
        });
    }`, { startX: x, startY: y, d: duration });
}
