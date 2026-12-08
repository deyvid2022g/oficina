import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentRole,
  KanbanTask,
  RunnerProvider,
  ServerToClientMessage,
  SimulationEngine,
} from '../shared/index';
import type { LocalCliRunner } from './cli-runner';

export interface AutonomousCeoConfig {
  host: string;
  httpPort: number;
  planStagingPath: string;
  cycleCooldownMs?: number;
  taskCooldownMs?: number;
  errorBackoffMs?: number;
}

export interface AutonomousCeoStatus {
  enabled: boolean;
  projectPath: string;
  provider: Exclude<RunnerProvider, 'simulation'>;
  cycleCount: number;
  activeTaskId: string | null;
  activeAgentId: AgentRole | null;
  inCeoReview: boolean;
  nextActionAt: number;
}

const COLUMN_PRIORITY: Record<KanbanTask['column'], number> = {
  IN_PROGRESS: 0,
  TODO: 1,
  SECURITY_REVIEW: 2,
  QA: 3,
  DOCS: 4,
  DONE: 99,
};

export class AutonomousCeoOrchestrator {
  private enabled = true;
  private projectPath: string;
  private provider: Exclude<RunnerProvider, 'simulation'> =
    (process.env.DEFAULT_PROVIDER as Exclude<RunnerProvider, 'simulation'>) ||
    'ollama';
  private cycleCount = 0;
  private activeTasks = new Map<AgentRole, string>();
  private inCeoReview = false;
  private inCeoReviewStartedAt = 0;
  private nextActionAt = 0;
  private pulseTimer: ReturnType<typeof setInterval> | null = null;

  private readonly maxParallelAgents = Math.max(
    1,
    Number(process.env.MAX_CONCURRENT_AGENTS || 3),
  );
  private readonly cycleCooldownMs: number;
  private readonly taskCooldownMs: number;
  private readonly errorBackoffMs: number;

  constructor(
    private readonly engine: SimulationEngine,
    private readonly cliRunner: LocalCliRunner,
    private readonly deps: {
      config: AutonomousCeoConfig;
      broadcast: (msg: ServerToClientMessage) => void;
      buildLiveSnapshot: () => ReturnType<SimulationEngine['getSnapshot']>;
      schedulePersist: () => void;
      ingestStagedAiPlan: () => boolean;
    },
  ) {
    this.cycleCooldownMs =
      deps.config.cycleCooldownMs ??
      Number(process.env.CEO_CYCLE_COOLDOWN_MS || 45_000);
    this.taskCooldownMs =
      deps.config.taskCooldownMs ??
      Number(process.env.CEO_TASK_COOLDOWN_MS || 5_000);
    this.errorBackoffMs =
      deps.config.errorBackoffMs ??
      Number(process.env.CEO_ERROR_BACKOFF_MS || 30_000);

    const savedProject = engine.getSnapshot().activeDirective?.projectPath;
    this.projectPath =
      savedProject && fs.existsSync(savedProject)
        ? savedProject
        : process.cwd();
  }

  public start(): void {
    if (this.pulseTimer) return;
    // Give the bridge 6 seconds after startup to settle before first autonomous action
    this.nextActionAt = Date.now() + 6_000;
    this.pulseTimer = setInterval(() => {
      void this.pulse();
    }, 3_000);
  }

  public stop(): void {
    if (this.pulseTimer) {
      clearInterval(this.pulseTimer);
      this.pulseTimer = null;
    }
  }

  public configure(opts: {
    enabled?: boolean;
    projectPath?: string;
    provider?: RunnerProvider;
  }): AutonomousCeoStatus {
    if (typeof opts.enabled === 'boolean') {
      this.enabled = opts.enabled;
    }
    if (opts.projectPath && fs.existsSync(opts.projectPath)) {
      this.projectPath = path.resolve(opts.projectPath);
    }
    if (opts.provider && opts.provider !== 'simulation') {
      this.provider = opts.provider;
    }
    if (this.enabled) {
      this.nextActionAt = Date.now() + 1_500;
    }
    return this.getStatus();
  }

  public getStatus(): AutonomousCeoStatus {
    const firstActive = this.activeTasks.entries().next().value as
      | [AgentRole, string]
      | undefined;
    return {
      enabled: this.enabled,
      projectPath: this.projectPath,
      provider: this.provider,
      cycleCount: this.cycleCount,
      activeTaskId: firstActive?.[1] ?? null,
      activeAgentId: this.inCeoReview ? 'ai_ceo' : (firstActive?.[0] ?? null),
      inCeoReview: this.inCeoReview,
      nextActionAt: this.nextActionAt,
    };
  }

  public markCeoReviewStarted(projectPath?: string): void {
    if (projectPath && fs.existsSync(projectPath)) {
      this.projectPath = path.resolve(projectPath);
    }
    this.inCeoReview = true;
    this.inCeoReviewStartedAt = Date.now();
  }

  public markPlanReceived(): void {
    this.inCeoReview = false;
    this.inCeoReviewStartedAt = 0;
    this.nextActionAt = Date.now() + 1_500;
  }

  public handleAgentComplete(
    agentId: AgentRole,
    ok: boolean,
    summary: string,
  ): void {
    // 1. Finished an autonomous AI CEO planning / review round
    if (this.inCeoReview && agentId === 'ai_ceo') {
      this.inCeoReview = false;

      // Immediately ingest any .legoagent-plan.json dropped by the AI CEO
      let ingested = this.deps.ingestStagedAiPlan();

      // If Ollama/AI CEO included the JSON plan inline in its reply, extract & apply it automatically
      if (ok && !ingested && summary.includes('"tasks"')) {
        const jsonMatch = summary.match(/\{[\s\S]*"tasks"\s*:\s*\[[\s\S]*\][\s\S]*\}/);
        if (jsonMatch) {
          try {
            const parsed = JSON.parse(jsonMatch[0]) as {
              summary?: string;
              projectPath?: string;
              tasks?: Array<{
                title?: string;
                description?: string;
                assigneeId?: string;
                priority?: string;
              }>;
            };
            const roleMap: Record<string, AgentRole> = {
              'ai ceo': 'ai_ceo',
              'product manager': 'product_manager',
              'tech lead': 'tech_lead',
              developer: 'developer',
              'code reviewer': 'code_reviewer',
              'qa engineer': 'qa_engineer',
              'security auditor': 'security_auditor',
              'content strategist': 'content_strategist',
              designer: 'designer',
              copywriter: 'copywriter',
              'doc engineer': 'doc_engineer',
              'release manager': 'release_manager',
            };
            const normalizedTasks = (parsed.tasks ?? [])
              .filter((t) => t.title && t.description)
              .map((t) => {
                const rawRole = String(t.assigneeId ?? 'developer')
                  .trim()
                  .toLowerCase();
                const mappedRole =
                  roleMap[rawRole] ?? (rawRole.replace(/\s+/g, '_') as AgentRole);
                const rawPrio = String(t.priority ?? 'high')
                  .trim()
                  .toLowerCase();
                const mappedPrio = (
                  ['low', 'medium', 'high', 'critical'].includes(rawPrio)
                    ? rawPrio
                    : 'high'
                ) as KanbanTask['priority'];
                return {
                  title: String(t.title),
                  description: String(t.description),
                  assigneeId: mappedRole,
                  priority: mappedPrio,
                };
              });

            if (normalizedTasks.length > 0) {
              const created = this.engine.applyAiCeoPlan({
                summary: parsed.summary,
                projectPath: parsed.projectPath ?? this.projectPath,
                tasks: normalizedTasks,
              });
              if (created.length > 0) {
                this.deps.schedulePersist();
                this.deps.broadcast({
                  type: 'snapshot',
                  payload: this.deps.buildLiveSnapshot(),
                });
                ingested = true;
              }
            }
          } catch {
            // Ignore malformed inline JSON
          }
        }
      }

      this.emitLog(
        'ai_ceo',
        ok ? 'success' : 'warn',
        ok
          ? ingested
            ? `Plan de Sprint #${this.cycleCount} cargado en el Kanban. Delegando tareas al equipo.`
            : `Revisión estratégica #${this.cycleCount} completada (sin nuevo plan JSON).`
          : `Revisión #${this.cycleCount} con incidencia. Reintentando en breve.`,
      );
      this.nextActionAt =
        Date.now() + (ok && ingested ? this.taskCooldownMs : this.cycleCooldownMs);
      return;
    }

    // 2. Finished a real Kanban task assigned to a worker agent (supports multiple parallel agents)
    const completedTaskId = this.activeTasks.get(agentId);
    if (completedTaskId) {
      this.activeTasks.delete(agentId);

      if (ok) {
        const snap = this.engine.getSnapshot();
        const task = snap.tasks.find((t) => t.id === completedTaskId);
        if (task && task.column !== 'DONE') {
          const nextColMap: Record<KanbanTask['column'], KanbanTask['column']> = {
            TODO: 'IN_PROGRESS',
            IN_PROGRESS:
              agentId === 'developer' || agentId === 'tech_lead'
                ? 'SECURITY_REVIEW'
                : 'DONE',
            SECURITY_REVIEW: 'QA',
            QA: 'DOCS',
            DOCS: 'DONE',
            DONE: 'DONE',
          };
          const targetCol = nextColMap[task.column];
          this.engine.moveTask(completedTaskId, targetCol);
          this.deps.schedulePersist();
          this.deps.broadcast({
            type: 'snapshot',
            payload: this.deps.buildLiveSnapshot(),
          });
        }
        this.emitLog(
          agentId,
          'success',
          `Tarea completada y actualizada en el Kanban: ${summary.slice(0, 160)}`,
        );
        this.nextActionAt = Date.now() + this.taskCooldownMs;
      } else {
        this.emitLog(
          agentId,
          'error',
          `La tarea requiere reintento (${summary.slice(0, 120)}).`,
        );
        this.nextActionAt = Date.now() + this.errorBackoffMs;
      }
    }
  }

  private getStageAgent(task: KanbanTask): AgentRole {
    if (task.column === 'SECURITY_REVIEW') return 'security_auditor';
    if (task.column === 'QA') return 'qa_engineer';
    if (task.column === 'DOCS') return 'doc_engineer';
    return task.assigneeId;
  }

  private pickNextPendingTasks(limit: number): KanbanTask[] {
    const busyTaskIds = new Set(this.activeTasks.values());
    const tasks = this.engine
      .getSnapshot()
      .tasks.filter((t) => t.column !== 'DONE' && !busyTaskIds.has(t.id));
    if (tasks.length === 0) return [];
    tasks.sort((a, b) => COLUMN_PRIORITY[a.column] - COLUMN_PRIORITY[b.column]);

    const picked: KanbanTask[] = [];
    const seenAgents = new Set<AgentRole>(this.activeTasks.keys());
    for (const t of tasks) {
      if (picked.length >= limit) break;
      const stageAgent = this.getStageAgent(t);
      if (seenAgents.has(stageAgent)) continue;
      seenAgents.add(stageAgent);
      picked.push(t);
    }
    return picked;
  }

  private async pulse(): Promise<void> {
    if (!this.enabled) return;
    const snap = this.engine.getSnapshot();
    if (!snap.bridgeStatus.running) return;
    if (Date.now() < this.nextActionAt) return;

    // Safety watchdog: never let inCeoReview stay stuck for > 3 minutes
    if (
      this.inCeoReview &&
      this.inCeoReviewStartedAt > 0 &&
      Date.now() - this.inCeoReviewStartedAt > 180_000
    ) {
      this.inCeoReview = false;
      this.inCeoReviewStartedAt = 0;
    }

    // Always dispatch pending Kanban tasks to available parallel agents (even if AI CEO is wrapping up)
    const availableSlots = Math.max(
      0,
      this.maxParallelAgents - this.activeTasks.size,
    );
    if (availableSlots > 0) {
      const nextBatch = this.pickNextPendingTasks(availableSlots);
      if (nextBatch.length > 0) {
        await Promise.all(nextBatch.map((task) => this.dispatchRealTask(task)));
        return;
      }
    }

    if (this.inCeoReview) return;

    // Respect Modo Foco: if autoSprintEnabled is false, do NOT open new sprints automatically
    if (snap.bridgeStatus.autoSprintEnabled === false) {
      return;
    }

    // Only start a new CEO planning cycle when all parallel workers are done and Kanban has no open tasks
    const openTasksCount = snap.tasks.filter((t) => t.column !== 'DONE').length;
    if (this.activeTasks.size === 0 && openTasksCount === 0) {
      await this.dispatchAutonomousCeoCycle();
    }
  }

  private async dispatchRealTask(task: KanbanTask): Promise<void> {
    const stageAgent = this.getStageAgent(task);
    this.activeTasks.set(stageAgent, task.id);

    if (task.column === 'TODO') {
      this.engine.moveTask(task.id, 'IN_PROGRESS');
      this.deps.schedulePersist();
      this.deps.broadcast({
        type: 'snapshot',
        payload: this.deps.buildLiveSnapshot(),
      });
    }

    const stageInstruction =
      task.column === 'SECURITY_REVIEW'
        ? 'Audita seguridad, permisos, secretos y vulnerabilidades de este entregable. Si está limpio, aprueba para QA.'
        : task.column === 'QA'
          ? 'Valida pruebas, regresiones y edge cases de este entregable antes de pasarlo a DOCS.'
          : task.column === 'DOCS'
            ? 'Actualiza la documentación / changelog de este entregable para cerrarlo en DONE.'
            : 'Implementa cambios reales y verificados y responde con un resumen breve.';

    const prompt = [
      `Ejecuta esta tarea del tablero Kanban (${task.column}) en el proyecto: ${this.projectPath}`,
      `Tarea: ${task.title}`,
      `Detalles y criterios: ${task.description}`,
      `Prioridad: ${task.priority.toUpperCase()}`,
      stageInstruction,
    ].join('\n');

    this.emitLog(
      stageAgent,
      'info',
      `[${task.column}] Trabajando en: "${task.title}"`,
    );

    await this.cliRunner.dispatchTask(
      stageAgent,
      this.provider,
      prompt,
      this.projectPath,
    );
  }

  private async dispatchAutonomousCeoCycle(): Promise<void> {
    this.cycleCount += 1;
    this.inCeoReview = true;
    this.inCeoReviewStartedAt = Date.now();

    const doneTasks = this.engine
      .getSnapshot()
      .tasks.filter((t) => t.column === 'DONE')
      .slice(-10)
      .map((t) => `- ${t.title}`)
      .join('\n');

    const prompt = [
      `Eres el AI CEO autónomo de LegoAgent Corp (Ronda continua #${this.cycleCount}).`,
      `Tu responsabilidad principal es mantener la empresa operando constantemente, auditar el proyecto real (${this.projectPath}), diseñar estrategias de monetización, adquisición de clientes, retención, producto y calidad técnica usando los MCPs y herramientas disponibles.`,
      doneTasks
        ? `Tareas ya completadas recientemente (NO las repitas):\n${doneTasks}`
        : `No hay tareas completadas aún.`,
      `Instrucciones:`,
      `1. Revisa el estado real del proyecto, métricas, pagos, conversión, UX o deuda técnica.`,
      `2. Define el siguiente sprint de 3 a 5 tareas NUEVAS, concretas y de alto impacto económico o técnico.`,
      `3. Guarda el plan en JSON válido en "${this.deps.config.planStagingPath}" (o POST http://${this.deps.config.host}:${this.deps.config.httpPort}/api/ceo/plan) con formato:`,
      `{"summary":"Objetivo estratégico del Sprint #${this.cycleCount}","projectPath":"${this.projectPath.replace(/\\/g, '\\\\')}","tasks":[{"title":"Título concreto","description":"Entregable medible orientado a ingresos, conversión o estabilidad","assigneeId":"developer|tech_lead|product_manager|content_strategist|copywriter|designer|security_auditor|qa_engineer|doc_engineer","priority":"critical|high|medium"}]}`,
    ].join('\n');

    this.emitLog(
      'ai_ceo',
      'info',
      `Iniciando Ronda Autónoma #${this.cycleCount}: revisando empresa, MCPs y estrategias de ingresos...`,
    );

    await this.cliRunner.dispatchTask(
      'ai_ceo',
      this.provider,
      prompt,
      this.projectPath,
    );
  }

  private emitLog(
    agentId: AgentRole,
    level: 'info' | 'warn' | 'error' | 'success',
    message: string,
  ): void {
    this.engine.recordExternalLog(agentId, level, 'system', message);
    console.log(`[LegoAgent · ${agentId}] (auto/${level}) ${message}`);
  }
}
