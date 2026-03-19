import { spawn } from 'child_process';
import { execSync } from 'child_process';

// Kill any existing processes on ports 3001 and 5173
console.log('🧹 Clearing ports 3001 and 5173...');
try {
    // 1. Precise port-based kill
    const portProcesses = execSync('lsof -ti:3001,5173').toString().trim().split('\n').filter(Boolean);
    if (portProcesses.length > 0) {
        console.log(`Killing PIDs on target ports: ${portProcesses.join(', ')}`);
        execSync(`kill -9 ${portProcesses.join(' ')} 2>/dev/null || true`);
    }

    // 2. Name-based kill for common stragglers
    const targets = ['tsx watch genroll/server.ts', 'vite', 'genroll/server.ts'];
    targets.forEach(target => {
        execSync(`pkill -9 -f "${target}" 2>/dev/null || true`);
    });

    // 3. MacOS specific "AirPlay Receiver" might use 5000, 7000, or sometimes interfere with 3001
    // No action needed for now, but good to know.

    // Small delay to let OS release the ports
    execSync('sleep 1.0');
} catch (e) {
    // Ignore errors
}

console.log('🚀 Starting GenRoll Services...');

const server = spawn('npm', ['run', 'server'], { 
    stdio: 'inherit', 
    shell: true,
    env: { ...process.env, FORCE_COLOR: 'true' }
});

const client = spawn('npm', ['run', 'dev', '--prefix', 'client'], { 
    stdio: 'inherit', 
    shell: true,
    env: { ...process.env, FORCE_COLOR: 'true' }
});

const cleanup = () => {
    console.log('\n🛑 Stopping services...');
    server.kill();
    client.kill();
    process.exit();
};

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
process.on('exit', cleanup);

server.on('exit', (code) => {
    if (code !== 0 && code !== null) {
        console.error(`❌ Server exited with code ${code}`);
        cleanup();
    }
});

client.on('exit', (code) => {
    if (code !== 0 && code !== null) {
        console.error(`❌ Client exited with code ${code}`);
        cleanup();
    }
});
