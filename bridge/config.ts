import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_BRIDGE_HOST,
  DEFAULT_BRIDGE_HTTP_PORT,
  DEFAULT_BRIDGE_WS_PORT,
  type BridgeMode,
} from '../shared/index';

export interface BridgeConfig {
  host: string;
  wsPort: number;
  httpPort: number;
  mode: BridgeMode;
  cursorCliPath: string;
  antigravityCliPath: string;
  antigravityLogsDir: string;
  cursorLogsDir: string;
  freellmapiBaseUrl: string;
  freellmapiApiKey: string;
  freellmapiModel: string;
}

/**
 * Loads .env.local (if present in the workspace root) without requiring extra runtime dependencies.
 */
export function loadLocalEnvFile(workspaceRoot: string): Record<string, string> {
  const envPath = path.join(workspaceRoot, '.env.local');
  const parsed: Record<string, string> = {};

  if (!fs.existsSync(envPath)) {
    return parsed;
  }

  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    const val = line.slice(eqIndex + 1).trim().replace(/^["']|["']$/g, '');
    parsed[key] = val;
  }

  return parsed;
}

export function resolveBridgeConfig(
  workspaceRoot: string = process.cwd(),
): BridgeConfig {
  const fileEnv = loadLocalEnvFile(workspaceRoot);
  const env = (key: string): string | undefined =>
    process.env[key] ?? fileEnv[key];

  const homeDir = os.homedir();
  const appDataDir =
    process.env.APPDATA ?? path.join(homeDir, 'AppData', 'Roaming');

  const defaultAntigravityLogs = path.join(
    homeDir,
    '.gemini',
    'antigravity',
    'brain',
  );
  const defaultCursorLogs = path.join(appDataDir, 'Cursor', 'logs');

  const rawMode = env('BRIDGE_MODE');
  const mode: BridgeMode = rawMode === 'real' ? 'real' : 'simulation';

  return {
    // Strictly bind to 127.0.0.1 by default to avoid Windows Defender Firewall prompts
    host: env('BRIDGE_HOST') || DEFAULT_BRIDGE_HOST,
    wsPort: Number(env('BRIDGE_WS_PORT')) || DEFAULT_BRIDGE_WS_PORT,
    httpPort: Number(env('BRIDGE_HTTP_PORT')) || DEFAULT_BRIDGE_HTTP_PORT,
    mode,
    cursorCliPath: env('CURSOR_CLI_PATH') || '',
    antigravityCliPath: env('ANTIGRAVITY_CLI_PATH') || '',
    antigravityLogsDir: env('ANTIGRAVITY_LOGS_DIR') || defaultAntigravityLogs,
    cursorLogsDir: env('CURSOR_LOGS_DIR') || defaultCursorLogs,
    freellmapiBaseUrl: env('FREELLMAPI_BASE_URL') || 'http://localhost:3001/v1',
    freellmapiApiKey: env('FREELLMAPI_API_KEY') || '',
    freellmapiModel: env('FREELLMAPI_MODEL') || 'auto',
  };
}
