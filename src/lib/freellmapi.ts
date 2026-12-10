export const DEFAULT_FREELLMAPI_BASE_URL = 'http://localhost:3001/v1';
export const DEFAULT_FREELLMAPI_MODEL = 'auto';

export interface FreeLlmChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AgentSystemPromptInput {
  displayName: string;
  title?: string;
  departmentName?: string;
  soulMarkdown?: string;
  contextSummary?: string;
}

const SAFE_MODEL_REGEX = /^[a-zA-Z0-9._:/-]{1,120}$/;

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  '100.100.100.200',
  'fd00:ec2::254',
]);

function isBlockedLinkLocalOrMetadataHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (BLOCKED_METADATA_HOSTS.has(host)) return true;
  if (host.startsWith('169.254.')) return true;
  if (host.startsWith('fe80:')) return true;
  return false;
}

export function isLocalhostBaseUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

/**
 * Validates and normalizes the server-configured FreeLLMAPI base URL.
 * Always enforces http/https, rejects cloud metadata/link-local hosts,
 * trims trailing slashes, and appends `/v1` when no path is given.
 */
export function normalizeFreeLlmBaseUrl(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  const candidate = trimmed || DEFAULT_FREELLMAPI_BASE_URL;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(
      'FREELLMAPI_BASE_URL no tiene un formato de URL válido (ej. http://localhost:3001/v1).',
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      'FREELLMAPI_BASE_URL debe usar protocolo http:// o https://.',
    );
  }

  if (isBlockedLinkLocalOrMetadataHost(parsed.hostname)) {
    throw new Error(
      'FREELLMAPI_BASE_URL apunta a una dirección de red no permitida.',
    );
  }

  // Strip query/hash fragments and trailing slashes
  parsed.search = '';
  parsed.hash = '';
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (!cleanPath) {
    parsed.pathname = '/v1';
  } else {
    parsed.pathname = cleanPath;
  }

  return parsed.toString().replace(/\/+$/, '');
}

/**
 * Validates model identifier for FreeLLMAPI (`auto` or explicit provider/model name).
 */
export function sanitizeModelName(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return DEFAULT_FREELLMAPI_MODEL;
  }
  if (!SAFE_MODEL_REGEX.test(trimmed)) {
    throw new Error(
      'Nombre de modelo inválido para FreeLLMAPI. Usa "auto" o un identificador estándar.',
    );
  }
  return trimmed;
}

/**
 * Sanitizes and bounds prior conversation turns for OpenAI-compatible chat completions.
 */
export function sanitizeChatHistory(
  rawHistory: unknown,
  maxTurns = 10,
): FreeLlmChatMessage[] {
  if (!Array.isArray(rawHistory)) {
    return [];
  }

  const sanitized: FreeLlmChatMessage[] = [];
  for (const item of rawHistory) {
    if (!item || typeof item !== 'object') continue;
    const record = item as { role?: unknown; content?: unknown };
    if (record.role !== 'user' && record.role !== 'assistant') continue;
    if (typeof record.content !== 'string') continue;
    const content = record.content.trim().slice(0, 1500);
    if (!content) continue;
    sanitized.push({ role: record.role, content });
  }

  return sanitized.slice(-maxTurns);
}

/**
 * Builds a concise Spanish system prompt grounded in the agent's SOUL.md and live office context.
 */
export function buildAgentSystemPrompt(input: AgentSystemPromptInput): string {
  const name = input.displayName.trim().slice(0, 80) || 'Agente';
  const title = input.title?.trim().slice(0, 120) || 'Especialista';
  const department = input.departmentName?.trim().slice(0, 80);
  const soul = input.soulMarkdown?.trim().slice(0, 2200);
  const context = input.contextSummary?.trim().slice(0, 1200);

  const sections: string[] = [
    `Eres ${name} (${title}${department ? ` — Departamento: ${department}` : ''}) en LegoAgent Corp.`,
    'Responde siempre en español claro, directo y accionable (máximo 2-3 párrafos breves o pasos concretos).',
    'Mantente fiel a tu rol, coordina con Seguridad/QA/Documentación cuando corresponda y recuerda que el cierre final siempre lo aprueba el AI CEO.',
  ];

  if (soul) {
    sections.push(`Directrices de tu rol (SOUL):\n${soul}`);
  }

  if (context) {
    sections.push(`Contexto actual de la oficina:\n${context}`);
  }

  return sections.join('\n\n');
}

/**
 * Extracts assistant text safely from an OpenAI-compatible `/v1/chat/completions` JSON response.
 */
export function extractChatCompletionText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    return '';
  }

  const record = payload as {
    choices?: Array<{
      message?: {
        content?:
          | string
          | Array<{ type?: string; text?: string } | string>;
      };
      text?: string;
    }>;
  };

  const firstChoice = Array.isArray(record.choices) ? record.choices[0] : null;
  if (!firstChoice) {
    return '';
  }

  const content = firstChoice.message?.content;
  if (typeof content === 'string') {
    return content.trim();
  }

  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (typeof part === 'string') {
        parts.push(part);
      } else if (part && typeof part === 'object' && typeof part.text === 'string') {
        parts.push(part.text);
      }
    }
    return parts.join('\n').trim();
  }

  if (typeof firstChoice.text === 'string') {
    return firstChoice.text.trim();
  }

  return '';
}

/**
 * Formats an agent response with optional provider routing metadata returned by FreeLLMAPI.
 */
export function formatFreeLlmReplyWithRoute(
  reply: string,
  routedVia?: string | null,
  model?: string | null,
): string {
  const cleanReply = reply.trim();
  const routeTag = routedVia?.trim();
  const modelTag = model?.trim();
  if (routeTag && modelTag && modelTag !== 'auto') {
    return `${cleanReply}\n\n[FreeLLMAPI · ${routeTag} · ${modelTag}]`;
  }
  if (routeTag) {
    return `${cleanReply}\n\n[FreeLLMAPI · vía ${routeTag}]`;
  }
  if (modelTag && modelTag !== 'auto') {
    return `${cleanReply}\n\n[FreeLLMAPI · ${modelTag}]`;
  }
  return cleanReply;
}
