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
   * and decomposes approved ideas into an ordered multi-department pipeline.
   */
  public submitCeoIdea(idea: string, projectPath?: string): CeoDirective {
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
      /contenido|marketing|venta|diseñ|disen|copy|redes|publici|monetiz|cuaderno|lanzamiento|marca/.test(
        lower,
      );

    const rawBlueprint: Array<{
      title: string;
      description: string;
      ownerId: AgentRole;
      kanbanColumn: KanbanColumnId;
    }> =
      evaluation.verdict === 'NO-GO'
        ? [
            {
              title: `Evaluación NO-GO (Score ${evaluation.score})`,
              description: `Descartada por bajo impacto/alto riesgo en ${projectLabel}. Proteger foco del equipo (${deadlineBlock}).`,
              ownerId: 'ai_ceo',
              kanbanColumn: 'DONE',
            },
          ]
        : evaluation.verdict === 'LATER'
          ? [
              {
                title: `Evaluación LATER — Definir alcance MVP 2h (Score ${evaluation.score})`,
                description: `Acotar experimento mínimo viable en ${projectLabel} con métricas claras antes de invertir ingeniería.`,
                ownerId: 'ai_ceo',
                kanbanColumn: 'IN_PROGRESS',
              },
              {
                title: `Priorizar backlog de MVP mínimo`,
                description: `Definir criterios de aceptación y entregables acotados para validar hipótesis en ${projectLabel}.`,
                ownerId: 'product_manager',
                kanbanColumn: 'TODO',
              },
              {
                title: `Prototipo rápido de validación UI/UX`,
                description: `Diseñar flujo interactivo mínimo para probar con usuarios sin sobrecarga técnica.`,
                ownerId: 'designer',
                kanbanColumn: 'IN_PROGRESS',
              },
            ]
          : [
              {
                title: `Auditoría ejecutiva y hoja de ruta (${projectLabel})`,
                description: `Analizar estado actual de ${projectLabel}, definir KPIs de impacto y priorizar fases de ejecución (${deadlineBlock}).`,
                ownerId: 'ai_ceo',
                kanbanColumn: 'IN_PROGRESS',
              },
              {
                title: `Desglose de backlog y criterios de aceptación`,
                description: `Convertir la hoja de ruta en historias accionables con alcance, dependencias y orden de entrega.`,
                ownerId: 'product_manager',
                kanbanColumn: 'TODO',
              },
              ...(includesContentOrSales
                ? [
                    {
                      title: `Estrategia de crecimiento y conversión`,
                      description: `Definir palancas de adquisición, retención y embudo comercial para ${projectLabel}.`,
                      ownerId: 'content_strategist' as AgentRole,
                      kanbanColumn: 'IN_PROGRESS' as KanbanColumnId,
                    },
                    {
                      title: `Mejora de experiencia UI/UX`,
                      description: `Auditar flujos clave, jerarquía visual y usabilidad en pantallas críticas.`,
                      ownerId: 'designer' as AgentRole,
                      kanbanColumn: 'IN_PROGRESS' as KanbanColumnId,
                    },
                    {
                      title: `Mensajes comerciales y propuesta de valor`,
                      description: `Redactar copy claro orientado a conversión y retención de clientes.`,
                      ownerId: 'copywriter' as AgentRole,
                      kanbanColumn: 'IN_PROGRESS' as KanbanColumnId,
                    },
                  ]
                : []),
              {
                title: `Diseño de arquitectura y deuda técnica`,
                description: `Revisar módulos críticos, cuellos de botella y definir refactorizaciones seguras en ${projectLabel}.`,
                ownerId: 'tech_lead',
                kanbanColumn: 'IN_PROGRESS',
              },
              {
                title: `Implementación de mejoras prioritarias`,
                description: `Ejecutar los cambios de código priorizados manteniendo compatibilidad y typecheck limpio.`,
                ownerId: 'developer',
                kanbanColumn: 'IN_PROGRESS',
              },
              {
                title: `Auditoría de seguridad, permisos y datos`,
                description: `Validar autenticación, aislamiento multi-tenant, secretos y respaldos críticos.`,
                ownerId: 'security_auditor',
                kanbanColumn: 'SECURITY_REVIEW',
              },
              {
                title: `Validación QA y suite de pruebas`,
                description: `Ejecutar pruebas automatizadas, casos borde y verificar cero regresiones.`,
                ownerId: 'qa_engineer',
                kanbanColumn: 'QA',
              },
              {
                title: `Documentación técnica y plan de release`,
                description: `Actualizar documentación operativa, changelog y pasos de despliegue.`,
                ownerId: 'doc_engineer',
                kanbanColumn: 'DOCS',
              },
            ];

    // Filter out any fired agents and automatically wire sequential handoffs
    const activeBlueprint = rawBlueprint.filter((item) =>
      Boolean(this.profiles[item.ownerId]),
    );
    const blueprint = activeBlueprint.map((item, idx) => ({
      title: `${idx + 1}. ${item.title}`,
      description: item.description,
      ownerId: item.ownerId,
      handoffToId: activeBlueprint[idx + 1]?.ownerId ?? null,
      kanbanColumn: item.kanbanColumn,
    }));

    const steps: CeoDirectiveStep[] = blueprint.map((item, idx) => {
      const task = this.createTask({
        title: item.title,
        description: item.description,
        assigneeId: item.ownerId,
        priority: idx === 0 ? 'critical' : 'high',
      });
      if (idx === 0 && evaluation.verdict !== 'NO-GO') {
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
            : idx === 0
              ? 'in_progress'
              : 'pending',
        taskId: task.id,
      };
    });

    const executiveAction: CeoActionPayload = {
      ceo_action: evaluation.verdict === 'GO' ? 'DELEGATE' : 'EVALUATE_IDEA',
      priority: evaluation.score >= 16 ? 'P0_CRITICAL' : 'P1_HIGH',
      decision_summary:
        evaluation.verdict === 'GO'
          ? `APROBADO (GO · Score ${evaluation.score}): delegando ${steps.length} entregables ordenados sin micromanagement.`
          : evaluation.verdict === 'LATER'
            ? `APLAZAR / PROTOTIPAR (LATER · Score ${evaluation.score}): asignado MVP mínimo de 2h a Product Manager + Designer.`
            : `RECHAZADO (NO-GO · Score ${evaluation.score}): protegido el foco del equipo para no consumir tokens en bajo impacto.`,
      assignments: steps.map((s) => {
        const prof = this.getProfile(s.ownerId);
        return {
          department: DEPARTMENTS[prof.departmentId].name,
          agent_role: prof.displayName,
          task_title: s.title,
          deadline_block: deadlineBlock,
          success_criteria:
            'Validado por Security Auditor, QA Engineer y Doc Engineer antes de DONE.',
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
      currentStepIndex: 0,
      steps,
    };

    this.activeDirective = directive;
    this.directiveStepTick = 0;

    if (evaluation.verdict !== 'NO-GO') {
      this.assignAgentActivity('ai_ceo', 'desk', {
        taskId: steps[0]?.taskId ?? null,
        statusMessage: `${evaluation.verdict} (Score ${evaluation.score}) · ${projectLabel}`,
        runnerStatus: 'working',
        forceRelease: true,
      });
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
    this.activeA2AMessages.push(msg);

    this.assignAgentActivity(fromAgentId, 'a2a', {
      targetAgentId: toAgentId,
      taskId,
      statusMessage: `Entregando a ${this.getProfile(toAgentId).displayName}`,
      runnerStatus: 'working',
      forceRelease: true,
    });

    this.assignAgentActivity(toAgentId, 'a2a', {
      targetAgentId: fromAgentId,
      stayAtOwnDesk: true,
      taskId,
      statusMessage: `Recibiendo de ${this.getProfile(fromAgentId).displayName}`,
      runnerStatus: 'working',
      forceRelease: true,
    });

    this.emit({ type: 'a2a.message', payload: { ...msg } });
    this.appendLog(
      fromAgentId,
      'info',
      'simulation',
      `[A2A -> ${this.getProfile(toAgentId).displayName}] ${text}`,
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
          ? 'Descansando en cafetería (0 tokens)'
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
      const targetTask =
        this.tasks.find((t) => t.id === (payload.taskId ?? agent.currentTaskId)) ?? null;
      if (targetTask) {
        targetTask.approvedByCeo = true;
        const nextCol = this.getNextKanbanColumn(targetTask.column);
        if (nextCol) {
          this.moveTask(targetTask.id, nextCol);
        }
      }
      this.appendLog(
        payload.agentId,
        'success',
        'system',
        'Aprobación otorgada desde Live Screen-Peeking.',
      );
      return;
    }

    if (payload.command === 'reject') {
      agent.runnerStatus = 'error';
      agent.animation = 'error';
      agent.statusMessage = payload.prompt
        ? `Corrección solicitada: ${payload.prompt}`
        : 'Corrección solicitada por el operador';
      agent.updatedAt = now;
      this.emit({ type: 'agent.updated', payload: { ...agent } });
      this.appendLog(
        payload.agentId,
        'error',
        'system',
        `Tarea rechazada / requiere ajustes: ${payload.prompt ?? 'sin detalle'}`,
      );
      return;
    }

    if (payload.command === 'send_prompt') {
      const provider = payload.provider ?? agent.provider;
      const profile = this.getProfile(payload.agentId);
      const userText = payload.prompt?.trim() ?? '';
      agent.provider = provider;
      this.assignAgentActivity(payload.agentId, 'desk', {
        statusMessage: userText
          ? `Atendiendo orden directa (${provider}): ${userText}`
          : `Ejecutando tarea en ${provider}`,
        runnerStatus: 'working',
        forceRelease: true,
      });
      this.appendLog(
        payload.agentId,
        'info',
        'system',
        `Fundador -> ${profile.displayName}: ${userText || '(vacío)'}`,
      );

      if (!this.realOrchestrationMode) {
        let reply = `${profile.displayName} (${profile.title}): Recibido. Me encargo autónomamente y solo te escalaré si se requiere autorización crítica.`;
        if (payload.agentId === 'ai_ceo' && userText) {
          const evalRes = this.evaluateIdeaWithMatrix(userText);
          const doneCount = this.tasks.filter((t) => t.column === 'DONE').length;
          const activeCount = Object.values(this.agents).filter(
            (a) => a.consumesTokens,
          ).length;
          reply = `AI CEO [${this.getCurrentTimeboxBlock()}]: Recibido, Fundador. Evalué tu mensaje -> ${evalRes.verdict} (Score ${evalRes.score}). Hoy tenemos ${doneCount} tareas DONE y ${activeCount} agentes activos.`;
        }
        this.appendLog(payload.agentId, 'success', provider, reply);
      }
    }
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
      });
      agent.updatedAt = now;
      this.emit({ type: 'agent.updated', payload: { ...agent } });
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

  private advanceDirectivePipeline(): void {
    const directive = this.activeDirective;
    if (!directive || directive.status === 'completed') return;

    const step = directive.steps[directive.currentStepIndex];
    if (!step) return;

    this.directiveStepTick += 1;

    // Phase A (ticks 1-2): owner works seated at their desk
    if (step.status === 'in_progress' && this.directiveStepTick >= 2) {
      if (step.handoffToId) {
        step.status = 'handoff';
        this.directiveStepTick = 0;
        const nextName = this.getProfile(step.handoffToId).displayName;
        this.triggerA2ADialogue(
          step.ownerId,
          step.handoffToId,
          `Paso ${step.order}/${directive.steps.length} listo. ${nextName}, te entrego "${step.title}" para continuar.`,
          step.taskId,
        );
        this.emit({
          type: 'directive.updated',
          payload: {
            ...directive,
            steps: directive.steps.map((s) => ({ ...s })),
          },
        });
      } else {
        this.finishDirectiveStep(directive, step);
      }
      return;
    }

    // Phase B (handoff): once sender arrives at colleague's desk and speaks (2 ticks), return to chair & start next step
    if (step.status === 'handoff') {
      const sender = this.getAgent(step.ownerId);
      if ((!sender || !sender.isMoving) && this.directiveStepTick >= 2) {
        this.finishDirectiveStep(directive, step);
      }
    }
  }

  private finishDirectiveStep(
    directive: CeoDirective,
    step: CeoDirectiveStep,
  ): void {
    step.status = 'completed';
    this.directiveStepTick = 0;

    // Mark this step's task DONE and send the owner back to sit at their own chair
    const task = this.tasks.find((t) => t.id === step.taskId);
    if (task) {
      task.column = 'DONE';
      task.updatedAt = this.getNow();
      this.emit({ type: 'task.updated', payload: { ...task } });
    }
    this.completeAgentWork(step.ownerId, `Completado: ${step.title}`);

    const nextIndex = directive.currentStepIndex + 1;
    if (nextIndex < directive.steps.length) {
      directive.currentStepIndex = nextIndex;
      const nextStep = directive.steps[nextIndex]!;
      nextStep.status = 'in_progress';
      const nextTask = this.tasks.find((t) => t.id === nextStep.taskId);
      if (nextTask) {
        nextTask.column = nextStep.kanbanColumn;
        nextTask.updatedAt = this.getNow();
        this.emit({ type: 'task.updated', payload: { ...nextTask } });
      }
      this.assignAgentActivity(nextStep.ownerId, 'desk', {
        taskId: nextStep.taskId,
        statusMessage: `Ejecutando Paso ${nextStep.order}/${directive.steps.length}: ${nextStep.title}`,
        runnerStatus: 'working',
        forceRelease: true,
      });
    } else {
      directive.status = 'completed';
      // AI CEO autonomously reviews & approves internal deliverables so the Founder isn't interrupted
      this.appendLog(
        'ai_ceo',
        'success',
        'system',
        `[AUTO-APROBADO POR AI CEO] Directiva completada y validada por todos los departamentos: "${directive.idea}". Sin bloqueos críticos para el Fundador.`,
      );
      this.completeAgentWork(
        'doc_engineer',
        `Documentación y release listos para: "${directive.idea}"`,
      );
      this.completeAgentWork(
        'ai_ceo',
        `Directiva aprobada autónomamente: "${directive.idea}"`,
      );
    }

    this.emit({
      type: 'directive.updated',
      payload: {
        ...directive,
        steps: directive.steps.map((s) => ({ ...s })),
      },
    });
  }

  private progressNextTaskDeterministically(): void {
    const activeTask = this.tasks.find((t) => t.column !== 'DONE');
    if (!activeTask) {
      return;
    }

    const assignee = this.getAgent(activeTask.assigneeId);
    if (!assignee || assignee.isPaused || assignee.activityState === 'meeting') {
      return;
    }

    // Consume a deterministic random sample to keep future branch variations seeded
    const roll = this.rng();
    if (roll < 0.05) {
      return;
    }

    const nextColumn = this.getNextKanbanColumn(activeTask.column);
    if (!nextColumn) {
      return;
    }

    this.moveTask(activeTask.id, nextColumn);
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

    const queueIndex =
      (nextState === 'a2a' || nextState === 'review') &&
      opts.targetAgentId &&
      !opts.stayAtOwnDesk
        ? Object.values(this.agents).filter(
            (other) =>
              other.agentId !== agentId &&
              other.talkingToAgentId === opts.targetAgentId,
          ).length
        : 0;

    const dest = resolveAgentDestination(agentId, nextState, {
      meetingRoomId: opts.meetingRoomId,
      meetingSeatIndex: opts.meetingSeatIndex,
      targetAgentId: opts.targetAgentId,
      stayAtOwnDesk: opts.stayAtOwnDesk,
      queueIndex,
      profiles: this.profiles,
    });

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
      nextState === 'a2a' ? (opts.targetAgentId ?? null) : null;
    agent.meetingId = nextState === 'meeting' ? (opts.meetingId ?? null) : null;
    agent.animation = deriveAgentAnimation({
      activityState: nextState,
      isMoving: needsToMove,
      runnerStatus: opts.runnerStatus,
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

  private emit(event: ServerToClientMessage): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
