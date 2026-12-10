import {
  defaultEngineForAgent,
  isLocalEngineProvider,
  type AgentEngineAssignment,
  type LocalEngineProvider,
} from '@shared/config/agent-engines';
import type { DepartmentId } from '@shared/types/domain';

export const AGENT_ENGINES_STORAGE_KEY = 'legoagent.agentEngines.v1';
export const WORKSPACE_PATH_STORAGE_KEY = 'legoagent.workspacePath';
export const AGENT_ENGINES_EVENT = 'legoagent-agent-engines';

function readJson(): Record<string, AgentEngineAssignment> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(AGENT_ENGINES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, AgentEngineAssignment> = {};
    for (const [role, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object') continue;
      const record = value as { provider?: unknown; model?: unknown };
      if (typeof record.provider !== 'string' || !isLocalEngineProvider(record.provider)) {
        continue;
      }
      clean[role] = {
        provider: record.provider,
        model: typeof record.model === 'string' ? record.model.slice(0, 120) : '',
      };
    }
    return clean;
  } catch {
    return {};
  }
}

export function readAgentEngine(
  role: string,
  departmentId?: DepartmentId | string,
): AgentEngineAssignment {
  const saved = readJson()[role];
  if (saved) return saved;
  return defaultEngineForAgent(role, departmentId);
}

export function readAllAgentEngines(): Record<string, AgentEngineAssignment> {
  return readJson();
}

export function writeAgentEngine(
  role: string,
  patch: Partial<AgentEngineAssignment> & { provider?: LocalEngineProvider },
  departmentId?: DepartmentId | string,
): AgentEngineAssignment {
  const current = readAgentEngine(role, departmentId);
  const next: AgentEngineAssignment = {
    provider: patch.provider ?? current.provider,
    model: patch.model !== undefined ? patch.model.slice(0, 120) : current.model,
  };
  if (typeof window === 'undefined') return next;
  const all = readJson();
  all[role] = next;
  window.localStorage.setItem(AGENT_ENGINES_STORAGE_KEY, JSON.stringify(all));
  window.dispatchEvent(new Event(AGENT_ENGINES_EVENT));
  return next;
}

export function readWorkspacePath(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(WORKSPACE_PATH_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function writeWorkspacePath(folderPath: string): void {
  if (typeof window === 'undefined') return;
  const clean = folderPath.trim().slice(0, 260);
  if (clean) {
    window.localStorage.setItem(WORKSPACE_PATH_STORAGE_KEY, clean);
  } else {
    window.localStorage.removeItem(WORKSPACE_PATH_STORAGE_KEY);
  }
  window.dispatchEvent(new Event(AGENT_ENGINES_EVENT));
}
