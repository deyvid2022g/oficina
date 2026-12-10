import type { DepartmentId } from '../types/domain';

/** Motor que el fundador asigna a un personaje. No es un ajuste global. */
export type LocalEngineProvider = 'freellmapi' | 'cursor' | 'antigravity' | 'ollama';

export interface AgentEngineAssignment {
  provider: LocalEngineProvider;
  /** Vacío = el valor por defecto de ese motor (`auto`, el CLI o el tier del rol). */
  model: string;
}

const CURSOR_ROLES = new Set(['developer', 'tech_lead', 'code_reviewer']);
const ANTIGRAVITY_PRO_ROLES = new Set(['ai_ceo', 'security_auditor']);
const ANTIGRAVITY_FLASH_ROLES = new Set(['product_manager', 'qa_engineer']);

export function isLocalEngineProvider(value: string): value is LocalEngineProvider {
  return (
    value === 'freellmapi' ||
    value === 'cursor' ||
    value === 'antigravity' ||
    value === 'ollama'
  );
}

/**
 * Lo que gasta tokens en texto (copys, docs, diseño) arranca en FreeLLMAPI.
 * Lo que decide o toca el proyecto arranca en Cursor o Antigravity.
 * El fundador puede cambiar cada personaje después.
 */
export function defaultEngineForAgent(
  role: string,
  departmentId?: DepartmentId | string,
): AgentEngineAssignment {
  if (CURSOR_ROLES.has(role)) {
    return { provider: 'cursor', model: '' };
  }
  if (ANTIGRAVITY_PRO_ROLES.has(role)) {
    return { provider: 'antigravity', model: 'pro' };
  }
  if (ANTIGRAVITY_FLASH_ROLES.has(role)) {
    return { provider: 'antigravity', model: 'flash' };
  }
  if (
    departmentId === 'engineering' &&
    !ANTIGRAVITY_PRO_ROLES.has(role) &&
    !ANTIGRAVITY_FLASH_ROLES.has(role)
  ) {
    return { provider: 'cursor', model: '' };
  }
  if (departmentId === 'security' || departmentId === 'executive') {
    return { provider: 'antigravity', model: 'flash' };
  }
  return { provider: 'freellmapi', model: 'auto' };
}

export function engineUsageLabel(provider: LocalEngineProvider): string {
  if (provider === 'freellmapi') {
    return 'Gasta tokens, poco crítico: FreeLLMAPI';
  }
  if (provider === 'ollama') {
    return 'Local y sin costo: Ollama';
  }
  if (provider === 'cursor') {
    return 'Importante: Cursor trabaja en la carpeta';
  }
  return 'Importante: Antigravity trabaja en la carpeta';
}

export function defaultModelForProvider(
  provider: LocalEngineProvider,
  role: string,
  departmentId?: DepartmentId | string,
): string {
  const preferred = defaultEngineForAgent(role, departmentId);
  if (preferred.provider === provider) return preferred.model;
  if (provider === 'freellmapi') return 'auto';
  if (provider === 'antigravity') return 'flash';
  return '';
}

export function modelPlaceholder(provider: LocalEngineProvider): string {
  if (provider === 'freellmapi') return 'auto';
  if (provider === 'ollama') return 'llama3.2';
  if (provider === 'antigravity') return 'pro, flash o flash_lite';
  return 'modelo del CLI (opcional)';
}
