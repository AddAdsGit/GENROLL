import { recordInteractions, RecordingAction } from '../tools/recorder.js';
import * as path from 'path';
import * as fs from 'fs';

async function testSlidinFlow() {
    const testUrl = 'https://slidin.in/dashboard';
    const domain = 'slidin.in';
    const outputDir = path.join(process.cwd(), 'output', 'slidin-test');
    
    if (fs.existsSync(outputDir)) {
        fs.rmSync(outputDir, { recursive: true });
    }

    console.log('\n🧪 GENROLL - Slidin.in Dashboard Flow Verification');
    
    // Actions derived from manifest.json for Level 2 flow
    const actions: RecordingAction[] = [
        { type: 'subtitle', value: 'Welcome to your Slidin dashboard.', description: 'Intro' },
        { type: 'wait', duration: 2000, description: 'Observe dashboard' },
        
        { type: 'subtitle', value: 'Let\'s create a new Comment to DM automation.', description: 'Step 1' },
        { type: 'mouse-move', selector: 'button:has-text("Comment to DMAuto-reply to com")', duration: 1500, description: 'Hover button' },
        { type: 'click', selector: 'button:has-text("Comment to DMAuto-reply to com")', description: 'Open Modal' },
        
        { type: 'wait', duration: 1500, description: 'Wait for modal animation' },
        
        { type: 'subtitle', value: 'First, we\'ll give it a name: "coupon 20"', description: 'Step 2' },
        { type: 'type', selector: 'input[placeholder="e.g., Summer Sale Reply"]', value: 'coupon 20', description: 'Enter Name' },
        
        { type: 'subtitle', value: 'Now we\'ll continue to the next step.', description: 'Step 3' },
        { type: 'click', selector: 'button:has-text("Continue")', description: 'Continue' },
        
        { type: 'wait', duration: 2000, description: 'Verify no page reset' },
        { type: 'subtitle', value: 'Successfully moved to next step without getting stuck!', description: 'Done' }
    ];

    try {
        console.log(`[Test] Starting recording for ${domain}...`);
        const result = await recordInteractions(testUrl, actions, outputDir, 'slidin-automation-test', domain);
        
        console.log(`\n✅ Slidin Flow test complete!`);
        console.log(`📂 Video: ${result.videoPath}`);
        console.log(`⏱️ Final Recording Duration: ${result.duration}s`);
        
    } catch (e) {
        console.error(`❌ Slidin test failed:`, e);
    }
}

testSlidinFlow();
