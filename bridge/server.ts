import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import {
  SimulationEngine,
  parseClientMessage,
  serializeWsMessage,
  type AgentRole,
  type BridgeHealthResponse,
  type ServerToClientMessage,
} from '../shared/index';
import { extractCeoPlan } from '../shared/workspace/ceo-plan';
import {
  buildCeoPlanningPrompt,
  normalizeDeliveryPlan,
} from '../shared/workspace/delivery-chain';
import { resolveBridgeConfig } from './config';
import { AutonomousCeoOrchestrator } from './autonomous-ceo';
import { LocalCliRunner } from './cli-runner';
import { LocalLogWatcher } from './log-watcher';
import { runRealMeetingDebate } from './meeting-runner';
import {
  loadPersistedSnapshot,
  savePersistedSnapshot,
} from './persistence';

const startedAt = Date.now();
const config = resolveBridgeConfig();
const engine = new SimulationEngine({ seed: 42 });
// In Puente Real, real AI completions (not 2-tick timers) advance Kanban tasks
engine.setRealOrchestrationMode(true);

// Restore saved company state from disk on startup
const savedState = loadPersistedSnapshot();
if (savedState) {
  engine.hydrateSnapshot(savedState);
  console.log('[LegoAgent Bridge] Estado previo restaurado desde .legoagent-state.json');
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
function schedulePersist(): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    savePersistedSnapshot(buildLiveSnapshot());
  }, 250);
}

const wss = new WebSocketServer({
  host: config.host,
  port: config.wsPort,
});

function broadcast(message: ServerToClientMessage): void {
  const encoded = serializeWsMessage(message);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(encoded);
    }
  }
}

engine.subscribe((event) => {
  schedulePersist();
  if (event.type === 'snapshot') {
    broadcast({ type: 'snapshot', payload: buildLiveSnapshot() });
    return;
  }
  if (event.type === 'bridge.status') {
    scheduleNextAutoTick();
    broadcast({
      type: 'bridge.status',
      payload: {
        ...event.payload,
        mode: 'real',
        connected: true,
        wsUrl: `ws://${config.host}:${config.wsPort}`,
        httpUrl: `http://${config.host}:${config.httpPort}`,
        activeWatchers,
      },
    });
    return;
  }
  broadcast(event);
});

const cliRunner = new LocalCliRunner(config, {
  onStatus: (agentId, status, message) => {
    engine.setAgentRealStatus(agentId, status, message);
    schedulePersist();
    broadcast({ type: 'snapshot', payload: buildLiveSnapshot() });
  },
  onLog: (agentId, level, provider, message) => {
    engine.recordExternalLog(agentId, level, provider, message);
    console.log(`[LegoAgent · ${agentId}] (${provider}/${level}) ${message}`);
  },
  onComplete: (agentId, ok, summary) => {
    autonomousCeo.handleAgentComplete(agentId, ok, summary);
  },
});

const logWatcher = new LocalLogWatcher(config, {
  onActivity: ({ agentId, provider, message }) => {
    broadcast({
      type: 'agent.log',
      payload: {
        id: `watch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        agentId,
        level: 'info',
        source: provider,
        message,
        timestamp: Date.now(),
      },
    });
  },
});

const activeWatchers = logWatcher.start();

function buildLiveSnapshot() {
  const snap = engine.getSnapshot();
  snap.bridgeStatus = {
    ...snap.bridgeStatus,
    mode: 'real',
    connected: true,
    wsUrl: `ws://${config.host}:${config.wsPort}`,
    httpUrl: `http://${config.host}:${config.httpPort}`,
    activeWatchers,
  };
  return snap;
}

wss.on('connection', (socket) => {
  socket.send(
    serializeWsMessage({ type: 'snapshot', payload: buildLiveSnapshot() }),
  );

  socket.on('message', async (raw) => {
    const text = raw.toString('utf8');
    const parsed = parseClientMessage(text);
    if (!parsed) {
      socket.send(
        serializeWsMessage({
          type: 'error',
          payload: { code: 'INVALID_MESSAGE', message: 'Mensaje WS inválido.' },
        }),
      );
      return;
    }

    if (parsed.type === 'sync.request') {
      socket.send(
        serializeWsMessage({ type: 'snapshot', payload: buildLiveSnapshot() }),
      );
      return;
    }

    if (parsed.type === 'ceo.directive') {
      engine.handleClientMessage(parsed);
      const rawProjectPath = parsed.payload.projectPath?.trim();
      let resolvedProjectCwd = process.cwd();

      if (rawProjectPath) {
        const candidate = path.resolve(rawProjectPath);
        if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
          resolvedProjectCwd = candidate;
          const entries = fs.readdirSync(candidate).slice(0, 8);
          const pkgPath = path.join(candidate, 'package.json');
          let pkgLabel = '';
          if (fs.existsSync(pkgPath)) {
            try {
              const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
                name?: string;
              };
              if (pkg.name) pkgLabel = ` (${pkg.name})`;
            } catch {
              // Ignore malformed package.json
            }
          }
          broadcast({
            type: 'agent.log',
            payload: {
              id: `proj_${Date.now()}`,
              agentId: 'tech_lead',
              level: 'success',
              source: 'system',
              message: `Proyecto existente conectado${pkgLabel}: ${candidate} · Archivos: ${entries.join(', ')}`,
              timestamp: Date.now(),
            },
          });
        } else {
          broadcast({
            type: 'agent.log',
            payload: {
              id: `proj_err_${Date.now()}`,
              agentId: 'ai_ceo',
              level: 'warn',
              source: 'system',
              message: `La carpeta indicada no existe en Windows: ${candidate}. Usando workspace actual.`,
              timestamp: Date.now(),
            },
          });
        }
      }

      if (
        parsed.payload.provider &&
        parsed.payload.provider !== 'simulation'
      ) {
        autonomousCeo.configure({
          projectPath: resolvedProjectCwd,
          provider: parsed.payload.provider,
          enabled: true,
        });
        autonomousCeo.markCeoReviewStarted(resolvedProjectCwd, parsed.payload.idea);

        const planFilePath = path.join(process.cwd(), '.legoagent-plan.json');
        const ceoPrompt = [
          buildCeoPlanningPrompt(parsed.payload.idea),
          `Proyecto: ${resolvedProjectCwd}`,
          `Guarda el mismo JSON en "${planFilePath}" o haz POST a http://${config.host}:${config.httpPort}/api/ceo/plan.`,
        ].join('\n');

        await cliRunner.dispatchTask(
          'ai_ceo',
          parsed.payload.provider,
          ceoPrompt,
          resolvedProjectCwd,
        );
      }
      return;
    }

    if (
      parsed.type === 'agent.command' &&
      parsed.payload.command === 'send_prompt' &&
      parsed.payload.provider &&
      parsed.payload.provider !== 'simulation'
    ) {
      engine.handleClientMessage(parsed);
      const activeProject =
        autonomousCeo.getStatus().projectPath ||
        engine.getSnapshot().activeDirective?.projectPath;
      const targetWorkspace =
        activeProject && fs.existsSync(activeProject)
          ? activeProject
          : process.cwd();
      autonomousCeo.configure({
        projectPath: targetWorkspace,
        provider: parsed.payload.provider,
      });
      await cliRunner.dispatchTask(
        parsed.payload.agentId,
        parsed.payload.provider,
        parsed.payload.prompt ?? '',
        targetWorkspace,
      );
      return;
    }

    engine.handleClientMessage(parsed);
    if (parsed.type === 'meeting.start') {
      const activeMeeting = engine
        .getSnapshot()
        .meetings.find((m) => m.status !== 'completed');
      if (activeMeeting) {
        engine.markMeetingAiDriven(activeMeeting.id);
        void runRealMeetingDebate(engine, activeMeeting);
      }
    }
    if (
      parsed.type === 'simulation.control' &&
      parsed.payload.action === 'step'
    ) {
      broadcast({ type: 'snapshot', payload: buildLiveSnapshot() });
    }
  });
});

// REST API Server bound strictly to 127.0.0.1
const httpServer = http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (
    origin === 'http://127.0.0.1:3000' ||
    origin === 'http://localhost:3000'
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const urlPath = req.url?.split('?')[0] ?? '/';

  if (req.method === 'GET' && urlPath === '/api/health') {
    const body: BridgeHealthResponse = {
      ok: true,
      host: config.host,
      wsPort: config.wsPort,
      httpPort: config.httpPort,
      mode: config.mode,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
    return;
  }

  if (req.method === 'GET' && urlPath === '/api/snapshot') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(buildLiveSnapshot()));
    return;
  }

  if (req.method === 'GET' && urlPath === '/api/ceo/autonomous') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, status: autonomousCeo.getStatus() }));
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/ceo/autonomous') {
    let body = '';
    req.on('data', (chunk: Buffer) => {
      body += chunk.toString('utf8');
    });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body) as Parameters<
          AutonomousCeoOrchestrator['configure']
        >[0];
        const status = autonomousCeo.configure(payload);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, status }));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'INVALID_JSON' }));
      }
    });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/ceo/plan') {
    let body = '';
    req.on('data', (chunk: Buffer) => {
      body += chunk.toString('utf8');
    });
    req.on('end', () => {
      try {
        const created = engine.applyAiCeoPlan(planPayloadFromCeo(body));
        if (created.length === 0) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: false,
              error: 'EMPTY_OR_INVALID_PLAN',
            }),
          );
          return;
        }
        schedulePersist();
        autonomousCeo.markPlanReceived();
        broadcast({ type: 'snapshot', payload: buildLiveSnapshot() });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            createdCount: created.length,
            snapshot: buildLiveSnapshot(),
          }),
        );
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'INVALID_JSON' }));
      }
    });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/command') {
    let body = '';
    req.on('data', (chunk: Buffer) => {
      body += chunk.toString('utf8');
    });
    req.on('end', () => {
      const parsed = parseClientMessage(body);
      if (!parsed) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'INVALID_COMMAND' }));
        return;
      }
      engine.handleClientMessage(parsed);
    if (parsed.type === 'meeting.start') {
      const activeMeeting = engine
        .getSnapshot()
        .meetings.find((m) => m.status !== 'completed');
      if (activeMeeting) {
        engine.markMeetingAiDriven(activeMeeting.id);
        void runRealMeetingDebate(engine, activeMeeting);
      }
    }
    if (
      parsed.type === 'simulation.control' &&
      parsed.payload.action === 'step'
    ) {
      broadcast({ type: 'snapshot', payload: buildLiveSnapshot() });
    }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, snapshot: buildLiveSnapshot() }));
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: false, error: 'NOT_FOUND' }));
});

// Ingest real AI-generated Kanban plans dropped into .legoagent-plan.json
const PLAN_STAGING_PATH = path.join(process.cwd(), '.legoagent-plan.json');
function planPayloadFromCeo(raw: string): Parameters<SimulationEngine['applyAiCeoPlan']>[0] {
  const payload = JSON.parse(raw) as Parameters<SimulationEngine['applyAiCeoPlan']>[0];
  const idea = autonomousCeo.peekDeliveryIdea();
  if (!idea) return payload;
  const plan = normalizeDeliveryPlan(idea, extractCeoPlan(raw));
  return {
    summary: plan.summary,
    projectPath:
      typeof payload.projectPath === 'string' && payload.projectPath.trim()
        ? payload.projectPath
        : autonomousCeo.getStatus().projectPath,
    tasks: plan.tasks.map((task) => ({
      title: task.title,
      description: task.description,
      assigneeId: task.assigneeId as AgentRole,
      priority: task.priority === 'critical' ? 'critical' : 'high',
    })),
  };
}

function ingestStagedAiPlan(): boolean {
  if (!fs.existsSync(PLAN_STAGING_PATH)) return false;
  try {
    const raw = fs.readFileSync(PLAN_STAGING_PATH, 'utf8');
    const payload = planPayloadFromCeo(raw);
    const created = engine.applyAiCeoPlan(payload);
    fs.unlinkSync(PLAN_STAGING_PATH);
    if (created.length > 0) {
      schedulePersist();
      broadcast({ type: 'snapshot', payload: buildLiveSnapshot() });
      console.log(
        `[LegoAgent Bridge] Plan real de IA aplicado al Kanban (${created.length} tareas).`,
      );
      return true;
    }
    return false;
  } catch (err) {
    console.warn(
      '[LegoAgent Bridge] No se pudo leer .legoagent-plan.json:',
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}

const autonomousCeo = new AutonomousCeoOrchestrator(engine, cliRunner, {
  config: {
    host: config.host,
    httpPort: config.httpPort,
    planStagingPath: PLAN_STAGING_PATH,
    defaultProvider: config.freellmapiApiKey ? 'freellmapi' : 'ollama',
    freellmapiReady: Boolean(config.freellmapiApiKey),
  },
  broadcast,
  buildLiveSnapshot,
  schedulePersist,
  ingestStagedAiPlan,
});

ingestStagedAiPlan();
const planPollTimer = setInterval(ingestStagedAiPlan, 1500);
autonomousCeo.start();

// Automatic tick loop in Puente Real so AI CEO directives and Kanban tasks advance when running
let autoTickTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleNextAutoTick(): void {
  if (autoTickTimer) {
    clearTimeout(autoTickTimer);
    autoTickTimer = null;
  }
  const { running, speed } = engine.getSnapshot().bridgeStatus;
  if (!running) return;
  const intervalMs = Math.max(400, Math.round(1800 / Math.max(0.25, speed || 1)));
  autoTickTimer = setTimeout(() => {
    autoTickTimer = null;
    const status = engine.getSnapshot().bridgeStatus;
    if (status.running) {
      engine.step(1);
      broadcast({ type: 'snapshot', payload: buildLiveSnapshot() });
      scheduleNextAutoTick();
    }
  }, intervalMs);
}
scheduleNextAutoTick();

httpServer.listen(config.httpPort, config.host, () => {
  console.log(
    `[LegoAgent Bridge] WS  escuchando en ws://${config.host}:${config.wsPort}`,
  );
  console.log(
    `[LegoAgent Bridge] API escuchando en http://${config.host}:${config.httpPort}/api/health`,
  );
  console.log(
    `[LegoAgent Bridge] Watchers activos: ${
      activeWatchers.length > 0 ? activeWatchers.join(', ') : 'ninguno (rutas opcionales)'
    }`,
  );
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[LegoAgent Bridge] Cerrando limpiamente (${signal})...`);
  autonomousCeo.stop();
  clearInterval(planPollTimer);
  if (autoTickTimer) {
    clearTimeout(autoTickTimer);
    autoTickTimer = null;
  }
  await cliRunner.stopAll();
  await logWatcher.stop();
  wss.close();
  httpServer.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
