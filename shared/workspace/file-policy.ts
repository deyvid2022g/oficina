export type WorkspaceLane = 'engineering' | 'documents' | 'oversight';

export interface ParsedFileAction {
  op: 'write' | 'delete';
  relativePath: string;
  content?: string;
}

const ENGINEERING_ROLES = new Set([
  'developer',
  'tech_lead',
  'code_reviewer',
  'qa_engineer',
  'release_manager',
]);

const OVERSIGHT_ROLES = new Set([
  'ai_ceo',
  'product_manager',
  'security_auditor',
]);

const DOCUMENT_ROLES = new Set([
  'copywriter',
  'content_strategist',
  'designer',
  'doc_engineer',
]);

const PROTECTED_PATH = [
  /(^|\/)\.env($|\.)/i,
  /(^|\/)\.git(\/|$)/i,
  /(^|\/)node_modules(\/|$)/i,
  /(^|\/)credentials\.(json|txt|ya?ml)$/i,
  /\.(pem|key)$/i,
  /(^|\/)id_rsa$/i,
];

const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|cs|ps1|bat|cmd|exe|dll)$/i;
const DOC_EXT = /\.(md|txt|html|css|json|svg)$/i;
const DOC_PREFIX = /^(docs|content|marketing|copy|design)\//i;

/**
 * El carril sale del rol que ya tiene cada personaje:
 * ingeniería puede cambiar el proyecto, documentos solo textos,
 * dirección y seguridad solo informes.
 */
export function laneForAgent(role: string, departmentId: string): WorkspaceLane {
  if (ENGINEERING_ROLES.has(role)) return 'engineering';
  if (OVERSIGHT_ROLES.has(role)) return 'oversight';
  if (DOCUMENT_ROLES.has(role)) return 'documents';
  if (departmentId === 'engineering') return 'engineering';
  if (departmentId === 'executive' || departmentId === 'security') return 'oversight';
  return 'documents';
}

export function laneRuleText(lane: WorkspaceLane): string {
  if (lane === 'engineering') {
    return 'Puedes crear, editar y borrar archivos del proyecto. No toques .env, .git, secretos ni node_modules.';
  }
  if (lane === 'documents') {
    return 'Puedes crear, editar y borrar Markdown, texto, HTML, CSS, JSON o SVG, y archivos dentro de docs, content, marketing, copy o design. No modifiques código fuente.';
  }
  return 'Puedes escribir informes Markdown en .legoagent, docs o reports. Solo puedes borrar notas dentro de .legoagent. No cambies el código.';
}

export function normalizeRelativePath(raw: string): string | null {
  const trimmed = raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '');
  if (!trimmed || trimmed.length > 240) return null;
  if (trimmed.includes('\0') || /[\r\n]/.test(trimmed)) return null;
  if (/^[a-zA-Z]:/.test(trimmed) || trimmed.startsWith('//')) return null;
  const parts = trimmed.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return null;
  return parts.join('/');
}

export function isProtectedRelativePath(relativePath: string): boolean {
  return PROTECTED_PATH.some((pattern) => pattern.test(relativePath));
}

/** Devuelve null si la acción está permitida para ese carril. */
export function explainFileDenial(
  lane: WorkspaceLane,
  op: 'write' | 'delete',
  relativePath: string,
): string | null {
  const rel = normalizeRelativePath(relativePath);
  if (!rel) return 'Ruta inválida o fuera de la carpeta.';
  if (isProtectedRelativePath(rel)) {
    return 'Esa ruta está protegida (.env, .git, secretos o node_modules).';
  }
  if (lane === 'engineering') return null;
  if (lane === 'documents') {
    if (CODE_EXT.test(rel)) {
      return 'Este rol no puede modificar código fuente.';
    }
    if (DOC_EXT.test(rel) || DOC_PREFIX.test(rel)) return null;
    return 'Este rol solo escribe o borra textos y archivos de docs, content, marketing, copy o design.';
  }
  if (op === 'delete') {
    if (rel.startsWith('.legoagent/') && DOC_EXT.test(rel)) return null;
    return 'Este rol solo puede borrar notas propias dentro de .legoagent.';
  }
  const oversightWrite =
    (rel.startsWith('.legoagent/') ||
      rel.startsWith('docs/') ||
      rel.startsWith('reports/')) &&
    DOC_EXT.test(rel);
  if (oversightWrite) return null;
  return 'Este rol solo escribe informes Markdown, JSON o texto en .legoagent, docs o reports.';
}

export function parseWorkspaceActions(
  reply: string,
  maxActions = 8,
): ParsedFileAction[] {
  const actions: ParsedFileAction[] = [];
  const fileRe = /===FILE:\s*([^\r\n=]+)===\r?\n([\s\S]*?)===END_FILE===/g;
  let match: RegExpExecArray | null;
  while ((match = fileRe.exec(reply)) !== null && actions.length < maxActions) {
    const relativePath = normalizeRelativePath(match[1] ?? '');
    if (!relativePath) continue;
    const content = (match[2] ?? '').slice(0, 200_000);
    actions.push({ op: 'write', relativePath, content });
  }
  const deleteRe = /===DELETE:\s*([^\r\n=]+)===/g;
  while ((match = deleteRe.exec(reply)) !== null && actions.length < maxActions) {
    const relativePath = normalizeRelativePath(match[1] ?? '');
    if (!relativePath) continue;
    actions.push({ op: 'delete', relativePath });
  }
  return actions;
}

export function stripWorkspaceActions(reply: string): string {
  return reply
    .replace(/===FILE:\s*[^\r\n=]+===\r?\n[\s\S]*?===END_FILE===/g, '')
    .replace(/===DELETE:\s*[^\r\n=]+===/g, '')
    .trim();
}
