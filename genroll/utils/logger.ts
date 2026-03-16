import * as fs from 'fs';
import * as path from 'path';

export enum LogLevel {
    INFO = 'INFO',
    WARN = 'WARN',
    ERROR = 'ERROR',
    DEBUG = 'DEBUG',
    AGENT = 'AGENT' // For agent specific decisions
}

export interface LogEntry {
    timestamp: string;
    level: LogLevel;
    module: string;
    message: string;
    data?: any;
}

class Logger {
    private logFile: string;

    constructor() {
        const logDir = path.join(process.cwd(), 'logs');
        if (!fs.existsSync(logDir)) {
            fs.mkdirSync(logDir, { recursive: true });
        }
        this.logFile = path.join(logDir, `system_${new Date().toISOString().split('T')[0]}.log`);
    }

    private log(level: LogLevel, module: string, message: string, data?: any) {
        const entry: LogEntry = {
            timestamp: new Date().toISOString(),
            level,
            module: module.toUpperCase(),
            message,
            data
        };

        const logString = `[${entry.timestamp}] [${entry.level}] [${entry.module}] ${entry.message}${data ? ' ' + JSON.stringify(data) : ''}`;
        
        // Print to console with icons
        const icon = this.getIcon(level);
        console.log(`${icon} ${logString}`);

        // Write to file
        fs.appendFileSync(this.logFile, logString + '\n');

        // Optional: In the future, we can emit these via SSE to the frontend here
    }

    private getIcon(level: LogLevel): string {
        switch (level) {
            case LogLevel.INFO: return 'ℹ️';
            case LogLevel.WARN: return '⚠️';
            case LogLevel.ERROR: return '❌';
            case LogLevel.DEBUG: return '🪲';
            case LogLevel.AGENT: return '🤖';
            default: return '📝';
        }
    }

    info(module: string, message: string, data?: any) { this.log(LogLevel.INFO, module, message, data); }
    warn(module: string, message: string, data?: any) { this.log(LogLevel.WARN, module, message, data); }
    error(module: string, message: string, data?: any) { this.log(LogLevel.ERROR, module, message, data); }
    debug(module: string, message: string, data?: any) { this.log(LogLevel.DEBUG, module, message, data); }
    agent(module: string, message: string, data?: any) { this.log(LogLevel.AGENT, module, message, data); }
}

export const logger = new Logger();
