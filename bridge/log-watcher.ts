import fs from 'node:fs';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { AgentRole, RunnerProvider } from '../shared/index';
import type { BridgeConfig } from './config';

export interface LogWatcherCallback {
  onActivity: (event: {
    agentId: AgentRole;
    provider: Exclude<RunnerProvider, 'simulation'>;
    filePath: string;
    message: string;
  }) => void;
}

export class LocalLogWatcher {
  private watchers: FSWatcher[] = [];
  private activePaths: string[] = [];

  constructor(
    private readonly config: BridgeConfig,
    private readonly callback: LogWatcherCallback,
  ) {}

  public start(): string[] {
    this.activePaths = [];

    const targets: Array<{
      dir: string;
      provider: Exclude<RunnerProvider, 'simulation'>;
      agentId: AgentRole;
    }> = [
      {
        dir: this.config.antigravityLogsDir,
        provider: 'antigravity',
        agentId: 'tech_lead',
      },
      {
        dir: this.config.cursorLogsDir,
        provider: 'cursor',
        agentId: 'developer',
      },
    ];

    for (const target of targets) {
      if (!target.dir || !fs.existsSync(target.dir)) {
        continue;
      }

      const watcher = chokidar.watch(target.dir, {
        ignoreInitial: true,
        depth: 3,
        awaitWriteFinish: { stabilityThreshold: 250, pollInterval: 100 },
      });

      watcher.on('change', (changedPath: string) => {
        const base = path.basename(changedPath);
        this.callback.onActivity({
          agentId: target.agentId,
          provider: target.provider,
          filePath: changedPath,
          message: `Actividad detectada en ${target.provider}: ${base}`,
        });
      });

      watcher.on('add', (addedPath: string) => {
        const base = path.basename(addedPath);
        this.callback.onActivity({
          agentId: target.agentId,
          provider: target.provider,
          filePath: addedPath,
          message: `Nuevo log/transcripción en ${target.provider}: ${base}`,
        });
      });

      this.watchers.push(watcher);
      this.activePaths.push(target.dir);
    }

    return this.activePaths;
  }

  public getActivePaths(): string[] {
    return [...this.activePaths];
  }

  public async stop(): Promise<void> {
    await Promise.all(this.watchers.map((w) => w.close()));
    this.watchers = [];
    this.activePaths = [];
  }
}
