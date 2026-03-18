import type { BrowserContext } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';

interface CookieData {
    name: string;
    value: string;
    domain: string;
    path: string;
    expires: number;
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'Strict' | 'Lax' | 'None';
}

interface SessionData {
    cookies: CookieData[];
    localStorage: { [key: string]: string };
    dashboardUrl?: string;  // Where the user actually landed after login
}

// In-memory session store: domain → session data
const sessions = new Map<string, SessionData>();

/**
 * Save cookies + localStorage + dashboard URL for a domain (memory + disk).
 */
export function saveSession(domain: string, cookies: CookieData[], storageData: { [key: string]: string } = {}, dashboardUrl?: string): void {
    const session: SessionData = { cookies, localStorage: storageData, dashboardUrl };
    sessions.set(domain, session);
    const dir = path.join(process.cwd(), 'output', domain);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.session.json'), JSON.stringify(session, null, 2));
    console.log(`[Session] ✅ Saved ${cookies.length} cookies, ${Object.keys(storageData).length} storage items for ${domain}${dashboardUrl ? ` (dashboard: ${dashboardUrl})` : ''}`);
}

/**
 * Get saved session for a domain (memory first, then disk).
 */
export function getSession(domain: string): SessionData | null {
    if (sessions.has(domain)) return sessions.get(domain)!;

    const sessionPath = path.join(process.cwd(), 'output', domain, '.session.json');
    if (fs.existsSync(sessionPath)) {
        try {
            const data = JSON.parse(fs.readFileSync(sessionPath, 'utf-8'));
            // Handle legacy format (plain array of cookies)
            if (Array.isArray(data)) {
                const session: SessionData = { cookies: data, localStorage: {} };
                sessions.set(domain, session);
                return session;
            }
            
            // Validate it's a real session (must have cookies)
            if (data && Array.isArray(data.cookies)) {
                sessions.set(domain, data);
                return data;
            }
            
            console.warn(`[Session] ⚠️ Found file at ${sessionPath} but it doesn't look like a valid session. Ignoring.`);
            return null;
        } catch {
            return null;
        }
    }
    return null;
}

/**
 * Check if a session exists for a domain.
 */
export function hasSession(domain: string): boolean {
    return getSession(domain) !== null;
}

/**
 * Get the dashboard URL for a domain (where the user landed after login).
 */
export function getDashboardUrl(domain: string): string | undefined {
    const session = getSession(domain);
    return session?.dashboardUrl;
}

/**
 * Apply saved session cookies + localStorage to a browser context.
 * Uses addInitScript to inject localStorage on every page load.
 */
export async function injectSession(context: BrowserContext, domain: string): Promise<boolean> {
    const session = getSession(domain);
    if (!session) return false;

    // Apply cookies
    if (session.cookies.length > 0) {
        await context.addCookies(session.cookies);
    }

    // Inject localStorage via init script (runs on every page)
    if (session.localStorage && Object.keys(session.localStorage).length > 0) {
        const storage = session.localStorage;
        await context.addInitScript((data) => {
            try {
                for (const [key, value] of Object.entries(data)) {
                    localStorage.setItem(key, value as string);
                }
            } catch (e) {
                // Ignore errors (e.g. if origin/domain not yet valid for storage)
            }
        }, storage);
    }

    console.log(`[Session] Injected ${session.cookies.length} cookies, ${session.localStorage ? Object.keys(session.localStorage).length : 0} storage items for ${domain}`);
    return true;
}

/**
 * Legacy wrapper (calls injectSession)
 */
export async function applySession(context: BrowserContext, domain: string): Promise<boolean> {
    return injectSession(context, domain);
}

/**
 * Clear a saved session.
 */
export function clearSession(domain: string): void {
    sessions.delete(domain);
    const cookiePath = path.join(process.cwd(), 'output', domain, '.session.json');
    if (fs.existsSync(cookiePath)) fs.unlinkSync(cookiePath);
    console.log(`[Session] Cleared session for ${domain}`);
}
