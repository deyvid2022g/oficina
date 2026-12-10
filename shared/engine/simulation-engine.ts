import {
  AGENT_PROFILE_LIST,
  AGENT_PROFILES,
  DEPARTMENTS,
  DEPARTMENT_LIST,
} from '../config/org-chart';
import type {
  A2AMessage,
  AgentActivityState,
  AgentLogEntry,
  AgentProfile,
  AgentRole,
  AgentRuntimeState,
  BridgeStatus,
  CeoActionPayload,
  CeoDirective,
  CeoDirectiveStep,
  CeoIdeaEvaluation,
  CeoReport,
  CeoReportWorkItem,
  DepartmentId,
  KanbanColumnId,
  KanbanTask,
  MeetingMinutes,
  MeetingSession,
  OfficeSnapshot,
  OwnerEscalation,
  RunnerProvider,
} from '../types/domain';
import {
  DEFAULT_BRIDGE_HTTP_URL,
  DEFAULT_BRIDGE_WS_URL,
  type ClientToServerMessage,
  type ServerToClientMessage,
  type SimulationScenarioId,
} from '../types/ws-contract';
import {
  canAgentAccessZone,
  canTransitionState,
  deriveAgentAnimation,
  getAgentChairPosition,
  resolveAgentDestination,
} from './state-machine';

export const KANBAN_FLOW: readonly KanbanColumnId[] = [
  'TODO',
  'IN_PROGRESS',
  'SECURITY_REVIEW',
  'QA',
  'DOCS',
  'DONE',
];

export type SimulationListener = (event: ServerToClientMessage) => void;

export interface SimulationOptions {
  seed?: number;
  baseTimestampMs?: number;
  tickIntervalMs?: number;
}

/**
 * Deterministic PRNG (Mulberry32) so simulation runs and unit tests are 100% reproducible.
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class SimulationEngine {
  private seed: number;
  private rng: () => number;
  private tickCount = 0;
  private baseTimestampMs: number;
  private tickIntervalMs: number;
  private running = true;
  private autoSprintEnabled = true;
  private speed = 1;
  private idCounter = 0;
  private realOrchestrationMode = false;

  private profiles: Record<string, AgentProfile>;
  private agents: Record<string, AgentRuntimeState>;
  private tasks: KanbanTask[] = [];
  private activeA2AMessages: A2AMessage[] = [];
  private meetings: MeetingSession[] = [];
  private aiDrivenMeetings = new Set<string>();
  private activeDirective: CeoDirective | null = null;
  private directiveStepTick = 0;
  private stepTicks = new Map<number, number>();
  private escalations: OwnerEscalation[] = [];
  private latestReport: CeoReport | null = null;
  private recentLogs: AgentLogEntry[] = [];
  private listeners = new Set<SimulationListener>();

  constructor(options: SimulationOptions = {}) {
    this.seed = options.seed ?? 42;
    this.baseTimestampMs = options.baseTimestampMs ?? 1765000000000;
    this.tickIntervalMs = options.tickIntervalMs ?? 1000;
    this.rng = createSeededRng(this.seed);
    this.profiles = this.createInitialProfiles();
    this.agents = this.createInitialAgents();
    this.tasks = this.createInitialTasks();
  }

  private getProfile(agentId: AgentRole): AgentProfile {
    return this.profiles[agentId] ?? AGENT_PROFILES.developer;
  }

  private getAgent(agentId: AgentRole): AgentRuntimeState | undefined {
    return this.agents[agentId];
  }

  public setRealOrchestrationMode(enabled: boolean): void {
    this.realOrchestrationMode = enabled;
  }

  public setAgentRealStatus(
    agentId: AgentRole,
    status: AgentRuntimeState['runnerStatus'],
    message: string,
    taskId?: string | null,
  ): void {
    const agent = this.agents[agentId];
    if (!agent) return;
    if (status === 'working') {
      this.assignAgentActivity(agentId, 'desk', {
        taskId: taskId ?? agent.currentTaskId ?? null,
        statusMessage: message,
        runnerStatus: 'working',
        forceRelease: true,
      });
      return;
    }
    agent.runnerStatus = status;
    agent.statusMessage = message;
    agent.consumesTokens = false;
    agent.updatedAt = this.getNow();
    if (status === 'done') {
      agent.activityState = 'idle';
      agent.animation = 'celebrate';
      agent.currentTaskId = null;
    } else if (status === 'error') {
      agent.activityState = 'idle';
      agent.animation = 'error';
    } else if (status === 'idle') {
      agent.activityState = 'idle';
      agent.animation = 'idle';
      agent.currentTaskId = null;
    }
    this.emit({ type: 'agent.updated', payload: { ...agent } });
  }

  public recordExternalLog(
    agentId: AgentRole,
    level: AgentLogEntry['level'],
    source: AgentLogEntry['source'],
    message: string,
  ): void {
    this.appendLog(agentId, level, source, message);
  }

  public subscribe(listener: SimulationListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getNow(): number {
    return this.baseTimestampMs + this.tickCount * this.tickIntervalMs;
  }

  public getSnapshot(): OfficeSnapshot {
    const profilesCopy: Record<string, AgentProfile> = {};
    for (const [id, profile] of Object.entries(this.profiles)) {
      profilesCopy[id] = {
        ...profile,
        deskPosition: { ...profile.deskPosition },
        supportedProviders: [...profile.supportedProviders],
        legoColors: { ...profile.legoColors },
      };
    }

    const agentsCopy: Record<string, AgentRuntimeState> = {};
    for (const [id, a] of Object.entries(this.agents)) {
      agentsCopy[id] = {
        ...a,
        position: { ...a.position },
        targetPosition: { ...a.targetPosition },
      };
    }

    return {
      tick: this.tickCount,
      seed: this.seed,
      bridgeStatus: this.getBridgeStatus(),
      profiles: profilesCopy,
      agents: agentsCopy,
      tasks: this.tasks.map((t) => ({ ...t })),
      activeA2AMessages: this.activeA2AMessages.map((m) => ({ ...m })),
      meetings: this.meetings.map((m) => ({
        ...m,
        participantIds: [...m.participantIds],
        turns: m.turns.map((t) => ({ ...t })),
        minutes: m.minutes
          ? {
              decisions: [...m.minutes.decisions],
              actionItems: m.minutes.actionItems.map((item) => ({ ...item })),
              risks: [...m.minutes.risks],
              generatedAt: m.minutes.generatedAt,
            }
          : null,
      })),
      activeDirective: this.activeDirective
        ? {
            ...this.activeDirective,
            steps: this.activeDirective.steps.map((s) => ({ ...s })),
          }
        : null,
      escalations: this.escalations.map((e) => ({ ...e })),
      latestReport: this.latestReport
        ? {
            ...this.latestReport,
            kpis: { ...this.latestReport.kpis },
            workItems: (this.latestReport.workItems ?? []).map((w) => ({
              ...w,
              areasPassed: [...w.areasPassed],
            })),
            departmentBreakdown: this.latestReport.departmentBreakdown.map((d) => ({
              ...d,
            })),
            nextActions: [...this.latestReport.nextActions],
          }
        : null,
      recentLogs: this.recentLogs.map((l) => ({ ...l })),
    };
  }

  public getBridgeStatus(): BridgeStatus {
    return {
      mode: 'simulation',
      connected: true,
      wsUrl: DEFAULT_BRIDGE_WS_URL,
      httpUrl: DEFAULT_BRIDGE_HTTP_URL,
      tick: this.tickCount,
      running: this.running,
      autoSprintEnabled: this.autoSprintEnabled,
      speed: this.speed,
      activeWatchers: [],
      updatedAt: this.getNow(),
    };
  }

  public reset(newSeed?: number): void {
    if (typeof newSeed === 'number') {
      this.seed = newSeed;
    }
    this.rng = createSeededRng(this.seed);
    this.tickCount = 0;
    this.idCounter = 0;
    this.running = true;
    this.speed = 1;
    this.profiles = this.createInitialProfiles();
    this.agents = this.createInitialAgents();
    this.tasks = this.createInitialTasks();
    this.activeA2AMessages = [];
    this.meetings = [];
    this.activeDirective = null;
    this.directiveStepTick = 0;
    this.stepTicks.clear();
    this.escalations = [];
    this.latestReport = null;
    this.recentLogs = [];
    this.emit({ type: 'snapshot', payload: this.getSnapshot() });
  }

  /**
   * Restores a previously persisted snapshot (from localStorage or .legoagent-state.json)
   * so refreshing the browser or restarting the bridge never loses tasks, chats, or hired agents.
   */
  public hydrateSnapshot(snapshot: Partial<OfficeSnapshot>): void {
    if (typeof snapshot.tick === 'number') {
      this.tickCount = snapshot.tick;
    }
    if (typeof snapshot.bridgeStatus?.autoSprintEnabled === 'boolean') {
      this.autoSprintEnabled = snapshot.bridgeStatus.autoSprintEnabled;
    }
    if (snapshot.profiles && Object.keys(snapshot.profiles).length > 0) {
      this.profiles = { ...snapshot.profiles };
    }
    if (snapshot.agents && Object.keys(snapshot.agents).length > 0) {
      this.agents = { ...snapshot.agents };
    }
    if (Array.isArray(snapshot.tasks)) {
      const genericTemplateRegex =
        /^[1-7]\.\s+(Auditoría ejecutiva y hoja de ruta|Desglose de backlog y criterios|Diseño de arquitectura y deuda técnica|Implementación de mejoras prioritarias|Auditoría de seguridad, permisos y datos|Validación QA y suite de pruebas|Documentación técnica y plan de release)/;
      const cleaned = snapshot.tasks.filter(
        (t) => !(t.column === 'DONE' && genericTemplateRegex.test(t.title)),
      );
      const doneTasks = cleaned.filter((t) => t.column === 'DONE').slice(-25);
      const openTasks = cleaned.filter((t) => t.column !== 'DONE');
      this.tasks = [...openTasks, ...doneTasks].map((t) => ({ ...t }));
    }
    if (Array.isArray(snapshot.activeA2AMessages)) {
      this.activeA2AMessages = snapshot.activeA2AMessages.map((m) => ({ ...m }));
    }
    if (Array.isArray(snapshot.meetings)) {
      this.meetings = snapshot.meetings.map((m) => ({
        ...m,
        participantIds: [...m.participantIds],
        turns: m.turns.map((t) => ({ ...t })),
        minutes: m.minutes
          ? {
              decisions: [...m.minutes.decisions],
              actionItems: m.minutes.actionItems.map((i) => ({ ...i })),
              risks: [...m.minutes.risks],
              generatedAt: m.minutes.generatedAt,
            }
          : null,
      }));
    }
    if (snapshot.activeDirective !== undefined) {
      this.activeDirective = snapshot.activeDirective
        ? {
            ...snapshot.activeDirective,
            steps: snapshot.activeDirective.steps.map((s) => ({ ...s })),
          }
        : null;
    }
    if (Array.isArray(snapshot.escalations)) {
      this.escalations = snapshot.escalations.map((e) => ({ ...e }));
    }
    if (snapshot.latestReport !== undefined) {
      this.latestReport = snapshot.latestReport;
    }
    if (Array.isArray(snapshot.recentLogs)) {
      this.recentLogs = snapshot.recentLogs.map((l) => ({ ...l }));
    }
    this.raiseIdCounterFromSnapshot();
    this.emit({ type: 'snapshot', payload: this.getSnapshot() });
  }

  public step(steps = 1): OfficeSnapshot {
    const total = Math.max(1, Math.floor(steps));
    for (let i = 0; i < total; i += 1) {
      this.advanceSingleTick();
    }
    return this.getSnapshot();
  }

  public handleClientMessage(message: ClientToServerMessage): void {
    switch (message.type) {
      case 'ping': {
        this.emit({ type: 'pong', payload: { timestamp: this.getNow() } });
        return;
      }
      case 'sync.request': {
        this.emit({ type: 'snapshot', payload: this.getSnapshot() });
        return;
      }
      case 'simulation.control': {
        const ctrl = message.payload;
        if (ctrl.action === 'play') {
          this.running = true;
          this.emit({ type: 'bridge.status', payload: this.getBridgeStatus() });
        } else if (ctrl.action === 'pause') {
          this.running = false;
          this.emit({ type: 'bridge.status', payload: this.getBridgeStatus() });
        } else if (ctrl.action === 'step') {
          this.step(ctrl.steps ?? 1);
        } else if (ctrl.action === 'reset') {
          this.reset(ctrl.seed);
        } else if (ctrl.action === 'set_speed') {
          this.speed = Math.min(4, Math.max(0.25, ctrl.speed));
          this.emit({ type: 'bridge.status', payload: this.getBridgeStatus() });
        } else if (ctrl.action === 'set_auto_sprint') {
          this.autoSprintEnabled = ctrl.enabled;
          this.appendLog(
            'ai_ceo',
            'info',
            'system',
            ctrl.enabled
              ? 'Modo Continuo activado: el AI CEO abrirá nuevos sprints al terminar el Kanban.'
              : 'Modo Foco activado: el equipo terminará las tareas actuales y esperará en sus sillas (0 tokens).',
          );
          this.emit({ type: 'bridge.status', payload: this.getBridgeStatus() });
        } else if (ctrl.action === 'trigger_scenario') {
          this.triggerScenario(ctrl.scenario);
        }
        return;
      }
      case 'task.create': {
        this.createTask(message.payload);
        return;
      }
      case 'task.move': {
        this.moveTask(message.payload.taskId, message.payload.targetColumn);
        return;
      }
      case 'task.delete': {
        this.deleteTask(message.payload.taskId);
        return;
      }
      case 'agent.command': {
        this.executeAgentCommand(message.payload);
        return;
      }
      case 'meeting.start': {
        this.startMeeting(
          message.payload.topic,
          message.payload.participantIds,
          message.payload.roomId,
        );
        return;
      }
      case 'ceo.directive': {
        this.submitCeoIdea(message.payload.idea, message.payload.projectPath);
        return;
      }
      case 'ceo.report.request': {
        this.generateCeoReport();
        return;
      }
      case 'agent.hire': {
        this.hireAgent(message.payload);
        return;
      }
      case 'agent.fire': {
        this.fireAgent(message.payload.agentId);
        return;
      }
      case 'escalation.resolve': {
        this.resolveEscalation(
          message.payload.escalationId,
          message.payload.decision,
        );
        return;
      }
    }
  }

  public hireAgent(input: {
    displayName: string;
    title: string;
    departmentId: DepartmentId;
    torsoColor?: string;
    soulMarkdown?: string;
  }): AgentProfile {
    const cleanName = input.displayName.trim();
    if (!cleanName) {
      throw new Error('El nombre del nuevo agente no puede estar vacío.');
    }

    const dept = DEPARTMENTS[input.departmentId];
    const existingInDept = Object.values(this.profiles).filter(
      (p) => p.departmentId === input.departmentId,
    );
    const slotIdx = existingInDept.length;
    const baseAnchor = existingInDept[0]?.deskPosition ?? { x: 0, y: 0, z: 0 };
    const colOffset = (slotIdx % 2) * 2.4;
    const rowOffset = Math.floor(slotIdx / 2) * 2.4;
    const clampedX = Math.max(-8.8, Math.min(8.8, baseAnchor.x + colOffset));
    const clampedZ = Math.max(-7.2, Math.min(5.6, baseAnchor.z - rowOffset));

    const id = this.nextId('hire') as AgentRole;
    const profile: AgentProfile = {
      id,
      displayName: cleanName,
      title: input.title.trim() || `Especialista de ${dept.name}`,
      departmentId: input.departmentId,
      floor: dept.floor,
      homeZoneId: dept.zoneId,
      deskPosition: {
        x: Number(clampedX.toFixed(2)),
        y: 0,
        z: Number(clampedZ.toFixed(2)),
      },
      canEnterCeoOffice: input.departmentId === 'executive',
      isCustomHired: true,
      supportedProviders: ['simulation', 'antigravity', 'cursor'],
      legoColors: {
        head: '#F2CD37',
        torso: input.torsoColor || dept.legoColorHex,
        legs: '#1B2A34',
        accent: dept.accentColorHex,
      },
      soulMarkdown:
        input.soulMarkdown?.trim() ||
        `# SOUL.md — ${cleanName}\n- Rol: ${input.title.trim() || dept.name}\n- Opera autónomamente reportando al AI CEO.`,
    };

    this.profiles[id] = profile;
    const chairPos = getAgentChairPosition(id, this.profiles);
    this.agents[id] = {
      agentId: id,
      activityState: 'idle',
      animation: 'idle',
      runnerStatus: 'idle',
      provider: 'simulation',
      currentZoneId: profile.homeZoneId,
      targetZoneId: profile.homeZoneId,
      position: { ...chairPos },
      targetPosition: { ...chairPos },
      isMoving: false,
      isSeated: true,
      facingYaw: Math.PI,
      monitorActive: false,
      consumesTokens: false,
      currentTaskId: null,
      talkingToAgentId: null,
      meetingId: null,
      statusMessage: 'Recién contratado · Sentado en su escritorio (0 tokens)',
      isPaused: false,
      updatedAt: this.getNow(),
    };

    this.appendLog(
      'ai_ceo',
      'success',
      'system',
      `RRHH: Contratado ${profile.displayName} (${profile.title}) en ${dept.name}.`,
    );
    this.emit({ type: 'snapshot', payload: this.getSnapshot() });
    return profile;
  }

  public fireAgent(agentId: AgentRole): boolean {
    if (agentId === 'ai_ceo') {
      this.appendLog(
        'ai_ceo',
        'warn',
        'system',
        'No se puede despedir al AI CEO (Director principal de la empresa).',
      );
      return false;
    }
    const existing = this.profiles[agentId];
    if (!existing) {
      return false;
    }

    delete this.profiles[agentId];
    delete this.agents[agentId];

    // Reassign open tasks from fired agent to Product Manager (or AI CEO if PM was fired)
    const fallbackOwner: AgentRole = this.profiles.product_manager
      ? 'product_manager'
      : 'ai_ceo';
    for (const task of this.tasks) {
      if (task.assigneeId === agentId && task.column !== 'DONE') {
        task.assigneeId = fallbackOwner;
        task.updatedAt = this.getNow();
      }
    }

    this.appendLog(
      'ai_ceo',
      'warn',
      'system',
      `RRHH: ${existing.displayName} ha sido despedido. Sus tareas pendientes fueron reasignadas a ${this.getProfile(fallbackOwner).displayName}.`,
    );
    this.emit({ type: 'snapshot', payload: this.getSnapshot() });
    return true;
  }

  public createEscalation(
    agentId: AgentRole,
    title: string,
    reason: string,
  ): OwnerEscalation {
    const escalation: OwnerEscalation = {
      id: this.nextId('esc'),
      agentId,
      severity: 'critical',
      title,
      reason,
      status: 'pending',
      createdAt: this.getNow(),
      resolvedAt: null,
    };
    this.escalations.push(escalation);
    this.emit({ type: 'escalation.updated', payload: { ...escalation } });
    this.appendLog(
      agentId,
      'warn',
      'system',
      `[ESCALACIÓN CRÍTICA AL DUEÑO] ${title}: ${reason}`,
    );
    return escalation;
  }

  public resolveEscalation(
    escalationId: string,
    decision: 'approved' | 'rejected',
  ): OwnerEscalation | null {
    const esc = this.escalations.find((e) => e.id === escalationId);
    if (!esc) return null;
    esc.status = decision;
    esc.resolvedAt = this.getNow();
    this.emit({ type: 'escalation.updated', payload: { ...esc } });
    this.appendLog(
      'ai_ceo',
      decision === 'approved' ? 'success' : 'error',
      'system',
      `Dueño ${decision === 'approved' ? 'AUTORIZÓ' : 'RECHAZÓ'} la escalación "${esc.title}".`,
    );
    return esc;
  }

  public generateCeoReport(): CeoReport {
    const now = this.getNow();
    const allAgents = Object.values(this.agents);
    const activeAgents = allAgents.filter((a) => a.consumesTokens).length;
    const tasksDone = this.tasks.filter((t) => t.column === 'DONE').length;
    const tasksInProgress = this.tasks.filter((t) => t.column !== 'DONE').length;
    const pendingEscalations = this.escalations.filter(
      (e) => e.status === 'pending',
    ).length;

    const departmentBreakdown = DEPARTMENT_LIST.map((dept) => {
      const members = Object.values(this.profiles).filter(
        (p) => p.departmentId === dept.id,
      );
      const activeCount = members.filter(
        (m) => this.agents[m.id]?.consumesTokens,
      ).length;
      return {
        departmentId: dept.id,
        name: dept.name,
        headcount: members.length,
        activeCount,
      };
    });

    const projectSummary = this.activeDirective
      ? `Proyecto activo: "${this.activeDirective.idea}"${
          this.activeDirective.projectPath
            ? ` (${this.activeDirective.projectPath})`
            : ''
        } — Paso ${Math.min(
          this.activeDirective.currentStepIndex + 1,
          this.activeDirective.steps.length,
        )}/${this.activeDirective.steps.length} (${this.activeDirective.status}).`
      : 'Sin directiva estratégica activa. Todo el equipo está listo en sus puestos (0 tokens).';

    const nextActions = [
      pendingEscalations > 0
        ? `Resolver ${pendingEscalations} autorización(es) crítica(s) pendiente(s) del dueño.`
        : 'Sin bloqueos críticos: los departamentos siguen operando autónomamente.',
      'Mantener cadencia de contenido + producto para acelerar adquisición y monetización.',
      'Ejecutar auditoría de Seguridad y QA antes de cada publicación en producción.',
    ];

    const columnOrder: Record<KanbanColumnId, number> = {
      DONE: 0,
      DOCS: 1,
      QA: 2,
      SECURITY_REVIEW: 3,
      IN_PROGRESS: 4,
      TODO: 5,
    };

    const sortedTasks = [...this.tasks].sort(
      (a, b) => columnOrder[a.column] - columnOrder[b.column],
    );

    const workItems: CeoReportWorkItem[] = sortedTasks.map((task) => {
      const owner = this.getProfile(task.assigneeId);
      const deptName = DEPARTMENTS[owner.departmentId].name;

      // Determine every department/area the task passed through
      const areas = new Set<string>(['Dirección']);
      areas.add(deptName);
      if (
        task.securityApproved ||
        task.column === 'SECURITY_REVIEW' ||
        task.column === 'QA' ||
        task.column === 'DOCS' ||
        task.column === 'DONE'
      ) {
        areas.add('Seguridad');
      }
      if (
        task.qaPassed ||
        task.column === 'QA' ||
        task.column === 'DOCS' ||
        task.column === 'DONE'
      ) {
        areas.add('Programación y QA');
      }
      if (task.docsUpdated || task.column === 'DOCS' || task.column === 'DONE') {
        areas.add('Documentación y Ops');
      }

      // Find latest concrete execution log from this owner
      const ownerLogs = this.recentLogs.filter(
        (l) =>
          l.agentId === task.assigneeId &&
          !l.message.startsWith('Modelo optimizado:') &&
          !l.message.startsWith('Conversación real creada'),
      );
      const latestSuccessLog = [...ownerLogs]
        .reverse()
        .find((l) => l.level === 'success');

      const combined = `${task.title} ${task.description}`;
      const isBugFix =
        /error|crash|fallo|bug|typeerror|corregir|blindar|vulnerab|cancelad|bloqueo|resiliencia|aislamiento/i.test(
          combined,
        );

      const errorFixed = isBugFix
        ? `Falla / riesgo detectado en "${task.title}"`
        : 'Sin fallo bloqueante (mejora de producto, conversión o ingresos)';

      const howFixed = latestSuccessLog
        ? `${latestSuccessLog.message} · Detalle técnico: ${task.description}`
        : task.column === 'TODO'
          ? `Pendiente de ejecución. Plan técnico: ${task.description}`
          : `En ejecución activa (${task.column}): ${task.description}`;

      return {
        taskId: task.id,
        title: task.title,
        status: task.column,
        ownerName: owner.displayName,
        departmentName: deptName,
        workDone:
          task.column === 'DONE'
            ? `Entregado y cerrado por ${owner.displayName}: ${task.title}`
            : `En etapa ${task.column} (${owner.displayName}): ${task.title}`,
        errorFixed,
        howFixed,
        areasPassed: Array.from(areas),
        isBugFix,
      };
    });

    const markdown = [
      `# Reporte Ejecutivo Detallado — AI CEO (LegoAgent Corp)`,
      `**Personal:** ${allAgents.length} agentes (${activeAgents} activos) | **DONE:** ${tasksDone} | **En curso:** ${tasksInProgress} | **Alertas:** ${pendingEscalations}`,
      ``,
      `## Resumen de Proyecto`,
      projectSummary,
      ``,
      `## Catálogo de Trabajo Realizado, Errores Corregidos y Áreas`,
      ...(workItems.length === 0
        ? ['- Sin tareas registradas todavía en el Kanban.']
        : workItems.map(
            (w, idx) =>
              `### ${idx + 1}. [${w.status}] ${w.title}\n- **Trabajo hecho:** ${w.workDone}\n- **Error / problema atacado:** ${w.errorFixed}\n- **Cómo se resolvió:** ${w.howFixed}\n- **Áreas por donde pasó:** ${w.areasPassed.join(' -> ')}`,
          )),
      ``,
      `## Estado por Departamento`,
      ...departmentBreakdown.map(
        (d) => `- **${d.name}**: ${d.headcount} agente(s), ${d.activeCount} trabajando`,
      ),
    ].join('\n');

    const report: CeoReport = {
      id: this.nextId('rep'),
      generatedAt: now,
      headline: this.activeDirective
        ? `Reporte CEO: ${this.activeDirective.idea.slice(0, 56)}`
        : 'Reporte Ejecutivo Detallado — LegoAgent Corp',
      projectSummary,
      kpis: {
        totalAgents: allAgents.length,
        activeAgents,
        tasksDone,
        tasksInProgress,
        pendingEscalations,
      },
      workItems,
      departmentBreakdown,
      nextActions,
      markdown,
    };

    this.latestReport = report;
    this.appendLog(
      'ai_ceo',
      'success',
      'system',
      `Reporte Ejecutivo generado (${tasksDone} DONE, ${tasksInProgress} en curso, ${pendingEscalations} alertas críticas).`,
    );
    this.emit({ type: 'ceo.report', payload: report });
    return report;
  }

  public evaluateIdeaWithMatrix(idea: string): CeoIdeaEvaluation {
    const lower = idea.toLowerCase();
    const highValue =
      /venta|ingreso|cliente|pago|lanzamiento|cuaderno|producto|contenido|marketing|segur|mvp|app/.test(
        lower,
      );
    const urgent =
      /hoy|urgente|continuar|ahora|lanzamiento|release|error|fix|corregir/.test(
        lower,
      );
    const complex =
      /arquitectura|migra|blockchain|ia|3d|plataforma|completo|todo/.test(lower);
    const risky =
      /pago|auth|login|producci|secreto|permiso|dinero|externo/.test(lower);
    const trivialOrNoise =
      /chiste|color random|sin sentido|nada|prueba tonta/.test(lower);

    const impact = trivialOrNoise ? 3 : highValue ? 9 : 7;
    const urgency = trivialOrNoise ? 2 : urgent ? 8 : 6;
    const complexity = complex ? 6 : 4;
    const risk = risky ? 5 : 3;
    const score = impact * 2 + urgency - (complexity + risk);

    const verdict: CeoIdeaEvaluation['verdict'] =
      score >= 12 ? 'GO' : score >= 6 ? 'LATER' : 'NO-GO';

    return { impact, urgency, complexity, risk, score, verdict };
  }

  public getCurrentTimeboxBlock(): string {
    const phase = this.tickCount % 6;
    switch (phase) {
      case 0:
        return '09:00 Morning Briefing & Standup';
      case 1:
      case 2:
        return '09:15-12:30 Bloque Deep Work';
      case 3:
        return '14:00-15:00 Sala de Juntas (Ideas/Seguridad)';
      case 4:
        return '15:00-17:30 Bloque Cierre, QA, Marketing y Docs';
      default:
        return '17:30 Cierre Ejecutivo (End-of-Day Report)';
    }
  }

  /**
   * Sends a user idea (optionally targeting an existing Windows project folder)
   * to the AI CEO (Director), who evaluates it using the SOUL.md Decision Matrix
   * and decomposes approved ideas into a parallel multi-department workflow with
   * SI/NO review gates (Code Review -> Security -> QA), rework loops, Docs/Release,
   * and FINAL executive approval by the AI CEO.
   */
  public submitCeoIdea(
    idea: string,
    projectPath?: string,
    options?: { fullTeam?: boolean },
  ): CeoDirective {
    const cleanIdea = idea.trim();
    if (!cleanIdea) {
      throw new Error('La idea para el Director no puede estar vacía.');
    }
    const cleanProjectPath = projectPath?.trim() || undefined;

    const now = this.getNow();
    const projectLabel = cleanProjectPath
      ? cleanProjectPath.split(/[\\/]/).filter(Boolean).pop() ?? cleanProjectPath
      : 'workspace actual';

    const evaluation = this.evaluateIdeaWithMatrix(cleanIdea);
    const deadlineBlock = this.getCurrentTimeboxBlock();
    const lower = cleanIdea.toLowerCase();
    const includesContentOrSales =
      Boolean(options?.fullTeam) ||
      /contenido|marketing|venta|diseñ|disen|copy|redes|publici|monetiz|cuaderno|lanzamiento|marca|todos|empresa|completo|landing|web|app/.test(
        lower,
      );

    interface RawBlueprintItem {
      title: string;
      description: string;
      ownerId: AgentRole;
      kanbanColumn: KanbanColumnId;
      phase: number;
      stage: CeoDirectiveStep['stage'];
      reworkTargetOwnerId?: AgentRole | null;
    }

    const customHires = Object.values(this.profiles).filter((p) => p.isCustomHired);

    const rawBlueprint: RawBlueprintItem[] =
      evaluation.verdict === 'NO-GO'
        ? [
            {
              title: `Evaluación NO-GO (Score ${evaluation.score})`,
              description: `Descartada por bajo impacto/alto riesgo en ${projectLabel}. Proteger foco del equipo (${deadlineBlock}).`,
              ownerId: 'ai_ceo',
              kanbanColumn: 'DONE',
              phase: 0,
              stage: 'ceo_approval',
            },
          ]
        : evaluation.verdict === 'LATER'
          ? [
              {
                title: `Evaluación LATER — Definir alcance MVP 2h (Score ${evaluation.score})`,
                description: `Acotar experimento mínimo viable en ${projectLabel} con métricas claras antes de invertir ingeniería.`,
                ownerId: 'ai_ceo',
                kanbanColumn: 'IN_PROGRESS',
                phase: 0,
                stage: 'plan',
              },
              {
                title: `Priorizar backlog de MVP mínimo`,
                description: `Definir criterios de aceptación y entregables acotados para validar hipótesis en ${projectLabel}.`,
                ownerId: 'product_manager',
                kanbanColumn: 'IN_PROGRESS',
                phase: 1,
                stage: 'build',
              },
              {
                title: `Prototipo rápido de validación UI/UX`,
                description: `Diseñar flujo interactivo mínimo para probar con usuarios sin sobrecarga técnica.`,
                ownerId: 'designer',
                kanbanColumn: 'IN_PROGRESS',
                phase: 1,
                stage: 'build',
              },
              {
                title: `Revisión y aprobación final del MVP`,
                description: `Validar prototipo y criterios de éxito antes de aprobar paso a producción.`,
                ownerId: 'ai_ceo',
                kanbanColumn: 'DONE',
                phase: 2,
                stage: 'ceo_approval',
                reworkTargetOwnerId: 'product_manager',
              },
            ]
          : [
              // Phase 0: AI CEO receives & delegates
              {
                title: `Dirección y delegación estratégica (${projectLabel})`,
                description: `Evaluar objetivo "${cleanIdea}", definir KPIs y delegar frentes paralelos con compuertas de calidad (${deadlineBlock}).`,
                ownerId: 'ai_ceo',
                kanbanColumn: 'IN_PROGRESS',
                phase: 0,
                stage: 'plan',
              },
              // Phase 1: Product Manager scopes backlog & unblocks parallel departments
              {
                title: `Desglose de backlog y criterios de aceptación`,
                description: `Convertir la directiva en entregables paralelos con criterios estrictos de seguridad y QA.`,
                ownerId: 'product_manager',
                kanbanColumn: 'IN_PROGRESS',
                phase: 1,
                stage: 'plan',
              },
              // Phase 2: PARALLEL EXECUTION across Engineering + Marketing/Design + Custom Hires
              {
                title: `Diseño de arquitectura y estructura técnica`,
                description: `Definir módulos críticos, contratos y aislamiento seguro en ${projectLabel}.`,
                ownerId: 'tech_lead',
                kanbanColumn: 'IN_PROGRESS',
                phase: 2,
                stage: 'build',
              },
              {
                title: `Implementación de funcionalidad principal`,
                description: `Desarrollar cambios priorizados manteniendo tipado estricto, limpieza y cero fugas.`,
                ownerId: 'developer',
                kanbanColumn: 'IN_PROGRESS',
                phase: 2,
                stage: 'build',
              },
              ...(includesContentOrSales
                ? [
                    {
                      title: `Estrategia de crecimiento y distribución`,
                      description: `Definir palancas de adquisición, canales y métricas para ${projectLabel}.`,
                      ownerId: 'content_strategist' as AgentRole,
                      kanbanColumn: 'IN_PROGRESS' as KanbanColumnId,
                      phase: 2,
                      stage: 'build' as const,
                    },
                    {
                      title: `Diseño visual y experiencia UI/UX`,
                      description: `Construir interfaz, jerarquía visual y usabilidad en pantallas clave.`,
                      ownerId: 'designer' as AgentRole,
                      kanbanColumn: 'IN_PROGRESS' as KanbanColumnId,
                      phase: 2,
                      stage: 'build' as const,
                    },
                    {
                      title: `Copywriting y propuesta de valor`,
                      description: `Redactar mensajes claros orientados a conversión y claridad operativa.`,
                      ownerId: 'copywriter' as AgentRole,
                      kanbanColumn: 'IN_PROGRESS' as KanbanColumnId,
                      phase: 2,
                      stage: 'build' as const,
                    },
                  ]
                : []),
              ...customHires.map((hire) => ({
                title: `Entregable de ${hire.displayName} (${hire.title})`,
                description: `Ejecutar objetivos especializados de ${hire.title} alineados a "${cleanIdea}".`,
                ownerId: hire.id,
                kanbanColumn: 'IN_PROGRESS' as KanbanColumnId,
                phase: 2,
                stage: 'build' as const,
              })),
              // Phase 3: REVIEW GATES (Code Review + Security Auditor with SI/NO rework loop!)
              {
                title: `Code Review técnico (SI / NO)`,
                description: `Revisar calidad de código, manejo de errores y deuda técnica; devolver a Developer si hay fallos.`,
                ownerId: 'code_reviewer',
                kanbanColumn: 'SECURITY_REVIEW',
                phase: 3,
                stage: 'review_gate',
                reworkTargetOwnerId: 'developer',
              },
              {
                title: `Auditoría de seguridad y cero fugas (SI / NO)`,
                description: `Auditar secretos, permisos, aislamiento y fugas; si es NO, devolver al responsable hasta quedar limpio.`,
                ownerId: 'security_auditor',
                kanbanColumn: 'SECURITY_REVIEW',
                phase: 3,
                stage: 'review_gate',
                reworkTargetOwnerId: 'developer',
              },
              // Phase 4: QA Verification Gate (runs ONLY after Code Review & Security approve)
              {
                title: `Validación QA y pruebas de regresión (SI / NO)`,
                description: `Ejecutar suite de pruebas y casos límite; devolver a Developer si detecta bugs.`,
                ownerId: 'qa_engineer',
                kanbanColumn: 'QA',
                phase: 4,
                stage: 'review_gate',
                reworkTargetOwnerId: 'developer',
              },
              // Phase 5: Documentation & Release Prep (ONLY after ALL reviews pass!)
              {
                title: `Documentación técnica y operativa`,
                description: `Documentar arquitectura verificada, acuerdos de seguridad y guía de operación.`,
                ownerId: 'doc_engineer',
                kanbanColumn: 'DOCS',
                phase: 5,
                stage: 'docs',
              },
              {
                title: `Empaquetado y checklist de release`,
                description: `Preparar versión final verificada y entregársela al AI CEO para visto bueno.`,
                ownerId: 'release_manager',
                kanbanColumn: 'DOCS',
                phase: 5,
                stage: 'docs',
              },
              // Phase 6: FINAL EXECUTIVE APPROVAL BY AI CEO (Workflow ALWAYS closes here!)
              {
                title: `Revisión y aprobación final del AI CEO`,
                description: `Auditar que Code Review, Seguridad sin fugas, QA y Documentación estén aprobados y dar cierre oficial.`,
                ownerId: 'ai_ceo',
                kanbanColumn: 'DONE',
                phase: 6,
                stage: 'ceo_approval',
                reworkTargetOwnerId: 'doc_engineer',
              },
            ];

    // Filter out any fired agents and wire phase-to-phase handoffs cleanly
    const activeBlueprint = rawBlueprint.filter((item) =>
      Boolean(this.profiles[item.ownerId]),
    );
    const uniquePhases = Array.from(
      new Set(activeBlueprint.map((item) => item.phase)),
    ).sort((a, b) => a - b);

    const blueprint = activeBlueprint.map((item, idx) => {
      const nextPhase = uniquePhases.find((p) => p > item.phase);
      const nextPhaseLead =
        nextPhase !== undefined
          ? activeBlueprint.find((b) => b.phase === nextPhase)?.ownerId ?? null
          : null;
      return {
        ...item,
        title: `${idx + 1}. ${item.title}`,
        handoffToId: nextPhaseLead,
      };
    });

    const firstPhase = uniquePhases[0] ?? 0;

    const steps: CeoDirectiveStep[] = blueprint.map((item, idx) => {
      const isInitialPhase = item.phase === firstPhase;
      const task = this.createTask({
        title: item.title,
        description: item.description,
        assigneeId: item.ownerId,
        priority:
          item.stage === 'ceo_approval' || item.ownerId === 'security_auditor' || idx === 0
            ? 'critical'
            : 'high',
      });
      if (isInitialPhase && evaluation.verdict !== 'NO-GO') {
        task.column = 'IN_PROGRESS';
        task.updatedAt = now;
        this.emit({ type: 'task.updated', payload: { ...task } });
      }
      return {
        order: idx + 1,
        title: item.title,
        ownerId: item.ownerId,
        handoffToId: item.handoffToId,
        kanbanColumn: item.kanbanColumn,
        status:
          evaluation.verdict === 'NO-GO'
            ? 'completed'
            : isInitialPhase
              ? 'in_progress'
              : 'pending',
        taskId: task.id,
        phase: item.phase,
        stage: item.stage,
        reworkTargetOwnerId: item.reworkTargetOwnerId ?? null,
        reviewVerdict:
          item.stage === 'review_gate' || item.stage === 'ceo_approval'
            ? 'pending'
            : undefined,
        reworkCount: 0,
        reviewNotes: null,
      };
    });

    const executiveAction: CeoActionPayload = {
      ceo_action: evaluation.verdict === 'GO' ? 'DELEGATE' : 'EVALUATE_IDEA',
      priority: evaluation.score >= 16 ? 'P0_CRITICAL' : 'P1_HIGH',
      decision_summary:
        evaluation.verdict === 'GO'
          ? `APROBADO (GO · Score ${evaluation.score}): delegando ${steps.length} tareas con ejecución paralela, auditorías SI/NO con retrabajo y aprobación final del AI CEO.`
          : evaluation.verdict === 'LATER'
            ? `APLAZAR / PROTOTIPAR (LATER · Score ${evaluation.score}): asignado MVP en paralelo a Product Manager + Designer con revisión final del AI CEO.`
            : `RECHAZADO (NO-GO · Score ${evaluation.score}): protegido el foco del equipo para no consumir tokens en bajo impacto.`,
      assignments: steps.map((s) => {
        const prof = this.getProfile(s.ownerId);
        return {
          department: DEPARTMENTS[prof.departmentId].name,
          agent_role: prof.displayName,
          task_title: s.title,
          deadline_block: deadlineBlock,
          success_criteria:
            'Aprobado por Code Review, Seguridad sin fugas, QA, Documentación y visto bueno final del AI CEO.',
        };
      }),
      requires_founder_approval: evaluation.risk >= 5,
    };

    const directive: CeoDirective = {
      id: this.nextId('dir'),
      idea: cleanIdea,
      ...(cleanProjectPath ? { projectPath: cleanProjectPath } : {}),
      evaluation,
      executiveAction,
      createdAt: now,
      status: evaluation.verdict === 'NO-GO' ? 'completed' : 'executing',
      executionMode: 'parallel',
      currentStepIndex: 0,
      currentPhase: firstPhase,
      steps,
    };

    this.activeDirective = directive;
    this.directiveStepTick = 0;
    this.stepTicks.clear();

    if (evaluation.verdict !== 'NO-GO') {
      for (const step of steps) {
        if (step.status === 'in_progress') {
          this.stepTicks.set(step.order, 0);
          this.assignAgentActivity(step.ownerId, 'desk', {
            taskId: step.taskId,
            statusMessage: `${evaluation.verdict} (Score ${evaluation.score}) · ${step.title}`,
            runnerStatus: 'working',
            forceRelease: true,
          });
        }
      }
    }

    this.appendLog(
      'ai_ceo',
      evaluation.verdict === 'NO-GO' ? 'warn' : 'success',
      'system',
      JSON.stringify(executiveAction),
    );
    this.emit({
      type: 'directive.updated',
      payload: {
        ...directive,
        steps: directive.steps.map((s) => ({ ...s })),
      },
    });

    return directive;
  }

  /**
   * Activates ALL departments concurrently (all 12+ LEGO agents working together at once)
   * on a unified parallel sprint that flows through Build -> Review Gates (with SI/NO rework)
   * -> Docs & Release -> Final AI CEO approval.
   */
  public launchFullCompanySprint(
    idea = 'Lanzamiento integral de plataforma segura, diseño, marketing, QA y release',
  ): CeoDirective {
    const directive = this.submitCeoIdea(idea, undefined, { fullTeam: true });

    // Immediately activate Phase 0 + Phase 1 + Phase 2 builders AND put reviewers/docs in active prep
    // so the entire 12-agent office works simultaneously from tick 0!
    const now = this.getNow();
    const prepByRole: Partial<Record<AgentRole, string>> = {
      product_manager: 'Alineando criterios de aceptación para todos los equipos',
      tech_lead: 'Diseñando arquitectura concurrente del sprint',
      developer: 'Implementando módulos core del lanzamiento',
      content_strategist: 'Planificando campaña y canales de adquisición',
      designer: 'Diseñando sistema visual y flujo UI/UX',
      copywriter: 'Redactando propuesta de valor y copys',
      code_reviewer: 'Preparando checklist de Code Review y estándares',
      security_auditor: 'Ejecutando modelado de amenazas y control de fugas',
      qa_engineer: 'Preparando matriz de pruebas E2E y casos borde',
      doc_engineer: 'Estructurando documentación técnica del release',
      release_manager: 'Configurando checklist de despliegue y rollback',
    };

    // Fast-forward Phase 0 & Phase 1 straight into active Phase 2 parallel build so all builders start immediately
    for (const step of directive.steps) {
      if ((step.phase ?? 0) <= 1) {
        step.status = 'completed';
        const t = this.tasks.find((task) => task.id === step.taskId);
        if (t) {
          t.column = 'DONE';
          t.approvedByCeo = true;
          t.updatedAt = now;
          this.emit({ type: 'task.updated', payload: { ...t } });
        }
      } else if (step.phase === 2) {
        step.status = 'in_progress';
        this.stepTicks.set(step.order, 0);
        const t = this.tasks.find((task) => task.id === step.taskId);
        if (t) {
          t.column = 'IN_PROGRESS';
          t.updatedAt = now;
          this.emit({ type: 'task.updated', payload: { ...t } });
        }
      }
    }
    directive.currentPhase = 2;
    const firstActiveIdx = directive.steps.findIndex((s) => s.status === 'in_progress');
    directive.currentStepIndex = firstActiveIdx >= 0 ? firstActiveIdx : 0;

    // Put EVERY agent in the company to work at their desk right now
    for (const profile of Object.values(this.profiles)) {
      const ownStep = directive.steps.find((s) => s.ownerId === profile.id);
      this.assignAgentActivity(profile.id, 'desk', {
        taskId: ownStep?.taskId ?? null,
        statusMessage:
          prepByRole[profile.id] ??
          `Trabajando en sprint global: ${directive.idea.slice(0, 42)}`,
        runnerStatus: 'working',
        forceRelease: true,
      });
    }

    // Kick off a visible coordination A2A from AI CEO to Tech Lead so the office feels alive right away
    if (this.profiles.tech_lead) {
      this.triggerA2ADialogue(
        'ai_ceo',
        'tech_lead',
        'Sprint global activado: todos los equipos trabajando en paralelo. Al terminar, pasa por Seguridad, QA, Docs y vuelve a mí para aprobación final.',
        directive.steps[0]?.taskId ?? null,
      );
    }

    this.appendLog(
      'ai_ceo',
      'success',
      'system',
      `Sprint Equipo Completo activado: ${Object.keys(this.profiles).length} agentes trabajando en paralelo con flujo de revisión SI/NO hasta aprobación final del AI CEO.`,
    );
    this.emit({ type: 'snapshot', payload: this.getSnapshot() });
    return directive;
  }

  /**
   * Replaces placeholder directive tasks with real, concrete tasks generated by an AI agent.
   */
  public applyAiCeoPlan(plan: {
    summary?: string;
    projectPath?: string;
    tasks: Array<{
      title: string;
      description: string;
      assigneeId?: AgentRole;
      priority?: KanbanTask['priority'];
      column?: KanbanColumnId;
    }>;
  }): KanbanTask[] {
    const validTasks = (plan.tasks ?? [])
      .map((t) => ({
        title: String(t.title ?? '').trim(),
        description: String(t.description ?? '').trim(),
        assigneeId: (t.assigneeId && this.profiles[t.assigneeId]
          ? t.assigneeId
          : 'developer') as AgentRole,
        priority: (t.priority &&
        ['low', 'medium', 'high', 'critical'].includes(t.priority)
          ? t.priority
          : 'high') as KanbanTask['priority'],
        column: (t.column &&
        ['TODO', 'IN_PROGRESS', 'SECURITY_REVIEW', 'QA', 'DOCS', 'DONE'].includes(
          t.column,
        )
          ? t.column
          : undefined) as KanbanColumnId | undefined,
      }))
      .filter((t) => t.title.length > 0 && t.description.length > 0);

    if (validTasks.length === 0) return [];

    // Remove previous directive's placeholder tasks so only the real AI plan remains
    if (this.activeDirective) {
      const oldIds = new Set(this.activeDirective.steps.map((s) => s.taskId));
      this.tasks = this.tasks.filter((t) => !oldIds.has(t.id));
    }

    // Deduplicate against existing open tasks and keep DONE history bounded to 25 items
    const existingTitles = new Set(
      this.tasks
        .filter((t) => t.column !== 'DONE')
        .map((t) => t.title.trim().toLowerCase()),
    );
    const dedupedTasks = validTasks.filter(
      (t) => !existingTitles.has(t.title.toLowerCase()),
    );
    if (dedupedTasks.length === 0) return [];

    const doneHistory = this.tasks.filter((t) => t.column === 'DONE').slice(-25);
    const openHistory = this.tasks.filter((t) => t.column !== 'DONE');
    this.tasks = [...openHistory, ...doneHistory];

    const now = this.getNow();
    const created: KanbanTask[] = [];
    const steps: CeoDirectiveStep[] = dedupedTasks.map((item, idx) => {
      const targetCol: KanbanColumnId =
        item.column ?? (idx === 0 ? 'IN_PROGRESS' : 'TODO');
      const task: KanbanTask = {
        id: this.nextId('task'),
        title: item.title,
        description: item.description,
        assigneeId: item.assigneeId,
        reviewerId: null,
        column: targetCol,
        priority: item.priority,
        requiresApproval: item.priority === 'critical',
        approvedByCeo: true,
        securityApproved: targetCol === 'QA' || targetCol === 'DOCS' || targetCol === 'DONE',
        qaPassed: targetCol === 'DOCS' || targetCol === 'DONE',
        docsUpdated: targetCol === 'DONE',
        createdAt: now,
        updatedAt: now,
      };
      this.tasks.push(task);
      created.push(task);

      const nextOwner = dedupedTasks[idx + 1]?.assigneeId ?? null;
      return {
        order: idx + 1,
        title: task.title,
        ownerId: task.assigneeId,
        handoffToId: nextOwner,
        kanbanColumn:
          targetCol === 'TODO' ? 'IN_PROGRESS' : targetCol,
        status: idx === 0 ? 'in_progress' : 'pending',
        taskId: task.id,
      };
    });

    if (this.activeDirective) {
      this.activeDirective = {
        ...this.activeDirective,
        ...(plan.summary?.trim() ? { idea: plan.summary.trim() } : {}),
        ...(plan.projectPath?.trim()
          ? { projectPath: plan.projectPath.trim() }
          : {}),
        status: 'executing',
        currentStepIndex: 0,
        steps,
      };
    } else {
      const summary = plan.summary?.trim() || validTasks[0]!.title;
      const evaluation = this.evaluateIdeaWithMatrix(summary);
      this.activeDirective = {
        id: this.nextId('dir'),
        idea: summary,
        ...(plan.projectPath?.trim()
          ? { projectPath: plan.projectPath.trim() }
          : {}),
        evaluation,
        executiveAction: {
          ceo_action: 'DELEGATE',
          priority: 'P1_HIGH',
          decision_summary: summary,
          assignments: steps.map((s) => {
            const prof = this.getProfile(s.ownerId);
            return {
              department: DEPARTMENTS[prof.departmentId].name,
              agent_role: prof.displayName,
              task_title: s.title,
              deadline_block: this.getCurrentTimeboxBlock(),
              success_criteria: 'Entregable validado en Kanban.',
            };
          }),
          requires_founder_approval: false,
        },
        createdAt: now,
        status: 'executing',
        currentStepIndex: 0,
        steps,
      };
    }
    this.directiveStepTick = 0;

    const firstTask = created[0];
    if (firstTask) {
      this.assignAgentActivity(firstTask.assigneeId, 'desk', {
        taskId: firstTask.id,
        statusMessage: `Ejecutando: ${firstTask.title}`,
        runnerStatus: 'working',
        forceRelease: true,
      });
    }

    this.appendLog(
      'ai_ceo',
      'success',
      'system',
      `Plan real del AI CEO aplicado (${created.length} tareas): ${plan.summary?.trim() || created[0]!.title}`,
    );
    this.emit({ type: 'snapshot', payload: this.getSnapshot() });
    return created;
  }

  public createTask(input: {
    title: string;
    description: string;
    assigneeId: AgentRole;
    priority: KanbanTask['priority'];
  }): KanbanTask {
    const now = this.getNow();
    const task: KanbanTask = {
      id: this.nextId('task'),
      title: input.title,
      description: input.description,
      column: 'TODO',
      assigneeId: input.assigneeId,
      reviewerId: null,
      priority: input.priority,
      requiresApproval: input.priority === 'critical',
      approvedByCeo: input.priority !== 'critical',
      securityApproved: false,
      qaPassed: false,
      docsUpdated: false,
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.push(task);
    this.emit({ type: 'task.created', payload: { ...task } });
    this.appendLog(
      'product_manager',
      'info',
      'simulation',
      `Nueva tarea creada en TODO: "${task.title}" asignada a ${this.getProfile(task.assigneeId).displayName}.`,
    );
    return task;
  }

  public deleteTask(taskId: string): boolean {
    const before = this.tasks.length;
    this.tasks = this.tasks.filter((t) => t.id !== taskId);
    if (this.tasks.length === before) {
      return false;
    }
    this.emit({ type: 'snapshot', payload: this.getSnapshot() });
    return true;
  }

  public moveTask(taskId: string, targetColumn: KanbanColumnId): KanbanTask | null {
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task) {
      return null;
    }
    task.column = targetColumn;
    task.updatedAt = this.getNow();

    if (targetColumn === 'IN_PROGRESS') {
      this.assignAgentActivity(task.assigneeId, 'desk', {
        taskId: task.id,
        statusMessage: `Trabajando en: ${task.title}`,
        runnerStatus: 'working',
      });
    } else if (targetColumn === 'SECURITY_REVIEW') {
      task.reviewerId = 'security_auditor';
      this.triggerA2ADialogue(
        task.assigneeId,
        'security_auditor',
        `Solicito auditoría de seguridad para "${task.title}" (127.0.0.1 y permisos Windows).`,
        task.id,
      );
    } else if (targetColumn === 'QA') {
      task.securityApproved = true;
      task.reviewerId = 'qa_engineer';
      this.assignAgentActivity('qa_engineer', 'review', {
        taskId: task.id,
        targetAgentId: task.assigneeId,
        statusMessage: `Validando QA para: ${task.title}`,
        runnerStatus: 'working',
        forceRelease: true,
      });
    } else if (targetColumn === 'DOCS') {
      task.qaPassed = true;
      this.assignAgentActivity('doc_engineer', 'desk', {
        taskId: task.id,
        statusMessage: `Actualizando documentación de: ${task.title}`,
        runnerStatus: 'working',
        forceRelease: true,
      });
    } else if (targetColumn === 'DONE') {
      task.docsUpdated = true;
      this.completeAgentWork(task.assigneeId, `Entregable completado: ${task.title}`);
    }

    this.emit({ type: 'task.updated', payload: { ...task } });
    return task;
  }

  public triggerA2ADialogue(
    fromAgentId: AgentRole,
    toAgentId: AgentRole,
    text: string,
    taskId: string | null = null,
  ): A2AMessage {
    const now = this.getNow();
    const msg: A2AMessage = {
      id: this.nextId('a2a'),
      fromAgentId,
      toAgentId,
      text,
      taskId,
      timestamp: now,
      ttlMs: 8000,
    };
    // Replace any older active bubble from the same speaker so stale bubbles never stack
    this.activeA2AMessages = this.activeA2AMessages.filter(
      (m) => m.fromAgentId !== fromAgentId,
    );
    this.activeA2AMessages.push(msg);

    const toProfile = this.getProfile(toAgentId);
    const mustMeetInSharedRoom = !canAgentAccessZone(
      fromAgentId,
      toProfile.homeZoneId,
      this.profiles,
    );

    if (mustMeetInSharedRoom) {
      // Non-executive talking to CEO/PM: BOTH meet together in Meeting Room A (never solo!)
      const toAgent = this.getAgent(toAgentId);
      const sharedRoom: 'meeting_room_a' | 'meeting_room_b' =
        toAgent?.targetZoneId === 'meeting_room_b'
          ? 'meeting_room_b'
          : 'meeting_room_a';

      this.assignAgentActivity(fromAgentId, 'a2a', {
        targetAgentId: toAgentId,
        forceMeetingRoom: sharedRoom,
        taskId,
        statusMessage: `Reunido con ${toProfile.displayName} en sala`,
        runnerStatus: 'working',
        forceRelease: true,
      });

      // Keep receiver's seat if already in that room; otherwise invite them to join the table!
      if (!toAgent || toAgent.activityState !== 'meeting') {
        if (toAgent && toAgent.targetZoneId === sharedRoom && toAgent.activityState === 'a2a') {
          toAgent.statusMessage = `Recibiendo a ${this.getProfile(fromAgentId).displayName}`;
          toAgent.talkingToAgentId = fromAgentId;
          toAgent.updatedAt = now;
          this.emit({ type: 'agent.updated', payload: { ...toAgent } });
        } else {
          this.assignAgentActivity(toAgentId, 'a2a', {
            targetAgentId: fromAgentId,
            forceMeetingRoom: sharedRoom,
            taskId,
            statusMessage: `Recibiendo a ${this.getProfile(fromAgentId).displayName}`,
            runnerStatus: 'working',
            forceRelease: true,
          });
        }
      }
    } else {
      this.assignAgentActivity(fromAgentId, 'a2a', {
        targetAgentId: toAgentId,
        taskId,
        statusMessage: `Entregando a ${toProfile.displayName}`,
        runnerStatus: 'working',
        forceRelease: true,
      });

      const toAgent = this.getAgent(toAgentId);
      if (!toAgent || toAgent.activityState !== 'meeting') {
        this.assignAgentActivity(toAgentId, 'a2a', {
          targetAgentId: fromAgentId,
          stayAtOwnDesk: true,
          taskId,
          statusMessage: `Recibiendo de ${this.getProfile(fromAgentId).displayName}`,
          runnerStatus: 'working',
          forceRelease: true,
        });
      }
    }

    this.emit({ type: 'a2a.message', payload: { ...msg } });
    this.appendLog(
      fromAgentId,
      'info',
      'simulation',
      `[A2A -> ${toProfile.displayName}] ${text}`,
    );
    return msg;
  }

  public startMeeting(
    topic: string,
    participantIds: AgentRole[],
    roomId: 'meeting_room_a' | 'meeting_room_b' = 'meeting_room_a',
  ): MeetingSession {
    const uniqueParticipants = Array.from(new Set(participantIds)).slice(0, 4);
    if (uniqueParticipants.length < 2) {
      throw new Error('Una reunión requiere entre 2 y 4 agentes participantes.');
    }

    const now = this.getNow();
    const meeting: MeetingSession = {
      id: this.nextId('mtg'),
      topic,
      roomId,
      participantIds: uniqueParticipants,
      status: 'gathering',
      currentTurnIndex: 0,
      turns: [],
      minutes: null,
      startedAt: now,
      endedAt: null,
    };
    this.meetings.push(meeting);

    uniqueParticipants.forEach((agentId, seatIdx) => {
      this.assignAgentActivity(agentId, 'meeting', {
        meetingId: meeting.id,
        meetingRoomId: roomId,
        meetingSeatIndex: seatIdx,
        statusMessage: `En reunión: ${topic}`,
        runnerStatus: 'working',
      });
    });

    this.emit({ type: 'meeting.updated', payload: { ...meeting } });
    this.appendLog(
      uniqueParticipants[0]!,
      'info',
      'simulation',
      `Reunión iniciada en ${roomId}: "${topic}" (${uniqueParticipants.length} participantes).`,
    );
    return meeting;
  }

  public triggerScenario(scenario: SimulationScenarioId): void {
    if (scenario === 'full_company_sprint') {
      this.launchFullCompanySprint();
      return;
    }

    if (scenario === 'security_audit_a2a') {
      const task = this.tasks[0];
      if (task) {
        this.moveTask(task.id, 'SECURITY_REVIEW');
      } else {
        this.triggerA2ADialogue(
          'developer',
          'security_auditor',
          '¿Puedes revisar el binding en 127.0.0.1 y el manejo de taskkill en Windows?',
        );
      }
      return;
    }

    if (scenario === 'architecture_meeting') {
      this.startMeeting(
        'Arquitectura Puente Local Windows + NavMesh 2 Niveles',
        ['ai_ceo', 'tech_lead', 'developer', 'security_auditor'],
        'meeting_room_a',
      );
      return;
    }

    // Default: feature_delivery
    const firstTodo = this.tasks.find((t) => t.column === 'TODO');
    if (firstTodo) {
      this.moveTask(firstTodo.id, 'IN_PROGRESS');
    } else {
      const created = this.createTask({
        title: 'Conectar runner CLI de Cursor y Antigravity en Windows',
        description: 'Implementar spawn con windowsHide: true y cierre limpio de procesos.',
        assigneeId: 'developer',
        priority: 'high',
      });
      this.moveTask(created.id, 'IN_PROGRESS');
    }
  }

  private executeAgentCommand(payload: {
    agentId: AgentRole;
    command: 'approve' | 'reject' | 'pause' | 'resume' | 'send_prompt';
    prompt?: string;
    provider?: RunnerProvider;
    taskId?: string;
  }): void {
    const agent = this.getAgent(payload.agentId);
    if (!agent) return;
    const profile = this.getProfile(payload.agentId);
    const now = this.getNow();

    if (payload.command === 'pause') {
      agent.isPaused = true;
      agent.runnerStatus = 'waiting_approval';
      agent.statusMessage = 'Pausado manualmente por el operador';
      agent.animation = deriveAgentAnimation({
        activityState: agent.activityState,
        isMoving: false,
        runnerStatus: agent.runnerStatus,
      });
      agent.updatedAt = now;
      this.emit({ type: 'agent.updated', payload: { ...agent } });
      this.appendLog(payload.agentId, 'warn', 'system', 'Agente pausado por el usuario.');
      return;
    }

    if (payload.command === 'resume') {
      agent.isPaused = false;
      agent.runnerStatus = agent.activityState === 'idle' ? 'idle' : 'working';
      agent.statusMessage =
        agent.activityState === 'idle'
          ? 'Sentado en su escritorio (0 tokens)'
          : 'Reanudando ejecución';
      agent.animation = deriveAgentAnimation({
        activityState: agent.activityState,
        isMoving: agent.isMoving,
        runnerStatus: agent.runnerStatus,
      });
      agent.updatedAt = now;
      this.emit({ type: 'agent.updated', payload: { ...agent } });
      this.appendLog(payload.agentId, 'info', 'system', 'Agente reanudado por el usuario.');
      return;
    }

    if (payload.command === 'approve') {
      agent.isPaused = false;
      // Check if this agent owns an active directive step first
      const activeStep = this.activeDirective?.steps.find(
        (s) =>
          s.ownerId === payload.agentId &&
          (s.status === 'in_progress' || s.status === 'handoff' || s.status === 'rework'),
      );
      if (this.activeDirective && activeStep) {
        activeStep.reviewVerdict = 'approved';
        activeStep.reviewNotes = `Aprobado con visto bueno junto al Fundador.`;
        this.completeSingleDirectiveStep(this.activeDirective, activeStep);
        this.appendLog(
          payload.agentId,
          'success',
          'system',
          `Aprobado: "${activeStep.title}". Avanzando al siguiente paso del flujo.`,
        );
        return;
      }

      const targetTask =
        this.tasks.find((t) => t.id === (payload.taskId ?? agent.currentTaskId)) ??
        this.tasks.find((t) => t.assigneeId === payload.agentId && t.column !== 'DONE') ??
        null;
      if (targetTask) {
        targetTask.approvedByCeo = payload.agentId === 'ai_ceo' ? true : targetTask.approvedByCeo;
        if (payload.agentId === 'security_auditor') targetTask.securityApproved = true;
        if (payload.agentId === 'code_reviewer') targetTask.codeReviewed = true;
        if (payload.agentId === 'qa_engineer') targetTask.qaPassed = true;
        if (payload.agentId === 'doc_engineer') targetTask.docsUpdated = true;
        const nextCol = this.getNextKanbanColumn(targetTask.column);
        if (nextCol) {
          this.moveTask(targetTask.id, nextCol);
        }
        this.appendLog(
          payload.agentId,
          'success',
          'system',
          `Aprobado "${targetTask.title}" -> movido a ${targetTask.column}.`,
        );
      } else {
        this.appendLog(
          payload.agentId,
          'success',
          'system',
          `Aprobación registrada para ${profile.displayName}.`,
        );
      }
      return;
    }

    if (payload.command === 'reject') {
      const reason = payload.prompt?.trim() || 'Se detectaron observaciones que deben corregirse';
      agent.runnerStatus = 'error';
      agent.animation = 'error';
      agent.statusMessage = `Corrección solicitada: ${reason}`;
      agent.updatedAt = now;
      this.emit({ type: 'agent.updated', payload: { ...agent } });

      // If this agent is on an active review gate (or CEO final review), bounce task back to previous owner!
      const activeStep = this.activeDirective?.steps.find(
        (s) =>
          s.ownerId === payload.agentId &&
          (s.status === 'in_progress' || s.status === 'handoff'),
      );
      if (this.activeDirective && activeStep && activeStep.reworkTargetOwnerId) {
        this.triggerStepRework(this.activeDirective, activeStep, reason);
        return;
      }

      // Otherwise bounce their current Kanban task back to IN_PROGRESS
      const targetTask =
        this.tasks.find((t) => t.id === (payload.taskId ?? agent.currentTaskId)) ??
        this.tasks.find((t) => t.assigneeId === payload.agentId && t.column !== 'DONE') ??
        null;
      if (targetTask) {
        targetTask.reworkCount = (targetTask.reworkCount ?? 0) + 1;
        targetTask.lastRejectionReason = reason;
        targetTask.securityApproved = false;
        targetTask.qaPassed = false;
        targetTask.column = 'IN_PROGRESS';
        targetTask.updatedAt = now;
        this.emit({ type: 'task.updated', payload: { ...targetTask } });
      }

      this.appendLog(
        payload.agentId,
        'error',
        'system',
        `Devuelto para corrección (${reason}). La tarea regresó a IN_PROGRESS hasta quedar validada.`,
      );
      return;
    }

    if (payload.command === 'send_prompt') {
      const provider = payload.provider ?? agent.provider;
      const userText = payload.prompt?.trim() ?? '';
      agent.provider = provider;
      this.appendLog(
        payload.agentId,
        'info',
        'system',
        `Fundador -> ${profile.displayName}: ${userText || '(vacío)'}`,
      );

      if (provider === 'freellmapi') {
        this.assignAgentActivity(payload.agentId, 'desk', {
          taskId: payload.taskId ?? agent.currentTaskId ?? null,
          statusMessage: userText
            ? `Consultando FreeLLMAPI: ${userText.slice(0, 90)}`
            : 'Consultando FreeLLMAPI...',
          runnerStatus: 'working',
          forceRelease: true,
        });
        return;
      }

      if (!this.realOrchestrationMode) {
        this.handleSimulatedAgentConversation(
          payload.agentId,
          userText,
          provider,
          payload.taskId,
        );
      } else {
        this.assignAgentActivity(payload.agentId, 'desk', {
          statusMessage: userText
            ? `Atendiendo orden directa (${provider}): ${userText}`
            : `Ejecutando tarea en ${provider}`,
          runnerStatus: 'working',
          forceRelease: true,
        });
      }
    }
  }

  private handleSimulatedAgentConversation(
    agentId: AgentRole,
    userText: string,
    provider: RunnerProvider,
    taskId?: string,
  ): void {
    const profile = this.getProfile(agentId);
    const agent = this.getAgent(agentId);
    const lower = userText.toLowerCase();
    const openTasks = this.tasks.filter((t) => t.column !== 'DONE');
    const doneTasks = this.tasks.filter((t) => t.column === 'DONE');
    const myOpenTasks = openTasks.filter((t) => t.assigneeId === agentId);

    // 1. AI CEO Conversation — can report status, launch Full-Company Sprint, or start a real Directive
    if (agentId === 'ai_ceo') {
      if (/todos|a la vez|paralelo|activar equipo|sprint completo/.test(lower)) {
        const dir = this.launchFullCompanySprint(
          userText.length > 18
            ? userText
            : 'Sprint integral con todos los departamentos trabajando en paralelo',
        );
        this.appendLog(
          agentId,
          'success',
          provider,
          `AI CEO: ¡Listo, Fundador! Activé a los ${Object.keys(this.profiles).length} agentes en paralelo (${dir.steps.length} pasos). El flujo pasará por Code Review, Seguridad sin fugas, QA, Documentación y volverá a mí para la aprobación final.`,
        );
        return;
      }

      if (/reporte|estado|resumen|avance|como van|cómo van|hola|status/.test(lower) && userText.length < 55) {
        const report = this.generateCeoReport();
        const activeSteps = this.activeDirective
          ? this.activeDirective.steps.filter((s) => s.status === 'in_progress' || s.status === 'rework')
          : [];
        const stageSummary =
          activeSteps.length > 0
            ? `Etapa actual: ${activeSteps.map((s) => this.getProfile(s.ownerId).displayName).join(', ')}.`
            : 'No hay directiva activa en curso.';
        this.appendLog(
          agentId,
          'success',
          provider,
          `AI CEO [${this.getCurrentTimeboxBlock()}]: Tenemos ${report.kpis.activeAgents}/${report.kpis.totalAgents} agentes activos, ${report.kpis.tasksInProgress} tareas abiertas y ${report.kpis.tasksDone} completadas. ${stageSummary} Si me das una orden aquí mismo, la delego al equipo completo.`,
        );
        return;
      }

      if (userText.length >= 6) {
        const dir = this.submitCeoIdea(userText);
        const builders = dir.steps
          .filter((s) => s.stage === 'build')
          .map((s) => this.getProfile(s.ownerId).displayName);
        this.appendLog(
          agentId,
          'success',
          provider,
          `AI CEO: Recibido, Fundador. Evalué "${userText}" -> ${dir.evaluation?.verdict ?? 'GO'} (Score ${dir.evaluation?.score ?? 15}). Ya creé ${dir.steps.length} tareas en Kanban (${builders.join(', ') || 'equipo asignado'}). Pasará por Seguridad, QA y Docs, y al final volverá a mí para aprobación ejecutiva.`,
        );
        return;
      }
    }

    // 2. Reviewers (Security Auditor, Code Reviewer, QA Engineer) — can reject/return or approve tasks!
    const isReviewer =
      agentId === 'security_auditor' ||
      agentId === 'code_reviewer' ||
      agentId === 'qa_engineer';
    if (isReviewer) {
      const targetTask =
        (taskId ? this.tasks.find((t) => t.id === taskId) : null) ??
        (agent?.currentTaskId
          ? this.tasks.find((t) => t.id === agent.currentTaskId)
          : null) ??
        this.tasks.find(
          (t) =>
            (agentId === 'qa_engineer' && t.column === 'QA') ||
            ((agentId === 'security_auditor' || agentId === 'code_reviewer') &&
              t.column === 'SECURITY_REVIEW'),
        ) ??
        null;

      if (/rechaz|devolv|devuelv|fuga|vulnerab|fallo|bug|no pasa|correg/.test(lower)) {
        const activeGate = this.activeDirective?.steps.find(
          (s) => s.ownerId === agentId && (s.status === 'in_progress' || s.status === 'handoff'),
        );
        if (this.activeDirective && activeGate) {
          this.triggerStepRework(this.activeDirective, activeGate, userText);
          this.appendLog(
            agentId,
            'warn',
            provider,
            `${profile.displayName}: Recibido. Marqué NO APROBADO y ya devolví el entregable al encargado anterior (${this.getProfile(activeGate.reworkTargetOwnerId ?? 'developer').displayName}) hasta que quede corregido sin fugas.`,
          );
          return;
        }
        const devTarget: AgentRole =
          targetTask && targetTask.assigneeId !== agentId
            ? targetTask.assigneeId
            : this.profiles.developer
              ? 'developer'
              : 'tech_lead';
        if (targetTask) {
          targetTask.column = 'IN_PROGRESS';
          targetTask.securityApproved = false;
          targetTask.qaPassed = false;
          targetTask.reworkCount = (targetTask.reworkCount ?? 0) + 1;
          targetTask.lastRejectionReason = userText;
          targetTask.updatedAt = this.getNow();
          this.emit({ type: 'task.updated', payload: { ...targetTask } });
          this.assignAgentActivity(devTarget, 'desk', {
            taskId: targetTask.id,
            statusMessage: `Corrigiendo devolución de ${profile.displayName}: ${userText}`,
            runnerStatus: 'working',
            forceRelease: true,
          });
        }
        this.triggerA2ADialogue(
          agentId,
          devTarget,
          `NO APROBADO (${profile.displayName}): ${userText}. Corregir y volver a enviar a revisión.`,
          targetTask?.id ?? null,
        );
        this.appendLog(
          agentId,
          'warn',
          provider,
          `${profile.displayName}: Marqué NO APROBADO y devolví "${targetTask?.title ?? 'el entregable'}" a ${this.getProfile(devTarget).displayName} (IN_PROGRESS) hasta corregir "${userText}" sin fugas.`,
        );
        return;
      }

      if (/aprueb|aprob|sin fugas|ok|listo|pasa/.test(lower)) {
        const activeGate = this.activeDirective?.steps.find(
          (s) => s.ownerId === agentId && (s.status === 'in_progress' || s.status === 'handoff'),
        );
        if (this.activeDirective && activeGate) {
          activeGate.reviewVerdict = 'approved';
          this.completeSingleDirectiveStep(this.activeDirective, activeGate);
          this.appendLog(
            agentId,
            'success',
            provider,
            `${profile.displayName}: Compuerta APROBADA. Avanza el flujo hacia la siguiente etapa.`,
          );
          return;
        }
        if (targetTask) {
          if (agentId === 'security_auditor') targetTask.securityApproved = true;
          if (agentId === 'code_reviewer') targetTask.codeReviewed = true;
          if (agentId === 'qa_engineer') targetTask.qaPassed = true;
          targetTask.lastRejectionReason = null;
          const nextCol: KanbanColumnId =
            targetTask.column === 'SECURITY_REVIEW' ? 'QA' : 'DOCS';
          this.moveTask(targetTask.id, nextCol);
          this.appendLog(
            agentId,
            'success',
            provider,
            `${profile.displayName}: APROBADO sin hallazgos. "${targetTask.title}" avanzó a ${nextCol}.`,
          );
          return;
        }
      }
    }

    // 3. Status inquiry for any agent
    if (/^(hola|status|estado|como vas|cómo vas|que haces|qué haces|avance)\??$/i.test(lower)) {
      const currentTask = agent?.currentTaskId
        ? this.tasks.find((t) => t.id === agent.currentTaskId)
        : myOpenTasks[0];
      const taskMsg = currentTask
        ? `Actualmente tengo "${currentTask.title}" en ${currentTask.column} (retrabajos: ${currentTask.reworkCount ?? 0}).`
        : 'Ahora mismo estoy libre en mi escritorio (0 tokens) listo para recibir una tarea.';
      this.appendLog(
        agentId,
        'info',
        provider,
        `${profile.displayName} (${profile.title}): ¡Hola, Fundador! ${taskMsg} Puedes asignarme una tarea concreta o pedirme que coordine con Seguridad, QA o el AI CEO.`,
      );
      return;
    }

    // 4. Collaboration request to another department from chat
    if (/seguridad|auditor/.test(lower) && agentId !== 'security_auditor' && this.profiles.security_auditor) {
      this.triggerA2ADialogue(
        agentId,
        'security_auditor',
        `El Fundador pidió validar contigo: "${userText}"`,
        myOpenTasks[0]?.id ?? null,
      );
      this.appendLog(
        agentId,
        'success',
        provider,
        `${profile.displayName}: Voy camino al escritorio de Security Auditor para validar "${userText}" antes de avanzar.`,
      );
      return;
    }
    if (/ceo|director/.test(lower) && agentId !== 'ai_ceo') {
      this.triggerA2ADialogue(
        agentId,
        'ai_ceo',
        `Reporte directo solicitado por el Fundador: "${userText}"`,
        myOpenTasks[0]?.id ?? null,
      );
      this.appendLog(
        agentId,
        'success',
        provider,
        `${profile.displayName}: Me acerco a la oficina del AI CEO para alinear "${userText}" y solicitar su aprobación.`,
      );
      return;
    }

    // 5. Concrete direct task assignment to this specialist!
    const createdTask = this.createTask({
      title: userText.length > 68 ? `${userText.slice(0, 65)}...` : userText,
      description: `Orden directa del Fundador para ${profile.displayName} (${provider}): ${userText}`,
      assigneeId: agentId,
      priority: 'high',
    });
    createdTask.column = 'IN_PROGRESS';
    createdTask.updatedAt = this.getNow();
    this.emit({ type: 'task.updated', payload: { ...createdTask } });

    this.assignAgentActivity(agentId, 'desk', {
      taskId: createdTask.id,
      statusMessage: `Ejecutando orden del Fundador: ${createdTask.title}`,
      runnerStatus: 'working',
      forceRelease: true,
    });

    this.appendLog(
      agentId,
      'success',
      provider,
      `${profile.displayName}: ¡Entendido! Creé la tarea "${createdTask.title}" en Kanban (EN PROGRESO) y ya estoy trabajando en mi escritorio (${provider}). Al terminar pasará por revisión de Seguridad, QA, Docs y aprobación final del AI CEO.`,
    );
  }

  private advanceSingleTick(): void {
    this.tickCount += 1;
    const now = this.getNow();

    // 1. Expire old A2A dialogue bubbles
    this.activeA2AMessages = this.activeA2AMessages.filter(
      (m) => now - m.timestamp <= m.ttlMs,
    );

    // 2. Move agents smoothly toward their target positions
    for (const agent of Object.values(this.agents)) {
      if (agent.isPaused || !agent.isMoving) {
        continue;
      }
      const dx = agent.targetPosition.x - agent.position.x;
      const dy = agent.targetPosition.y - agent.position.y;
      const dz = agent.targetPosition.z - agent.position.z;
      const dist = Math.hypot(dx, dy, dz);
      const stepDistance = 3.5;

      if (dist <= stepDistance) {
        agent.position = { ...agent.targetPosition };
        agent.currentZoneId = agent.targetZoneId;
        agent.isMoving = false;
      } else {
        const ratio = stepDistance / dist;
        agent.position = {
          x: Number((agent.position.x + dx * ratio).toFixed(3)),
          y: Number((agent.position.y + dy * ratio).toFixed(3)),
          z: Number((agent.position.z + dz * ratio).toFixed(3)),
        };
      }

      agent.animation = deriveAgentAnimation({
        activityState: agent.activityState,
        isMoving: agent.isMoving,
        runnerStatus: agent.runnerStatus,
        isSeated: agent.isSeated,
      });
      agent.updatedAt = now;
      this.emit({ type: 'agent.updated', payload: { ...agent } });
    }

    // 2b. Solo-meeting-room & expired-A2A guard: never leave an agent sitting alone in a meeting room!
    for (const agent of Object.values(this.agents)) {
      if (agent.isPaused || agent.activityState !== 'a2a') continue;
      const inMeetingRoom =
        agent.targetZoneId === 'meeting_room_a' ||
        agent.targetZoneId === 'meeting_room_b';
      const hasActiveA2A = this.activeA2AMessages.some(
        (m) => m.fromAgentId === agent.agentId || m.toAgentId === agent.agentId,
      );
      const peersInSameRoom = inMeetingRoom
        ? Object.values(this.agents).filter(
            (other) =>
              other.agentId !== agent.agentId &&
              other.targetZoneId === agent.targetZoneId,
          ).length
        : 1;

      if (!hasActiveA2A || (inMeetingRoom && peersInSameRoom === 0)) {
        const hasOpenTask = this.tasks.some(
          (t) => t.assigneeId === agent.agentId && t.column !== 'DONE',
        );
        this.assignAgentActivity(agent.agentId, hasOpenTask ? 'desk' : 'idle', {
          statusMessage: hasOpenTask
            ? 'Retomando trabajo en su escritorio'
            : 'Sentado en su escritorio (0 tokens)',
          runnerStatus: hasOpenTask ? 'working' : 'idle',
          forceRelease: true,
        });
      }
    }

    // 3. Advance active meetings (turn-by-turn debate + automatic minutes)
    for (const meeting of this.meetings) {
      if (meeting.status === 'completed') {
        continue;
      }
      const allArrived = meeting.participantIds.every((id) => {
        const a = this.getAgent(id);
        return !a || (!a.isMoving && a.currentZoneId === meeting.roomId);
      });
      if (meeting.status === 'gathering' && allArrived) {
        meeting.status = 'in_progress';
      }
      if (meeting.status === 'in_progress') {
        if (this.aiDrivenMeetings.has(meeting.id)) {
          continue;
        }
        if (meeting.currentTurnIndex < meeting.participantIds.length) {
          const speakerId = meeting.participantIds[meeting.currentTurnIndex]!;
          const speaker = this.getProfile(speakerId);
          const turnText = this.buildMeetingTurnText(speaker.id, meeting.topic);
          meeting.turns.push({
            speakerId,
            text: turnText,
            timestamp: now,
          });
          meeting.currentTurnIndex += 1;
          this.appendLog(
            speakerId,
            'info',
            'simulation',
            `[Sala ${meeting.roomId}] ${turnText}`,
          );
          this.emit({ type: 'meeting.updated', payload: { ...meeting } });
        } else {
          meeting.status = 'completed';
          meeting.endedAt = now;
          meeting.minutes = this.generateMeetingMinutes(meeting, now);
          for (const participantId of meeting.participantIds) {
            this.completeAgentWork(
              participantId,
              `Minuta generada para "${meeting.topic}"`,
            );
          }
          this.emit({ type: 'meeting.updated', payload: { ...meeting } });
        }
      }
    }

    // 4. Advance ordered CEO Directive pipeline if active, otherwise default Kanban flow
    // In real orchestration mode (Puente Real), real AI completions drive Kanban transitions.
    if (!this.realOrchestrationMode) {
      if (this.activeDirective && this.activeDirective.status !== 'completed') {
        this.advanceDirectivePipeline();
      } else if (this.tickCount % 3 === 0) {
        this.progressNextTaskDeterministically();
      }
    }
  }

  private triggerStepRework(
    directive: CeoDirective,
    gateStep: CeoDirectiveStep,
    reason: string,
  ): void {
    const targetOwner: AgentRole =
      gateStep.reworkTargetOwnerId && this.profiles[gateStep.reworkTargetOwnerId]
        ? gateStep.reworkTargetOwnerId
        : this.profiles.developer
          ? 'developer'
          : 'tech_lead';
    const reviewerName = this.getProfile(gateStep.ownerId).displayName;
    const targetName = this.getProfile(targetOwner).displayName;

    gateStep.status = 'rework';
    gateStep.reviewVerdict = 'rejected';
    gateStep.reworkCount = (gateStep.reworkCount ?? 0) + 1;
    gateStep.reviewNotes = reason;
    this.stepTicks.set(gateStep.order, 0);

    // Bounce the Kanban task back to IN_PROGRESS for rework
    const gateTask = this.tasks.find((t) => t.id === gateStep.taskId);
    if (gateTask) {
      gateTask.column = 'IN_PROGRESS';
      gateTask.reworkCount = (gateTask.reworkCount ?? 0) + 1;
      gateTask.lastRejectionReason = reason;
      gateTask.securityApproved = false;
      gateTask.updatedAt = this.getNow();
      this.emit({ type: 'task.updated', payload: { ...gateTask } });
    }

    // Reviewer walks over to previous owner via A2A to explain what must be fixed
    this.triggerA2ADialogue(
      gateStep.ownerId,
      targetOwner,
      `NO APROBADO (${reviewerName}): ${reason}. ${targetName}, corrígelo y vuelve a enviármelo.`,
      gateStep.taskId,
    );

    // Put the previous owner back to work fixing the issue
    this.assignAgentActivity(targetOwner, 'desk', {
      taskId: gateStep.taskId,
      statusMessage: `Corrigiendo hallazgo de ${reviewerName}: ${reason}`,
      runnerStatus: 'working',
      forceRelease: true,
    });

    this.appendLog(
      gateStep.ownerId,
      'warn',
      'simulation',
      `[REVISIÓN NO APROBADA #${gateStep.reworkCount}] ${reviewerName} devolvió "${gateStep.title}" a ${targetName}: ${reason}`,
    );
    this.emit({
      type: 'directive.updated',
      payload: {
        ...directive,
        steps: directive.steps.map((s) => ({ ...s })),
      },
    });
  }

  private advanceDirectivePipeline(): void {
    const directive = this.activeDirective;
    if (!directive || directive.status === 'completed') return;

    const activeSteps = directive.steps.filter(
      (s) =>
        s.status === 'in_progress' ||
        s.status === 'handoff' ||
        s.status === 'rework',
    );
    if (activeSteps.length === 0) {
      this.activateNextDirectivePhase(directive);
      return;
    }

    let changed = false;

    for (const step of activeSteps) {
      const owner = this.getAgent(step.ownerId);
      if (owner?.isPaused) continue;

      const ticks = (this.stepTicks.get(step.order) ?? 0) + 1;
      this.stepTicks.set(step.order, ticks);

      // 1. Active REWORK loop: previous owner fixes the finding, then hands it BACK to the reviewer for re-audit!
      if (step.status === 'rework') {
        const fixerId: AgentRole =
          step.reworkTargetOwnerId && this.profiles[step.reworkTargetOwnerId]
            ? step.reworkTargetOwnerId
            : 'developer';
        if (ticks >= 2) {
          step.status = 'in_progress';
          step.reviewVerdict = 'pending';
          this.stepTicks.set(step.order, 0);

          const gateTask = this.tasks.find((t) => t.id === step.taskId);
          if (gateTask) {
            gateTask.column = step.kanbanColumn;
            gateTask.updatedAt = this.getNow();
            this.emit({ type: 'task.updated', payload: { ...gateTask } });
          }

          this.triggerA2ADialogue(
            fixerId,
            step.ownerId,
            `Corregido y blindado sin fugas. ${this.getProfile(step.ownerId).displayName}, listo para nueva verificación.`,
            step.taskId,
          );
          this.completeAgentWork(
            fixerId,
            `Corrección aplicada para ${this.getProfile(step.ownerId).displayName}`,
          );
          this.assignAgentActivity(step.ownerId, 'desk', {
            taskId: step.taskId,
            statusMessage: `Re-auditando tras corrección: ${step.title}`,
            runnerStatus: 'working',
            forceRelease: true,
          });
          changed = true;
        }
        continue;
      }

      // 2. Working in_progress phase (2 ticks at desk -> evaluate SI/NO if review gate, or hand off)
      if (step.status === 'in_progress' && ticks >= 2) {
        // Quality Review Gate SI/NO check!
        if (step.stage === 'review_gate') {
          const reworkCount = step.reworkCount ?? 0;
          const shouldRejectFirstPass =
            reworkCount === 0 &&
            (step.ownerId === 'security_auditor' ||
              (step.ownerId === 'code_reviewer' && this.rng() < 0.35) ||
              (step.ownerId === 'qa_engineer' && this.rng() < 0.3));

          if (shouldRejectFirstPass) {
            const finding =
              step.ownerId === 'security_auditor'
                ? 'Posible fuga de secretos/validación de entrada pendiente'
                : step.ownerId === 'code_reviewer'
                  ? 'Manejo de errores incompleto y tipado estricto pendiente'
                  : 'Caso borde fallando en pruebas de integración';
            this.triggerStepRework(directive, step, finding);
            changed = true;
            continue;
          }

          // Gate APPROVED (SI)!
          step.reviewVerdict = 'approved';
          step.reviewNotes =
            step.ownerId === 'security_auditor'
              ? 'APROBADO: Sin fugas de datos ni vulnerabilidades.'
              : step.ownerId === 'qa_engineer'
                ? 'APROBADO: Suite de pruebas 100% en verde.'
                : 'APROBADO: Código limpio y estándar validado.';
          const gateTask = this.tasks.find((t) => t.id === step.taskId);
          if (gateTask) {
            if (step.ownerId === 'security_auditor') gateTask.securityApproved = true;
            if (step.ownerId === 'code_reviewer') gateTask.codeReviewed = true;
            if (step.ownerId === 'qa_engineer') gateTask.qaPassed = true;
          }
          this.appendLog(
            step.ownerId,
            'success',
            'simulation',
            `[REVISIÓN APROBADA] ${this.getProfile(step.ownerId).displayName}: ${step.reviewNotes}`,
          );
        }

        if (step.handoffToId) {
          step.status = 'handoff';
          this.stepTicks.set(step.order, 0);
          const nextName = this.getProfile(step.handoffToId).displayName;
          const handoffMsg =
            step.stage === 'review_gate'
              ? `APROBADO sin hallazgos. ${nextName}, te entrego "${step.title}" para continuar.`
              : step.stage === 'docs'
                ? `Documentación y release listos. ${nextName}, te entrego todo validado para tu aprobación final.`
                : `Paso ${step.order}/${directive.steps.length} listo. ${nextName}, te entrego "${step.title}" para continuar.`;
          this.triggerA2ADialogue(
            step.ownerId,
            step.handoffToId,
            handoffMsg,
            step.taskId,
          );
          changed = true;
        } else {
          this.completeSingleDirectiveStep(directive, step);
          changed = true;
        }
        continue;
      }

      // 3. Handoff phase (walk over & speak for 2 ticks, then complete step)
      if (step.status === 'handoff') {
        if ((!owner || !owner.isMoving) && ticks >= 2) {
          this.completeSingleDirectiveStep(directive, step);
          changed = true;
        }
      }
    }

    // If every step in the current phase finished, launch the next phase in parallel!
    const remainingActive = directive.steps.some(
      (s) =>
        s.status === 'in_progress' ||
        s.status === 'handoff' ||
        s.status === 'rework',
    );
    const hasPendingSteps = directive.steps.some((s) => s.status === 'pending');
    if (!remainingActive && hasPendingSteps) {
      this.activateNextDirectivePhase(directive);
      changed = true;
    }

    if (changed) {
      const firstActive = directive.steps.findIndex((s) => s.status !== 'completed');
      directive.currentStepIndex =
        firstActive >= 0 ? firstActive : directive.steps.length - 1;
      this.emit({
        type: 'directive.updated',
        payload: {
          ...directive,
          steps: directive.steps.map((s) => ({ ...s })),
        },
      });
    }
  }

  private completeSingleDirectiveStep(
    directive: CeoDirective,
    step: CeoDirectiveStep,
  ): void {
    step.status = 'completed';
    if (step.stage === 'ceo_approval') {
      step.reviewVerdict = 'approved';
      step.reviewNotes =
        'Aprobación ejecutiva final otorgada tras verificar Seguridad, QA y Docs.';
    }
    this.stepTicks.delete(step.order);

    const task = this.tasks.find((t) => t.id === step.taskId);
    if (task) {
      task.column = 'DONE';
      if (step.ownerId === 'security_auditor') task.securityApproved = true;
      if (step.ownerId === 'code_reviewer') task.codeReviewed = true;
      if (step.ownerId === 'qa_engineer') task.qaPassed = true;
      if (step.ownerId === 'doc_engineer') task.docsUpdated = true;
      if (step.stage === 'ceo_approval') task.approvedByCeo = true;
      task.updatedAt = this.getNow();
      this.emit({ type: 'task.updated', payload: { ...task } });
    }

    // Propagate passed review/docs/CEO gate stamps across sibling tasks of this directive
    if (
      step.ownerId === 'security_auditor' ||
      step.ownerId === 'code_reviewer' ||
      step.ownerId === 'qa_engineer' ||
      step.ownerId === 'doc_engineer' ||
      step.stage === 'ceo_approval'
    ) {
      const directiveTaskIds = new Set(directive.steps.map((s) => s.taskId));
      const now = this.getNow();
      for (const sibling of this.tasks) {
        if (!directiveTaskIds.has(sibling.id) || sibling.id === step.taskId) continue;
        if (step.ownerId === 'security_auditor') sibling.securityApproved = true;
        if (step.ownerId === 'code_reviewer') sibling.codeReviewed = true;
        if (step.ownerId === 'qa_engineer') sibling.qaPassed = true;
        if (step.ownerId === 'doc_engineer') sibling.docsUpdated = true;
        if (step.stage === 'ceo_approval') sibling.approvedByCeo = true;
        sibling.updatedAt = now;
        this.emit({ type: 'task.updated', payload: { ...sibling } });
      }
    }
    this.completeAgentWork(step.ownerId, `Completado: ${step.title}`);

    // If all steps are completed (closing at AI CEO final approval!), finalize the directive!
    const allDone = directive.steps.every((s) => s.status === 'completed');
    if (allDone) {
      directive.status = 'completed';
      this.appendLog(
        'ai_ceo',
        'success',
        'system',
        `[APROBACIÓN FINAL AI CEO] Directiva "${directive.idea}" revisada al 100% (Code Review ✓, Seguridad sin fugas ✓, QA ✓, Docs ✓) y cerrada oficialmente.`,
      );
      this.completeAgentWork(
        'ai_ceo',
        `Aprobación final completada: "${directive.idea}"`,
      );
      this.generateCeoReport();
    }
  }

  private activateNextDirectivePhase(directive: CeoDirective): void {
    const pendingSteps = directive.steps.filter((s) => s.status === 'pending');
    if (pendingSteps.length === 0) {
      if (directive.status !== 'completed') {
        directive.status = 'completed';
        this.generateCeoReport();
      }
      return;
    }

    // Activate ALL pending steps that share the next lowest phase simultaneously!
    const nextPhase = Math.min(...pendingSteps.map((s) => s.phase ?? s.order));
    directive.currentPhase = nextPhase;

    const batch = pendingSteps.filter((s) => (s.phase ?? s.order) === nextPhase);
    const now = this.getNow();
    for (const nextStep of batch) {
      nextStep.status = 'in_progress';
      this.stepTicks.set(nextStep.order, 0);
      const nextTask = this.tasks.find((t) => t.id === nextStep.taskId);
      if (nextTask) {
        nextTask.column =
          nextStep.stage === 'ceo_approval' ? 'DOCS' : nextStep.kanbanColumn;
        nextTask.updatedAt = now;
        this.emit({ type: 'task.updated', payload: { ...nextTask } });
      }
      const activityMode: AgentActivityState =
        nextStep.stage === 'review_gate' && nextStep.ownerId === 'qa_engineer'
          ? 'desk'
          : 'desk';
      this.assignAgentActivity(nextStep.ownerId, activityMode, {
        taskId: nextStep.taskId,
        statusMessage:
          nextStep.stage === 'ceo_approval'
            ? `Auditoría final del AI CEO: ${directive.idea}`
            : `Ejecutando Paso ${nextStep.order}/${directive.steps.length}: ${nextStep.title}`,
        runnerStatus: 'working',
        forceRelease: true,
      });
    }
  }

  private progressNextTaskDeterministically(): void {
    const openTasks = this.tasks.filter((t) => t.column !== 'DONE');
    if (openTasks.length === 0) {
      return;
    }

    // Progress up to 3 open tasks belonging to distinct assignees in parallel
    const seenAssignees = new Set<AgentRole>();
    for (const activeTask of openTasks) {
      if (seenAssignees.size >= 3) break;
      if (seenAssignees.has(activeTask.assigneeId)) continue;

      const assignee = this.getAgent(activeTask.assigneeId);
      if (!assignee || assignee.isPaused || assignee.activityState === 'meeting') {
        continue;
      }

      const roll = this.rng();
      if (roll < 0.05) {
        continue;
      }

      seenAssignees.add(activeTask.assigneeId);

      // Security Review SI/NO gate: bounce back to owner on first pass if leak/validation risk detected
      if (
        activeTask.column === 'SECURITY_REVIEW' &&
        !activeTask.securityApproved &&
        (activeTask.reworkCount ?? 0) === 0 &&
        roll > 0.45
      ) {
        activeTask.reworkCount = 1;
        activeTask.lastRejectionReason =
          'Validación de seguridad/fugas pendiente detectada por Security Auditor';
        activeTask.column = 'IN_PROGRESS';
        activeTask.updatedAt = this.getNow();
        this.emit({ type: 'task.updated', payload: { ...activeTask } });
        this.triggerA2ADialogue(
          'security_auditor',
          activeTask.assigneeId,
          `NO APROBADO en Seguridad: "${activeTask.title}" tiene un hallazgo pendiente. Corrígelo y reenvíalo.`,
          activeTask.id,
        );
        this.assignAgentActivity(activeTask.assigneeId, 'desk', {
          taskId: activeTask.id,
          statusMessage: `Corrigiendo hallazgo de Seguridad: ${activeTask.title}`,
          runnerStatus: 'working',
          forceRelease: true,
        });
        continue;
      }

      // After DOCS, deliver to AI CEO for final sign-off before closing DONE!
      if (activeTask.column === 'DOCS') {
        activeTask.docsUpdated = true;
        activeTask.approvedByCeo = true;
        this.triggerA2ADialogue(
          'doc_engineer',
          'ai_ceo',
          `Documentación lista y todas las revisiones aprobadas para "${activeTask.title}". Solicito aprobación final.`,
          activeTask.id,
        );
        this.moveTask(activeTask.id, 'DONE');
        this.completeAgentWork(
          'ai_ceo',
          `Aprobación final otorgada para "${activeTask.title}"`,
        );
        continue;
      }

      const nextColumn = this.getNextKanbanColumn(activeTask.column);
      if (!nextColumn) {
        continue;
      }

      this.moveTask(activeTask.id, nextColumn);
    }
  }

  private getNextKanbanColumn(current: KanbanColumnId): KanbanColumnId | null {
    const idx = KANBAN_FLOW.indexOf(current);
    if (idx === -1 || idx >= KANBAN_FLOW.length - 1) {
      return null;
    }
    return KANBAN_FLOW[idx + 1] ?? null;
  }

  private assignAgentActivity(
    agentId: AgentRole,
    nextState: AgentActivityState,
    opts: {
      taskId?: string | null;
      targetAgentId?: AgentRole | null;
      stayAtOwnDesk?: boolean;
      forceMeetingRoom?: 'meeting_room_a' | 'meeting_room_b';
      meetingId?: string | null;
      meetingRoomId?: 'meeting_room_a' | 'meeting_room_b';
      meetingSeatIndex?: number;
      statusMessage: string;
      runnerStatus: AgentRuntimeState['runnerStatus'];
      forceRelease?: boolean;
    },
  ): boolean {
    const agent = this.getAgent(agentId);
    if (!agent) return false;
    if (
      !canTransitionState(agent.activityState, nextState, {
        forceRelease: opts.forceRelease,
      })
    ) {
      return false;
    }

    // Spatial free-slot finder: pick the lowest unoccupied slot so 2 agents NEVER stack!
    let chosenQueueIndex = 0;
    let dest = resolveAgentDestination(agentId, nextState, {
      meetingRoomId: opts.meetingRoomId,
      meetingSeatIndex: opts.meetingSeatIndex,
      targetAgentId: opts.targetAgentId,
      stayAtOwnDesk: opts.stayAtOwnDesk,
      forceMeetingRoom: opts.forceMeetingRoom,
      queueIndex: 0,
      profiles: this.profiles,
    });

    const needsSpatialSlot =
      (nextState === 'a2a' || nextState === 'review') &&
      Boolean(opts.targetAgentId) &&
      !opts.stayAtOwnDesk;

    if (needsSpatialSlot) {
      const otherTargets = Object.values(this.agents)
        .filter((other) => other.agentId !== agentId)
        .map((other) => other.targetPosition);

      const maxSlots = 6;
      for (let slotIdx = 0; slotIdx < maxSlots; slotIdx += 1) {
        const candidate = resolveAgentDestination(agentId, nextState, {
          meetingRoomId: opts.meetingRoomId,
          meetingSeatIndex: opts.meetingSeatIndex,
          targetAgentId: opts.targetAgentId,
          stayAtOwnDesk: opts.stayAtOwnDesk,
          forceMeetingRoom: opts.forceMeetingRoom,
          queueIndex: slotIdx,
          profiles: this.profiles,
        });
        const collides = otherTargets.some(
          (pos) =>
            Math.hypot(
              candidate.position.x - pos.x,
              candidate.position.z - pos.z,
            ) < 1.15,
        );
        if (!collides) {
          chosenQueueIndex = slotIdx;
          dest = candidate;
          break;
        }
        if (slotIdx === maxSlots - 1) {
          chosenQueueIndex = slotIdx;
          dest = candidate;
        }
      }
    }
    void chosenQueueIndex;

    const needsToMove =
      Math.hypot(
        dest.position.x - agent.position.x,
        dest.position.y - agent.position.y,
        dest.position.z - agent.position.z,
      ) > 0.25;

    agent.activityState = nextState;
    agent.targetZoneId = dest.zoneId;
    agent.targetPosition = { ...dest.position };
    agent.isMoving = needsToMove;
    agent.isSeated = dest.isSeated;
    agent.facingYaw = dest.facingYaw;
    agent.monitorActive = dest.monitorActive;
    agent.consumesTokens = dest.consumesTokens;
    agent.runnerStatus = opts.runnerStatus;
    agent.statusMessage = opts.statusMessage;
    agent.currentTaskId =
      opts.taskId !== undefined ? opts.taskId : agent.currentTaskId;
    agent.talkingToAgentId =
      nextState === 'a2a' || nextState === 'review'
        ? (opts.targetAgentId ?? null)
        : null;
    agent.meetingId = nextState === 'meeting' ? (opts.meetingId ?? null) : null;
    agent.animation = deriveAgentAnimation({
      activityState: nextState,
      isMoving: needsToMove,
      runnerStatus: opts.runnerStatus,
      isSeated: dest.isSeated,
    });
    agent.updatedAt = this.getNow();

    this.emit({ type: 'agent.updated', payload: { ...agent } });
    return true;
  }

  private completeAgentWork(agentId: AgentRole, message: string): void {
    const agent = this.getAgent(agentId);
    if (!agent) return;
    const idleDest = resolveAgentDestination(agentId, 'idle', {
      profiles: this.profiles,
    });

    agent.activityState = 'idle';
    agent.runnerStatus = 'done';
    agent.targetZoneId = idleDest.zoneId;
    agent.targetPosition = { ...idleDest.position };
    agent.isMoving =
      Math.hypot(
        idleDest.position.x - agent.position.x,
        idleDest.position.y - agent.position.y,
        idleDest.position.z - agent.position.z,
      ) > 0.25;
    agent.isSeated = idleDest.isSeated;
    agent.facingYaw = idleDest.facingYaw;
    agent.monitorActive = false;
    agent.consumesTokens = false;
    agent.currentTaskId = null;
    agent.talkingToAgentId = null;
    agent.meetingId = null;
    agent.statusMessage = message;
    agent.animation = deriveAgentAnimation({
      activityState: 'idle',
      isMoving: false,
      runnerStatus: 'done',
      justCompleted: true,
    });
    agent.updatedAt = this.getNow();

    this.emit({ type: 'agent.updated', payload: { ...agent } });
    this.appendLog(agentId, 'success', 'simulation', message);
  }

  public markMeetingAiDriven(meetingId: string): void {
    this.aiDrivenMeetings.add(meetingId);
  }

  public appendMeetingTurn(
    meetingId: string,
    speakerId: AgentRole,
    text: string,
  ): void {
    const meeting = this.meetings.find((m) => m.id === meetingId);
    if (!meeting || meeting.status === 'completed') return;
    const now = this.getNow();
    if (meeting.status === 'gathering') {
      meeting.status = 'in_progress';
    }
    meeting.turns.push({
      speakerId,
      text,
      timestamp: now,
    });
    meeting.currentTurnIndex += 1;
    this.appendLog(
      speakerId,
      'info',
      'ollama',
      `[Sala ${meeting.roomId}] ${text}`,
    );
    this.emit({ type: 'meeting.updated', payload: { ...meeting } });
  }

  public completeMeetingWithMinutes(
    meetingId: string,
    minutes: MeetingMinutes,
  ): void {
    const meeting = this.meetings.find((m) => m.id === meetingId);
    if (!meeting || meeting.status === 'completed') return;
    const now = this.getNow();
    meeting.status = 'completed';
    meeting.endedAt = now;
    meeting.minutes = minutes;
    this.aiDrivenMeetings.delete(meetingId);
    for (const participantId of meeting.participantIds) {
      this.completeAgentWork(
        participantId,
        `Minuta generada para "${meeting.topic}"`,
      );
    }
    this.emit({ type: 'meeting.updated', payload: { ...meeting } });
  }

  public completeMeetingWithFallback(meetingId: string): void {
    const meeting = this.meetings.find((m) => m.id === meetingId);
    if (!meeting || meeting.status === 'completed') return;
    const now = this.getNow();
    if (meeting.turns.length === 0) {
      for (const speakerId of meeting.participantIds) {
        const turnText = this.buildMeetingTurnText(speakerId, meeting.topic);
        meeting.turns.push({ speakerId, text: turnText, timestamp: now });
      }
    }
    this.completeMeetingWithMinutes(
      meetingId,
      this.generateMeetingMinutes(meeting, now),
    );
  }

  private buildMeetingTurnText(speakerId: AgentRole, topic: string): string {
    switch (speakerId) {
      case 'ai_ceo':
        return `Para "${topic}", quiero objetivos medibles, retorno claro y un responsable por cada entregable.`;
      case 'pm':
        return `Divido "${topic}" en hitos cortos con criterios de aceptación, prioridad y métricas de éxito.`;
      case 'content_strategist':
        return `Para "${topic}", defino el público objetivo, los canales de distribución y los ángulos de mayor impacto.`;
      case 'copywriter':
        return `Preparo la propuesta de valor, ganchos y mensajes clave para comunicar "${topic}" con claridad.`;
      case 'designer':
        return `Diseño la experiencia visual y los flujos necesarios para que "${topic}" sea intuitivo desde el primer uso.`;
      case 'tech_lead':
        return `Estructuro la arquitectura técnica de "${topic}" evitando deuda técnica y cuellos de botella.`;
      case 'developer':
        return `Implemento la solución de "${topic}" con código limpio, pruebas unitarias y entrega incremental.`;
      case 'qa_engineer':
        return `Valido los casos límite y criterios de calidad de "${topic}" antes de darlo por terminado.`;
      case 'security_auditor':
        return `Reviso riesgos de seguridad, permisos y manejo de datos asociados a "${topic}".`;
      case 'release_manager':
        return `Coordino el despliegue, checklist de salida y monitoreo post-lanzamiento para "${topic}".`;
      case 'doc_engineer':
        return `Documento las decisiones, guías de uso y pasos operativos clave de "${topic}".`;
      default:
        return `Aporto seguimiento operativo y entregables concretos desde mi rol para "${topic}".`;
    }
  }

  private generateMeetingMinutes(
    meeting: MeetingSession,
    timestamp: number,
  ): MeetingMinutes {
    const participantNames = meeting.participantIds
      .map((id) => this.getProfile(id).displayName)
      .join(', ');

    const actionByRole: Partial<Record<AgentRole, string>> = {
      ai_ceo: `Definir metas, presupuesto y criterio de aprobación final para "${meeting.topic}".`,
      pm: `Crear backlog priorizado, cronograma y KPIs de "${meeting.topic}".`,
      content_strategist: `Mapear audiencia, canales y plan de contenidos para "${meeting.topic}".`,
      copywriter: `Redactar mensajes clave, propuesta de valor y copy de "${meeting.topic}".`,
      designer: `Diseñar prototipos y piezas visuales de "${meeting.topic}".`,
      tech_lead: `Definir arquitectura y estándares técnicos para "${meeting.topic}".`,
      developer: `Construir e integrar los entregables técnicos de "${meeting.topic}".`,
      qa_engineer: `Ejecutar pruebas funcionales y validar calidad de "${meeting.topic}".`,
      security_auditor: `Auditar riesgos de seguridad y cumplimiento en "${meeting.topic}".`,
      release_manager: `Preparar plan de lanzamiento y rollback para "${meeting.topic}".`,
      doc_engineer: `Documentar acuerdos, guías y operación de "${meeting.topic}".`,
    };

    const hasTech = meeting.participantIds.some((id) =>
      ['tech_lead', 'developer', 'qa_engineer', 'security_auditor'].includes(id),
    );
    const hasGrowth = meeting.participantIds.some((id) =>
      ['content_strategist', 'copywriter', 'designer'].includes(id),
    );

    const decisions = [
      `Alineado el plan de acción para "${meeting.topic}" con participación de: ${participantNames}.`,
      hasGrowth && !hasTech
        ? `Priorizar validación de mercado, mensaje y propuesta de valor antes de escalar "${meeting.topic}".`
        : `Ejecutar "${meeting.topic}" por fases verificables con responsables claros por área.`,
    ];

    const risks = [
      `Falta de foco o dispersión de prioridades si no se miden avances de "${meeting.topic}" por hito.`,
      hasTech
        ? `Posibles bloqueos técnicos o regresiones en "${meeting.topic}" (mitigado con revisión y pruebas previas).`
        : `Supuestos sin validar con usuarios reales en "${meeting.topic}" (mitigado con pruebas rápidas de mensaje/oferta).`,
    ];

    return {
      decisions,
      actionItems: meeting.participantIds.map((ownerId) => ({
        ownerId,
        description:
          actionByRole[ownerId] ??
          `Ejecutar entregable asignado de "${meeting.topic}" según rol ${this.getProfile(ownerId).displayName}.`,
      })),
      risks,
      generatedAt: timestamp,
    };
  }

  private createInitialProfiles(): Record<string, AgentProfile> {
    const map: Record<string, AgentProfile> = {};
    for (const profile of AGENT_PROFILE_LIST) {
      map[profile.id] = {
        ...profile,
        deskPosition: { ...profile.deskPosition },
        supportedProviders: [...profile.supportedProviders],
        legoColors: { ...profile.legoColors },
      };
    }
    return map;
  }

  private createInitialAgents(): Record<string, AgentRuntimeState> {
    const now = this.getNow();
    const record: Record<string, AgentRuntimeState> = {};

    for (const profile of Object.values(this.profiles)) {
      const chairPos = getAgentChairPosition(profile.id, this.profiles);
      record[profile.id] = {
        agentId: profile.id,
        activityState: 'idle',
        animation: 'idle',
        runnerStatus: 'idle',
        provider: 'simulation',
        currentZoneId: profile.homeZoneId,
        targetZoneId: profile.homeZoneId,
        position: { ...chairPos },
        targetPosition: { ...chairPos },
        isMoving: false,
        isSeated: true,
        facingYaw: Math.PI,
        monitorActive: false,
        consumesTokens: false,
        currentTaskId: null,
        talkingToAgentId: null,
        meetingId: null,
        statusMessage: 'Sentado en su escritorio (0 tokens)',
        isPaused: false,
        updatedAt: now,
      };
    }

    return record;
  }

  private createInitialTasks(): KanbanTask[] {
    return [];
  }

  private appendLog(
    agentId: AgentRole,
    level: AgentLogEntry['level'],
    source: AgentLogEntry['source'],
    message: string,
  ): void {
    const entry: AgentLogEntry = {
      id: this.nextId('log'),
      agentId,
      level,
      source,
      message,
      timestamp: this.getNow(),
    };
    this.recentLogs.push(entry);
    if (this.recentLogs.length > 100) {
      this.recentLogs.shift();
    }
    this.emit({ type: 'agent.log', payload: entry });
  }

  private nextId(prefix: string): string {
    this.idCounter += 1;
    return `${prefix}_${this.idCounter}`;
  }

  private raiseIdCounterFromSnapshot(): void {
    const ids = [
      ...Object.keys(this.profiles),
      ...Object.keys(this.agents),
      ...this.tasks.map((task) => task.id),
      ...this.meetings.map((meeting) => meeting.id),
      ...this.escalations.map((escalation) => escalation.id),
      ...this.recentLogs.map((entry) => entry.id),
      this.latestReport?.id,
      this.activeDirective?.id,
    ];
    for (const id of ids) {
      if (!id) continue;
      const match = /_(\d+)$/.exec(id);
      if (!match) continue;
      const value = Number(match[1]);
      if (Number.isFinite(value) && value > this.idCounter) {
        this.idCounter = value;
      }
    }
  }

  private emit(event: ServerToClientMessage): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
