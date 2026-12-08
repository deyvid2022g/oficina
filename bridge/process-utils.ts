import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';

export interface ResolvedExecutable {
  command: string;
  needsShell: boolean;
}

/**
 * Resolves a CLI binary on Windows (.cmd / .exe in PATH or explicit .env.local path)
 * without assuming POSIX paths.
 */
export function resolveWindowsExecutable(
  binaryName: string,
  configuredPath?: string,
  envPath: string = process.env.PATH ?? '',
  platform: NodeJS.Platform = process.platform,
): ResolvedExecutable | null {
  if (configuredPath && configuredPath.trim().length > 0) {
    const resolved = path.resolve(configuredPath.trim());
    if (fs.existsSync(resolved)) {
      const ext = path.extname(resolved).toLowerCase();
      return {
        command: resolved,
        needsShell: platform === 'win32' && (ext === '.cmd' || ext === '.bat'),
      };
    }
    return null;
  }

  const pathDirs = envPath.split(path.delimiter).filter(Boolean);
  const extensions =
    platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];

  for (const dir of pathDirs) {
    for (const ext of extensions) {
      const candidate = path.join(dir, `${binaryName}${ext}`);
      if (fs.existsSync(candidate)) {
        return {
          command: candidate,
          needsShell:
            platform === 'win32' && (ext === '.cmd' || ext === '.bat'),
        };
      }
    }
  }

  return null;
}

/**
 * Terminates a child process and its entire process tree cleanly on Windows (taskkill /T /F)
 * so no zombie CLI processes remain open.
 */
export function terminateProcessTree(
  child: Pick<ChildProcess, 'pid' | 'kill'>,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  return new Promise((resolve) => {
    if (!child.pid) {
      resolve();
      return;
    }

    if (platform === 'win32') {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.on('close', () => resolve());
      killer.on('error', () => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Process already exited
        }
        resolve();
      });
      return;
    }

    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore if already exited
    }
    resolve();
  });
}
