import { Page } from 'playwright';

export interface ScannedElement {
    id: number;
    type: string;
    label: string;
    selector: string;
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * Scans the page for interactive elements and returns their metadata.
 */
export async function extractInteractiveElements(page: Page): Promise<ScannedElement[]> {
    return await page.evaluate(() => {
        const interactiveSelectors = [
            'button',
            'a[href]',
            'input:not([type="hidden"])',
            'select',
            'textarea',
            '[role="button"]',
            '[role="link"]',
            '[role="menuitem"]',
            '[role="tab"]',
            '[onclick]'
        ];

        const elements = Array.from(document.querySelectorAll(interactiveSelectors.join(','))) as HTMLElement[];
        
        // Also find elements with cursor: pointer that might not be caught by selectors
        const allElements = Array.from(document.querySelectorAll('*')) as HTMLElement[];
        const pointerElements = allElements.filter(el => {
            const style = window.getComputedStyle(el);
            return style.cursor === 'pointer' && !elements.includes(el);
        });

        const combined = [...elements, ...pointerElements];
        const results: ScannedElement[] = [];
        console.log(`[DOM Scanner] Found ${combined.length} total potential elements.`);
        let idCounter = 1;

        for (const el of combined) {
            const rect = el.getBoundingClientRect();
            const style = window.getComputedStyle(el);
            
            // Basic visibility check
            if (rect.width < 2 || rect.height < 2) continue;
            if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) < 0.1) continue;

            // Check if element is in viewport
            if (rect.bottom < 0 || rect.right < 0 || rect.top > window.innerHeight || rect.left > window.innerWidth) continue;

            // Generate a simple but effective selector
            let selector = '';
            if (el.id) {
                selector = `#${el.id}`;
            } else if (el.tagName === 'A' && el.textContent?.trim()) {
                selector = `a:has-text("${el.textContent.trim().slice(0, 30)}")`;
            } else if (el.tagName === 'BUTTON' && el.textContent?.trim()) {
                selector = `button:has-text("${el.textContent.trim().slice(0, 30)}")`;
            } else {
                // Fallback to a simplified CSS path or attribute match
                const attr = el.getAttribute('aria-label') || el.getAttribute('name') || el.getAttribute('placeholder');
                if (attr) {
                    selector = `${el.tagName.toLowerCase()}[aria-label="${attr}"], ${el.tagName.toLowerCase()}[name="${attr}"], ${el.tagName.toLowerCase()}[placeholder="${attr}"]`;
                } else {
                    // Try to find a unique-ish path (simplified)
                    selector = el.tagName.toLowerCase();
                    if (typeof el.className === 'string' && el.className) {
                        const classes = el.className.split(' ').filter(Boolean);
                        if (classes.length > 0) selector += `.${classes.join('.')}`;
                    }
                }
            }

            results.push({
                id: idCounter++,
                type: el.tagName.toLowerCase(),
                label: el.textContent?.trim() || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.id || '',
                selector: selector,
                x: rect.left + window.scrollX,
                y: rect.top + window.scrollY,
                width: rect.width,
                height: rect.height
            });

            // Limit to 40 elements to avoid cluttering Gemini's context
            if (results.length >= 40) break;
        }

        return results;
    });
}
