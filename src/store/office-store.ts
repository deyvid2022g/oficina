'use client';

import { create } from 'zustand';
import {
  DEFAULT_BRIDGE_WS_URL,
  DEPARTMENTS,
  SimulationEngine,
  parseServerMessage,
  serializeWsMessage,
  type A2AMessage,
  type AgentLogEntry,
  type AgentProfile,
  type AgentRole,
  type AgentRuntimeState,
  type BridgeMode,
  type BridgeStatus,
  type CeoDirective,
  type CeoReport,
  type ClientToServerMessage,
  type DepartmentId,
  type KanbanColumnId,
  type KanbanTask,
  type MeetingSession,
  type OfficeSnapshot,
  type OwnerEscalation,
  type RunnerProvider,
  type ServerToClientMessage,
  type SimulationScenarioId,
} from '@shared/index';
import {
  formatDriveProjectPath,
  type DriveProjectFolder,
} from '@/lib/drive-helpers';
import { formatFreeLlmReplyWithRoute } from '@/lib/freellmapi';

export type ActivePanel = 'office' | 'kanban' | 'meetings' | 'org' | 'workspace';
export type FloorFilter = 'all' | 0 | 1;
export type CameraMode = 'orbit' | 'first_person' | 'second_person' | 'third_person';

export interface OfficeStoreState {
  tick: number;
  seed: number;
  bridgeStatus: BridgeStatus;
  profiles: Record<string, AgentProfile>;
  agents: Record<string, AgentRuntimeState>;
  tasks: KanbanTask[];
  activeA2AMessages: A2AMessage[];
  meetings: MeetingSession[];
  activeDirective: CeoDirective | null;
  escalations: OwnerEscalation[];
  latestReport: CeoReport | null;
  recentLogs: AgentLogEntry[];

  // UI state
  activePanel: ActivePanel;
  floorFilter: FloorFilter;
  cameraMode: CameraMode;
  nearbyAgentId: AgentRole | null;
  selectedAgentId: AgentRole | null;
  driveProjectFolder: DriveProjectFolder | null;
  wsConnectionState: 'disconnected' | 'connecting' | 'connected' | 'error';
  wsError: string | null;
  freeLlmStatus: {
    checked: boolean;
    configured: boolean;
    reachable: boolean;
    model: string;
  } | null;
  freeLlmLoadingAgents: Record<string, boolean>;

  // Actions
  setActivePanel: (panel: ActivePanel) => void;
  setFloorFilter: (filter: FloorFilter) => void;
  setCameraMode: (mode: CameraMode) => void;
  setNearbyAgentId: (agentId: AgentRole | null) => void;
  selectAgent: (agentId: AgentRole | null) => void;
  setDriveProjectFolder: (folder: DriveProjectFolder | null) => void;
  stepSimulation: (steps?: number) => void;
  togglePlay: () => void;
  toggleAutoSprint: () => void;
  setSpeed: (speed: number) => void;
  resetSimulation: (seed?: number) => void;
  triggerScenario: (scenario: SimulationScenarioId) => void;
  createTask: (input: {
    title: string;
    description: string;
    assigneeId: AgentRole;
    priority: KanbanTask['priority'];
  }) => void;
  moveTask: (taskId: string, targetColumn: KanbanColumnId) => void;
  deleteTask: (taskId: string) => void;
  sendAgentCommand: (payload: {
    agentId: AgentRole;
    command: 'approve' | 'reject' | 'pause' | 'resume' | 'send_prompt';
    prompt?: string;
    provider?: RunnerProvider;
    taskId?: string;
  }) => void;
  checkFreeLlmStatus: () => Promise<void>;
  sendFreeLlmPrompt: (payload: {
    agentId: AgentRole;
    prompt: string;
    taskId?: string;
  }) => Promise<void>;
  startMeeting: (
    topic: string,
    participantIds: AgentRole[],
    roomId: 'meeting_room_a' | 'meeting_room_b',
  ) => void;
  submitCeoIdea: (
    idea: string,
    projectPath?: string,
    provider?: RunnerProvider,
  ) => void;
  requestCeoReport: () => void;
  hireAgent: (input: {
    displayName: string;
    title: string;
    departmentId: DepartmentId;
    torsoColor?: string;
    soulMarkdown?: string;
  }) => void;
  fireAgent: (agentId: AgentRole) => void;
  resolveEscalation: (
    escalationId: string,
    decision: 'approved' | 'rejected',
  ) => void;
  setMode: (mode: BridgeMode, wsUrl?: string) => void;
  hydrateFromBrowserStorage: () => void;
  disconnectBridge: () => void;
  applyServerMessage: (message: ServerToClientMessage) => void;
}

const PREFS_STORAGE_KEY = 'legoagent.prefs.v1';
const SIM_STORAGE_KEY = 'legoagent.sim.v1';

const localEngine = new SimulationEngine({ seed: 42 });
let activeSocket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let desiredMode: BridgeMode = 'simulation';

function persistPreferredMode(mode: BridgeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ mode }));
  } catch {
    // Ignore storage quota errors
  }
}

function persistLocalSnapshot(snapshot: OfficeSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIM_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

function applySnapshotToState(snapshot: OfficeSnapshot) {
  return {
    tick: snapshot.tick,
    seed: snapshot.seed,
    bridgeStatus: snapshot.bridgeStatus,
    profiles: snapshot.profiles,
    agents: snapshot.agents,
    tasks: snapshot.tasks,
    activeA2AMessages: snapshot.activeA2AMessages,
    meetings: snapshot.meetings,
    activeDirective: snapshot.activeDirective,
    escalations: snapshot.escalations,
    latestReport: snapshot.latestReport,
    recentLogs: snapshot.recentLogs,
  };
}

function dispatchToActiveTransport(
  get: () => OfficeStoreState,
  message: ClientToServerMessage,
): void {
  const state = get();
  if (
    state.bridgeStatus.mode === 'real' &&
    activeSocket &&
    activeSocket.readyState === WebSocket.OPEN
  ) {
    activeSocket.send(serializeWsMessage(message));
    return;
  }
  localEngine.handleClientMessage(message);
  // Sync local snapshot cleanly after deterministic local command
  const snap = localEngine.getSnapshot();
  persistLocalSnapshot(snap);
  useOfficeStore.setState(applySnapshotToState(snap));
}

const initialSnapshot = localEngine.getSnapshot();

export const useOfficeStore = create<OfficeStoreState>((set, get) => ({
  ...applySnapshotToState(initialSnapshot),
  activePanel: 'office',
  floorFilter: 'all',
  cameraMode: 'orbit',
  nearbyAgentId: null,
  selectedAgentId: null,
  driveProjectFolder: null,
  wsConnectionState: 'disconnected',
  wsError: null,
  freeLlmStatus: null,
  freeLlmLoadingAgents: {},

  setActivePanel: (activePanel) => set({ activePanel }),
  setFloorFilter: (floorFilter) => set({ floorFilter }),
  setCameraMode: (cameraMode) => set({ cameraMode }),
  setNearbyAgentId: (nearbyAgentId) => set({ nearbyAgentId }),
  selectAgent: (selectedAgentId) => set({ selectedAgentId }),
  setDriveProjectFolder: (driveProjectFolder) => {
    set({ driveProjectFolder });
    if (typeof window !== 'undefined') {
      try {
        if (driveProjectFolder) {
          window.localStorage.setItem(
            'legoagent.driveFolder',
            JSON.stringify(driveProjectFolder),
          );
        } else {
          window.localStorage.removeItem('legoagent.driveFolder');
        }
      } catch {
        // Ignore storage issues
      }
    }
  },

  stepSimulation: (steps = 1) => {
    dispatchToActiveTransport(get, {
      type: 'simulation.control',
      payload: { action: 'step', steps },
    });
  },

  togglePlay: () => {
    const running = get().bridgeStatus.running;
    dispatchToActiveTransport(get, {
      type: 'simulation.control',
      payload: { action: running ? 'pause' : 'play' },
    });
  },

  toggleAutoSprint: () => {
    const currentlyAuto = get().bridgeStatus.autoSprintEnabled !== false;
    dispatchToActiveTransport(get, {
      type: 'simulation.control',
      payload: { action: 'set_auto_sprint', enabled: !currentlyAuto },
    });
  },

  setSpeed: (speed) => {
    dispatchToActiveTransport(get, {
      type: 'simulation.control',
      payload: { action: 'set_speed', speed },
    });
  },

  resetSimulation: (seed = 42) => {
    dispatchToActiveTransport(get, {
      type: 'simulation.control',
      payload: { action: 'reset', seed },
    });
  },

  triggerScenario: (scenario) => {
    dispatchToActiveTransport(get, {
      type: 'simulation.control',
      payload: { action: 'trigger_scenario', scenario },
    });
  },

  createTask: (input) => {
    dispatchToActiveTransport(get, {
      type: 'task.create',
      payload: input,
    });
  },

  moveTask: (taskId, targetColumn) => {
    dispatchToActiveTransport(get, {
      type: 'task.move',
      payload: { taskId, targetColumn },
    });
  },

  deleteTask: (taskId) => {
    dispatchToActiveTransport(get, {
      type: 'task.delete',
      payload: { taskId },
    });
  },

  sendAgentCommand: (payload) => {
    dispatchToActiveTransport(get, {
      type: 'agent.command',
      payload,
    });
  },

  checkFreeLlmStatus: async () => {
    try {
      const res = await fetch('/api/llm/freellmapi', {
        method: 'GET',
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        configured?: boolean;
        reachable?: boolean;
        model?: string;
      };
      set({
        freeLlmStatus: {
          checked: true,
          configured: Boolean(data.configured),
          reachable: Boolean(data.reachable),
          model: typeof data.model === 'string' && data.model ? data.model : 'auto',
        },
      });
    } catch {
      set({
        freeLlmStatus: {
          checked: true,
          configured: false,
          reachable: false,
          model: 'auto',
        },
      });
    }
  },

  sendFreeLlmPrompt: async ({ agentId, prompt, taskId }) => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) return;

    const preState = get();
    const profile = preState.profiles[agentId];
    const deptName = profile ? DEPARTMENTS[profile.departmentId]?.name : undefined;

    // Collect recent conversation turns BEFORE appending the new prompt
    const priorHistory = preState.recentLogs
      .filter((log) => log.agentId === agentId)
      .slice(-10)
      .map((log) => {
        const isFounder =
          log.message.startsWith('Fundador ->') ||
          log.message.startsWith('Dueño ->');
        const cleaned = log.message
          .replace(/^(Fundador|Dueño) -> [^:]+:\s*/, '')
          .trim();
        return {
          role: isFounder ? ('user' as const) : ('assistant' as const),
          content: cleaned,
        };
      })
      .filter((m) => m.content.length > 0);

    // Log founder message and move the 3D agent to their desk immediately
    get().sendAgentCommand({
      agentId,
      command: 'send_prompt',
      provider: 'freellmapi',
      prompt: cleanPrompt,
      taskId,
    });

    // If connected to real local bridge WebSocket, let the local bridge execute it
    if (
      preState.bridgeStatus.mode === 'real' &&
      activeSocket &&
      activeSocket.readyState === WebSocket.OPEN
    ) {
      return;
    }

    const openTasks = preState.tasks.filter((t) => t.column !== 'DONE');
    const agentTasks = openTasks
      .filter((t) => t.assigneeId === agentId)
      .slice(0, 4)
      .map((t) => `${t.title} [${t.column}]`);
    const contextParts: string[] = [
      `Tareas abiertas en oficina: ${openTasks.length}. Completadas: ${preState.tasks.length - openTasks.length}.`,
    ];
    if (agentTasks.length > 0) {
      contextParts.push(`Tus tareas actuales: ${agentTasks.join('; ')}.`);
    }
    if (preState.activeDirective) {
      contextParts.push(`Directiva activa del CEO: "${preState.activeDirective.idea}".`);
    }
    if (preState.driveProjectFolder) {
      contextParts.push(
        `Carpeta de Google Drive vinculada: "${preState.driveProjectFolder.name}".`,
      );
    }

    set((prev) => ({
      freeLlmLoadingAgents: { ...prev.freeLlmLoadingAgents, [agentId]: true },
    }));

    try {
      const res = await fetch('/api/llm/freellmapi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentId,
          agentName: profile?.displayName ?? agentId,
          roleTitle: profile?.title,
          departmentName: deptName,
          soulMarkdown: profile?.soulMarkdown,
          contextSummary: contextParts.join(' '),
          history: priorHistory,
          prompt: cleanPrompt,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        reply?: string;
        model?: string;
        routedVia?: string | null;
        configured?: boolean;
        error?: string;
      };

      if (res.ok && data.ok && data.reply) {
        const formatted = formatFreeLlmReplyWithRoute(
          data.reply,
          data.routedVia,
          data.model,
        );
        localEngine.recordExternalLog(agentId, 'success', 'freellmapi', formatted);
        localEngine.setAgentRealStatus(
          agentId,
          'done',
          `Respondió vía FreeLLMAPI${data.routedVia ? ` (${data.routedVia})` : ''}`,
        );
        set({
          freeLlmStatus: {
            checked: true,
            configured: true,
            reachable: true,
            model: data.model || 'auto',
          },
        });
      } else {
        const fallbackMsg =
          data.error ??
          'No se pudo obtener respuesta de FreeLLMAPI. Verifica FREELLMAPI_API_KEY y FREELLMAPI_BASE_URL en las variables de entorno del servidor.';
        localEngine.recordExternalLog(agentId, 'warn', 'freellmapi', fallbackMsg);
        localEngine.setAgentRealStatus(
          agentId,
          'idle',
          'FreeLLMAPI pendiente de configuración en servidor',
        );
        set((prev) => ({
          freeLlmStatus: {
            checked: true,
            configured: Boolean(data.configured),
            reachable: false,
            model: prev.freeLlmStatus?.model ?? 'auto',
          },
        }));
      }

      const snap = localEngine.getSnapshot();
      persistLocalSnapshot(snap);
      useOfficeStore.setState(applySnapshotToState(snap));
    } catch {
      localEngine.recordExternalLog(
        agentId,
        'warn',
        'freellmapi',
        'Error de red consultando /api/llm/freellmapi. Verifica que el servidor y FreeLLMAPI estén activos.',
      );
      localEngine.setAgentRealStatus(
        agentId,
        'idle',
        'Sin conexión con FreeLLMAPI',
      );
      const snap = localEngine.getSnapshot();
      persistLocalSnapshot(snap);
      useOfficeStore.setState(applySnapshotToState(snap));
    } finally {
      set((prev) => ({
        freeLlmLoadingAgents: { ...prev.freeLlmLoadingAgents, [agentId]: false },
      }));
    }
  },

  startMeeting: (topic, participantIds, roomId) => {
    dispatchToActiveTransport(get, {
      type: 'meeting.start',
      payload: { topic, participantIds, roomId },
    });
  },

  submitCeoIdea: (idea, projectPath, provider) => {
    const resolvedPath =
      projectPath?.trim() ||
      formatDriveProjectPath(get().driveProjectFolder) ||
      undefined;
    dispatchToActiveTransport(get, {
      type: 'ceo.directive',
      payload: {
        idea,
        ...(resolvedPath ? { projectPath: resolvedPath } : {}),
        ...(provider ? { provider } : {}),
      },
    });

    // When FreeLLMAPI is selected in web mode, also fetch a real strategic brief from AI CEO
    if (
      provider === 'freellmapi' &&
      !(
        get().bridgeStatus.mode === 'real' &&
        activeSocket &&
        activeSocket.readyState === WebSocket.OPEN
      )
    ) {
      void get().sendFreeLlmPrompt({
        agentId: 'ai_ceo',
        prompt: `Nueva directiva del Fundador: "${idea}". Resume tu plan ejecutivo de delegación, puntos críticos de seguridad/QA y criterio de aprobación final.`,
      });
    }
  },

  requestCeoReport: () => {
    dispatchToActiveTransport(get, {
      type: 'ceo.report.request',
      payload: { requestedBy: 'owner' },
    });
  },

  hireAgent: (input) => {
    dispatchToActiveTransport(get, {
      type: 'agent.hire',
      payload: input,
    });
  },

  fireAgent: (agentId) => {
    dispatchToActiveTransport(get, {
      type: 'agent.fire',
      payload: { agentId },
    });
  },

  resolveEscalation: (escalationId, decision) => {
    dispatchToActiveTransport(get, {
      type: 'escalation.resolve',
      payload: { escalationId, decision },
    });
  },

  hydrateFromBrowserStorage: () => {
    if (typeof window === 'undefined') return;
    try {
      const rawSim = window.localStorage.getItem(SIM_STORAGE_KEY);
      if (rawSim) {
        const parsedSim = JSON.parse(rawSim) as Partial<OfficeSnapshot>;
        localEngine.hydrateSnapshot(parsedSim);
        set(applySnapshotToState(localEngine.getSnapshot()));
      }
      const rawPrefs = window.localStorage.getItem(PREFS_STORAGE_KEY);
      const prefs = rawPrefs
        ? (JSON.parse(rawPrefs) as { mode?: BridgeMode })
        : {};
      // Only auto-connect to local Windows bridge if user explicitly enabled Real mode
      if (prefs.mode === 'real') {
        get().setMode('real');
      }
    } catch {
      // Ignore corrupted localStorage
    }
  },

  setMode: (mode, wsUrl) => {
    desiredMode = mode;
    persistPreferredMode(mode);
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    const targetUrl =
      wsUrl ??
      process.env.NEXT_PUBLIC_BRIDGE_WS_URL ??
      DEFAULT_BRIDGE_WS_URL;

    if (mode === 'simulation') {
      get().disconnectBridge();
      const snap = localEngine.getSnapshot();
      set({
        ...applySnapshotToState(snap),
        wsConnectionState: 'disconnected',
        wsError: null,
      });
      return;
    }

    if (typeof WebSocket === 'undefined') {
      set({
        wsConnectionState: 'error',
        wsError: 'WebSocket no disponible en este entorno.',
      });
      return;
    }

    if (activeSocket) {
      activeSocket.onclose = null;
      activeSocket.close();
      activeSocket = null;
    }

    set({
      wsConnectionState: 'connecting',
      wsError: null,
      bridgeStatus: {
        ...get().bridgeStatus,
        mode: 'real',
        connected: false,
        wsUrl: targetUrl,
      },
    });

    try {
      const ws = new WebSocket(targetUrl);
      activeSocket = ws;

      ws.onopen = () => {
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        set((prev) => ({
          wsConnectionState: 'connected',
          wsError: null,
          bridgeStatus: {
            ...prev.bridgeStatus,
            mode: 'real',
            connected: true,
            wsUrl: targetUrl,
          },
        }));
        ws.send(serializeWsMessage({ type: 'sync.request' }));
      };

      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        const parsed = parseServerMessage(event.data);
        if (parsed) {
          get().applyServerMessage(parsed);
        }
      };

      ws.onerror = () => {
        set((prev) => ({
          wsConnectionState: 'error',
          wsError: `Reconectando con puente local (${targetUrl})...`,
          bridgeStatus: {
            ...prev.bridgeStatus,
            connected: false,
          },
        }));
      };

      ws.onclose = () => {
        if (activeSocket === ws) {
          activeSocket = null;
        }
        set((prev) => ({
          wsConnectionState:
            prev.wsConnectionState === 'error' ? 'error' : 'disconnected',
          bridgeStatus: {
            ...prev.bridgeStatus,
            connected: false,
          },
        }));
        // Auto-reconnect every 2.5s whenever the user is in Puente Real mode
        if (desiredMode === 'real' && !reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            if (desiredMode === 'real') {
              get().setMode('real', targetUrl);
            }
          }, 2500);
        }
      };
    } catch (err) {
      set({
        wsConnectionState: 'error',
        wsError:
          err instanceof Error
            ? err.message
            : 'Error abriendo conexión WebSocket local.',
      });
    }
  },

  disconnectBridge: () => {
    desiredMode = 'simulation';
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (activeSocket) {
      activeSocket.onclose = null;
      activeSocket.close();
      activeSocket = null;
    }
    set((prev) => ({
      wsConnectionState: 'disconnected',
      bridgeStatus: {
        ...prev.bridgeStatus,
        mode: 'simulation',
        connected: true,
      },
    }));
  },

  applyServerMessage: (message) => {
    const isWsOpen =
      activeSocket !== null && activeSocket.readyState === WebSocket.OPEN;

    switch (message.type) {
      case 'snapshot': {
        const next = applySnapshotToState(message.payload);
        if (isWsOpen) {
          next.bridgeStatus = {
            ...next.bridgeStatus,
            mode: 'real',
            connected: true,
          };
        }
        set(next);
        return;
      }
      case 'agent.updated': {
        set((prev) => ({
          agents: {
            ...prev.agents,
            [message.payload.agentId]: message.payload,
          },
        }));
        return;
      }
      case 'task.created': {
        set((prev) => ({
          tasks: [...prev.tasks, message.payload],
        }));
        return;
      }
      case 'task.updated': {
        set((prev) => ({
          tasks: prev.tasks.map((t) =>
            t.id === message.payload.id ? message.payload : t,
          ),
        }));
        return;
      }
      case 'a2a.message': {
        set((prev) => ({
          activeA2AMessages: [...prev.activeA2AMessages.slice(-15), message.payload],
        }));
        return;
      }
      case 'meeting.updated': {
        set((prev) => {
          const exists = prev.meetings.some((m) => m.id === message.payload.id);
          return {
            meetings: exists
              ? prev.meetings.map((m) =>
                  m.id === message.payload.id ? message.payload : m,
                )
              : [...prev.meetings, message.payload],
          };
        });
        return;
      }
      case 'directive.updated': {
        set({ activeDirective: message.payload });
        return;
      }
      case 'ceo.report': {
        set({ latestReport: message.payload });
        return;
      }
      case 'escalation.updated': {
        set((prev) => {
          const exists = prev.escalations.some(
            (e) => e.id === message.payload.id,
          );
          return {
            escalations: exists
              ? prev.escalations.map((e) =>
                  e.id === message.payload.id ? message.payload : e,
                )
              : [...prev.escalations, message.payload],
          };
        });
        return;
      }
      case 'agent.log': {
        set((prev) => ({
          recentLogs: [...prev.recentLogs.slice(-99), message.payload],
        }));
        return;
      }
      case 'bridge.status': {
        set({
          bridgeStatus: isWsOpen
            ? { ...message.payload, mode: 'real', connected: true }
            : message.payload,
        });
        return;
      }
      case 'error': {
        set({ wsError: `${message.payload.code}: ${message.payload.message}` });
        return;
      }
      case 'pong':
        return;
    }
  },
}));
