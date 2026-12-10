import type {
  A2AMessage,
  AgentLogEntry,
  AgentRole,
  AgentRuntimeState,
  BridgeStatus,
  CeoDirective,
  CeoReport,
  DepartmentId,
  KanbanColumnId,
  KanbanTask,
  MeetingSession,
  OfficeSnapshot,
  OwnerEscalation,
  RunnerProvider,
} from './domain';

export const DEFAULT_BRIDGE_HOST = '127.0.0.1';
export const DEFAULT_BRIDGE_WS_PORT = 55211;
export const DEFAULT_BRIDGE_HTTP_PORT = 55212;
export const DEFAULT_BRIDGE_WS_URL = `ws://${DEFAULT_BRIDGE_HOST}:${DEFAULT_BRIDGE_WS_PORT}`;
export const DEFAULT_BRIDGE_HTTP_URL = `http://${DEFAULT_BRIDGE_HOST}:${DEFAULT_BRIDGE_HTTP_PORT}`;

export type SimulationScenarioId =
  | 'feature_delivery'
  | 'security_audit_a2a'
  | 'architecture_meeting'
  | 'full_company_sprint';

export type ServerToClientMessage =
  | { type: 'snapshot'; payload: OfficeSnapshot }
  | { type: 'agent.updated'; payload: AgentRuntimeState }
  | { type: 'task.created'; payload: KanbanTask }
  | { type: 'task.updated'; payload: KanbanTask }
  | { type: 'a2a.message'; payload: A2AMessage }
  | { type: 'meeting.updated'; payload: MeetingSession }
  | { type: 'directive.updated'; payload: CeoDirective }
  | { type: 'ceo.report'; payload: CeoReport }
  | { type: 'escalation.updated'; payload: OwnerEscalation }
  | { type: 'agent.log'; payload: AgentLogEntry }
  | { type: 'bridge.status'; payload: BridgeStatus }
  | { type: 'pong'; payload: { timestamp: number } }
  | { type: 'error'; payload: { code: string; message: string } };

export type ClientToServerMessage =
  | { type: 'ping'; payload: { timestamp: number } }
  | { type: 'sync.request' }
  | {
      type: 'simulation.control';
      payload:
        | { action: 'play' }
        | { action: 'pause' }
        | { action: 'step'; steps?: number }
        | { action: 'reset'; seed?: number }
        | { action: 'set_speed'; speed: number }
        | { action: 'set_auto_sprint'; enabled: boolean }
        | { action: 'trigger_scenario'; scenario: SimulationScenarioId };
    }
  | {
      type: 'task.create';
      payload: {
        title: string;
        description: string;
        assigneeId: AgentRole;
        priority: KanbanTask['priority'];
      };
    }
  | {
      type: 'task.move';
      payload: {
        taskId: string;
        targetColumn: KanbanColumnId;
      };
    }
  | {
      type: 'task.delete';
      payload: {
        taskId: string;
      };
    }
  | {
      type: 'agent.command';
      payload: {
        agentId: AgentRole;
        command: 'approve' | 'reject' | 'pause' | 'resume' | 'send_prompt';
        prompt?: string;
        provider?: RunnerProvider;
        taskId?: string;
      };
    }
  | {
      type: 'meeting.start';
      payload: {
        topic: string;
        participantIds: AgentRole[];
        roomId: 'meeting_room_a' | 'meeting_room_b';
      };
    }
  | {
      type: 'ceo.directive';
      payload: {
        idea: string;
        projectPath?: string;
        provider?: RunnerProvider;
      };
    }
  | {
      type: 'ceo.report.request';
      payload: { requestedBy?: string };
    }
  | {
      type: 'agent.hire';
      payload: {
        displayName: string;
        title: string;
        departmentId: DepartmentId;
        torsoColor?: string;
        soulMarkdown?: string;
      };
    }
  | {
      type: 'agent.fire';
      payload: {
        agentId: AgentRole;
      };
    }
  | {
      type: 'escalation.resolve';
      payload: {
        escalationId: string;
        decision: 'approved' | 'rejected';
      };
    };

export interface BridgeHealthResponse {
  ok: boolean;
  host: string;
  wsPort: number;
  httpPort: number;
  mode: BridgeStatus['mode'];
  uptimeSeconds: number;
}

const SERVER_MESSAGE_TYPES = new Set<ServerToClientMessage['type']>([
  'snapshot',
  'agent.updated',
  'task.created',
  'task.updated',
  'a2a.message',
  'meeting.updated',
  'directive.updated',
  'ceo.report',
  'escalation.updated',
  'agent.log',
  'bridge.status',
  'pong',
  'error',
]);

const CLIENT_MESSAGE_TYPES = new Set<ClientToServerMessage['type']>([
  'ping',
  'sync.request',
  'simulation.control',
  'task.create',
  'task.move',
  'task.delete',
  'agent.command',
  'meeting.start',
  'ceo.directive',
  'ceo.report.request',
  'agent.hire',
  'agent.fire',
  'escalation.resolve',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isServerToClientMessage(
  value: unknown,
): value is ServerToClientMessage {
  if (!isRecord(value) || typeof value.type !== 'string') {
    return false;
  }
  if (!SERVER_MESSAGE_TYPES.has(value.type as ServerToClientMessage['type'])) {
    return false;
  }
  return 'payload' in value && isRecord(value.payload);
}

export function isClientToServerMessage(
  value: unknown,
): value is ClientToServerMessage {
  if (!isRecord(value) || typeof value.type !== 'string') {
    return false;
  }
  if (!CLIENT_MESSAGE_TYPES.has(value.type as ClientToServerMessage['type'])) {
    return false;
  }
  if (value.type === 'sync.request') {
    return true;
  }
  return 'payload' in value && isRecord(value.payload);
}

export function serializeWsMessage(
  message: ServerToClientMessage | ClientToServerMessage,
): string {
  return JSON.stringify(message);
}

export function parseServerMessage(raw: string): ServerToClientMessage | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isServerToClientMessage(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function parseClientMessage(raw: string): ClientToServerMessage | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isClientToServerMessage(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
