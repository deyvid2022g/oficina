import { NextResponse } from 'next/server';
import { DEPARTMENTS } from '@shared/config/org-chart';
import type { DepartmentId } from '@shared/types/domain';
import { isLocalEngineProvider } from '@shared/config/agent-engines';
import { formatLocalFileResult } from '@shared/workspace/ceo-plan';
import {
  laneForAgent,
  laneRuleText,
  parseWorkspaceActions,
  stripWorkspaceActions,
} from '@shared/workspace/file-policy';
import {
  buildAgentSystemPrompt,
  extractChatCompletionText,
  normalizeFreeLlmBaseUrl,
  sanitizeModelName,
} from '@/lib/freellmapi';
import {
  runAntigravityOnWorkspace,
  runCursorOnWorkspace,
  writeDispatchBrief,
} from '@/lib/local-cli';
import {
  applyWorkspaceActions,
  inspectWorkspace,
  readWorkspaceContext,
} from '@/lib/local-workspace';

export const runtime = 'nodejs';

const DEPARTMENTS_IDS = new Set<string>(Object.keys(DEPARTMENTS));

function asDepartment(value: unknown): DepartmentId {
  if (typeof value === 'string' && DEPARTMENTS_IDS.has(value)) {
    return value as DepartmentId;
  }
  return 'docs_ops';
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const folder = url.searchParams.get('path') ?? '';
  const inspected = inspectWorkspace(folder);
  if (!inspected.ok) {
    return NextResponse.json(inspected, { status: 400 });
  }
  return NextResponse.json({
    ok: true,
    path: inspected.root,
    entries: inspected.entries.slice(0, 24),
  });
}

interface WorkBody {
  workspacePath?: unknown;
  agentId?: unknown;
  displayName?: unknown;
  title?: unknown;
  departmentId?: unknown;
  soulMarkdown?: unknown;
  provider?: unknown;
  model?: unknown;
  prompt?: unknown;
}

export async function POST(request: Request) {
  let body: WorkBody;
  try {
    body = (await request.json()) as WorkBody;
  } catch {
    return NextResponse.json({ ok: false, error: 'Solicitud JSON inválida.' }, { status: 400 });
  }

  const workspacePath = typeof body.workspacePath === 'string' ? body.workspacePath : '';
  const agentId = typeof body.agentId === 'string' ? body.agentId.trim().slice(0, 80) : '';
  const displayName =
    typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 80) : agentId;
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
  const soulMarkdown =
    typeof body.soulMarkdown === 'string' ? body.soulMarkdown.slice(0, 4000) : '';
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 4000) : '';
  const provider = typeof body.provider === 'string' ? body.provider : '';
  const model = typeof body.model === 'string' ? body.model.trim().slice(0, 120) : '';
  const departmentId = asDepartment(body.departmentId);

  if (!agentId || !prompt) {
    return NextResponse.json(
      { ok: false, error: 'Faltan el agente o la orden.' },
      { status: 400 },
    );
  }
  if (!isLocalEngineProvider(provider)) {
    return NextResponse.json(
      { ok: false, error: 'Ese motor no está permitido para trabajo local.' },
      { status: 400 },
    );
  }

  const inspected = inspectWorkspace(workspacePath);
  if (!inspected.ok) {
    return NextResponse.json({ ok: false, error: inspected.error }, { status: 400 });
  }

  const lane = laneForAgent(agentId, departmentId);
  const departmentName = DEPARTMENTS[departmentId].name;
  const tree = inspected.entries.slice(0, 40).join('\n');
  const context = readWorkspaceContext(inspected.root);
  const brief = [
    buildAgentSystemPrompt({
      displayName: displayName || agentId,
      title,
      departmentName,
      soulMarkdown,
      contextSummary: `Carpeta conectada: ${inspected.root}`,
    }),
    laneRuleText(lane),
    `Archivos visibles:\n${tree || '(carpeta vacía)'}`,
    context ? `Contexto leído:\n${context}` : '',
    `Orden del fundador:\n${prompt}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  if (provider === 'cursor' || provider === 'antigravity') {
    writeDispatchBrief(inspected.root, brief);
  }

  if (provider === 'cursor') {
    const result = await runCursorOnWorkspace(inspected.root, model);
    return NextResponse.json({
      ok: result.ok,
      summary: result.summary,
      filesWritten: [],
      filesDeleted: [],
      skipped: [],
      error: result.ok ? undefined : result.summary,
    });
  }

  if (provider === 'antigravity') {
    const result = await runAntigravityOnWorkspace(agentId, model, brief);
    return NextResponse.json({
      ok: result.ok,
      summary: result.summary,
      filesWritten: [],
      filesDeleted: [],
      skipped: [],
      error: result.ok ? undefined : result.summary,
    });
  }

  const fileProtocol = [
    'Si debes crear o editar un archivo, incluye este bloque exacto:',
    '===FILE: ruta/relativa===',
    'contenido',
    '===END_FILE===',
    'Si debes borrar un archivo: ===DELETE: ruta/relativa===',
    'No uses rutas absolutas y no borres carpetas.',
    laneRuleText(lane),
  ].join('\n');

  try {
    const reply =
      provider === 'ollama'
        ? await askOllama(model, brief, fileProtocol, prompt)
        : await askFreeLlm(model, brief, fileProtocol, prompt, displayName, title, departmentName, soulMarkdown);
    const actions = parseWorkspaceActions(reply);
    const applied = applyWorkspaceActions(inspected.root, lane, actions);
    const spoken = stripWorkspaceActions(reply);
    const notes: string[] = [];
    if (applied.written.length > 0) {
      notes.push(`Escribió: ${applied.written.join(', ')}`);
    }
    if (applied.deleted.length > 0) {
      notes.push(`Borró: ${applied.deleted.join(', ')}`);
    }
    if (applied.skipped.length > 0) {
      notes.push(
        `No aplicado: ${applied.skipped.map((item) => `${item.path} (${item.reason})`).join('; ')}`,
      );
    }
    const summary = [
      spoken,
      ...notes,
      formatLocalFileResult(applied.written.length, applied.deleted.length),
    ]
      .filter(Boolean)
      .join('\n\n');
    return NextResponse.json({
      ok: true,
      summary,
      filesWritten: applied.written,
      filesDeleted: applied.deleted,
      skipped: applied.skipped,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'No se pudo completar el trabajo local.';
    return NextResponse.json({ ok: false, error: message, summary: message }, { status: 502 });
  }
}

async function askFreeLlm(
  model: string,
  brief: string,
  fileProtocol: string,
  prompt: string,
  displayName: string,
  title: string,
  departmentName: string,
  soulMarkdown: string,
): Promise<string> {
  const baseUrl = normalizeFreeLlmBaseUrl(process.env.FREELLMAPI_BASE_URL);
  const apiKey = (process.env.FREELLMAPI_API_KEY ?? '').trim();
  const chosen = sanitizeModelName(model || process.env.FREELLMAPI_MODEL);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: chosen,
      temperature: 0.3,
      max_tokens: 8000,
      messages: [
        {
          role: 'system',
          content: buildAgentSystemPrompt({
            displayName,
            title,
            departmentName,
            soulMarkdown,
          }),
        },
        { role: 'user', content: `${brief}\n\n${fileProtocol}\n\nOrden:\n${prompt}` },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    throw new Error(`FreeLLMAPI respondió HTTP ${res.status}. Revisa que el proxy local siga activo.`);
  }
  const payload: unknown = await res.json();
  const text = extractChatCompletionText(payload);
  if (!text) throw new Error('FreeLLMAPI no devolvió texto.');
  return text;
}

async function askOllama(
  model: string,
  brief: string,
  fileProtocol: string,
  prompt: string,
): Promise<string> {
  const base = (process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const chosen = model.trim() || 'llama3.2';
  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: chosen,
      stream: false,
      messages: [
        { role: 'system', content: 'Responde en español y cumple el formato de archivos pedido.' },
        { role: 'user', content: `${brief}\n\n${fileProtocol}\n\nOrden:\n${prompt}` },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    throw new Error(`Ollama respondió HTTP ${res.status} en ${base}.`);
  }
  const data = (await res.json()) as { message?: { content?: string } };
  const text = data.message?.content?.trim() ?? '';
  if (!text) throw new Error('Ollama no devolvió texto.');
  return text;
}
