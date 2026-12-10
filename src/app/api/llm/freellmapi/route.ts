import { NextResponse } from 'next/server';
import {
  buildAgentSystemPrompt,
  extractChatCompletionText,
  isLocalhostBaseUrl,
  normalizeFreeLlmBaseUrl,
  sanitizeChatHistory,
  sanitizeModelName,
  type FreeLlmChatMessage,
} from '@/lib/freellmapi';

const MAX_PROMPT_LENGTH = 4000;
const REQUEST_TIMEOUT_MS = 25_000;
const HEALTH_TIMEOUT_MS = 3_500;

interface ServerFreeLlmConfig {
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  isLocal: boolean;
  configured: boolean;
}

function readServerFreeLlmConfig(): ServerFreeLlmConfig {
  const baseUrl = normalizeFreeLlmBaseUrl(process.env.FREELLMAPI_BASE_URL);
  const apiKey = (process.env.FREELLMAPI_API_KEY ?? '').trim();
  const defaultModel = sanitizeModelName(process.env.FREELLMAPI_MODEL);
  const isLocal = isLocalhostBaseUrl(baseUrl);
  // Considered configured when an API key is present or a custom base URL was explicitly set
  const configured =
    apiKey.length > 0 || Boolean((process.env.FREELLMAPI_BASE_URL ?? '').trim());

  return {
    baseUrl,
    apiKey,
    defaultModel,
    isLocal,
    configured,
  };
}

export async function GET() {
  let config: ServerFreeLlmConfig;
  try {
    config = readServerFreeLlmConfig();
  } catch (err) {
    return NextResponse.json(
      {
        configured: false,
        reachable: false,
        model: 'auto',
        error:
          err instanceof Error
            ? err.message
            : 'Configuración de FreeLLMAPI inválida en el servidor.',
      },
      { status: 500 },
    );
  }

  let reachable = false;
  let models: string[] = [];

  if (config.configured) {
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (config.apiKey) {
        headers.Authorization = `Bearer ${config.apiKey}`;
      }
      const res = await fetch(`${config.baseUrl}/models`, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
        cache: 'no-store',
      });
      if (res.ok) {
        reachable = true;
        const json = (await res.json()) as {
          data?: Array<{ id?: unknown }>;
        };
        if (Array.isArray(json.data)) {
          models = json.data
            .map((m) => (typeof m?.id === 'string' ? m.id : ''))
            .filter(Boolean)
            .slice(0, 30);
        }
      }
    } catch {
      reachable = false;
    }
  }

  return NextResponse.json({
    configured: config.configured,
    hasApiKey: config.apiKey.length > 0,
    isLocal: config.isLocal,
    reachable,
    model: config.defaultModel,
    models,
  });
}

export async function POST(request: Request) {
  let config: ServerFreeLlmConfig;
  try {
    config = readServerFreeLlmConfig();
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        error:
          err instanceof Error
            ? err.message
            : 'Configuración de FreeLLMAPI inválida en el servidor.',
      },
      { status: 500 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Solicitud JSON inválida.' },
      { status: 400 },
    );
  }

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json(
      { ok: false, error: 'Cuerpo de solicitud inválido.' },
      { status: 400 },
    );
  }

  const body = rawBody as Record<string, unknown>;
  const rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!rawPrompt) {
    return NextResponse.json(
      { ok: false, error: 'El mensaje no puede estar vacío.' },
      { status: 400 },
    );
  }

  if (rawPrompt.length > MAX_PROMPT_LENGTH) {
    return NextResponse.json(
      {
        ok: false,
        error: `El mensaje excede el límite de ${MAX_PROMPT_LENGTH} caracteres.`,
      },
      { status: 400 },
    );
  }

  if (!config.configured) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        error:
          'FreeLLMAPI todavía no está configurado en el servidor. Define FREELLMAPI_API_KEY, FREELLMAPI_BASE_URL (ej. http://localhost:3001/v1 o la URL de tu gateway) y FREELLMAPI_MODEL=auto en las variables de entorno.',
      },
      { status: 200 },
    );
  }

  if (!config.apiKey && !config.isLocal) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        error:
          'FreeLLMAPI no tiene clave configurada en el servidor. Define FREELLMAPI_API_KEY en tus variables de entorno.',
      },
      { status: 200 },
    );
  }

  let model = config.defaultModel;
  if (typeof body.model === 'string' && body.model.trim()) {
    try {
      model = sanitizeModelName(body.model);
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Nombre de modelo no válido.',
        },
        { status: 400 },
      );
    }
  }

  const displayName =
    typeof body.agentName === 'string' && body.agentName.trim()
      ? body.agentName.trim().slice(0, 80)
      : 'Agente';
  const roleTitle =
    typeof body.roleTitle === 'string' ? body.roleTitle.trim().slice(0, 120) : undefined;
  const departmentName =
    typeof body.departmentName === 'string'
      ? body.departmentName.trim().slice(0, 80)
      : undefined;
  const soulMarkdown =
    typeof body.soulMarkdown === 'string'
      ? body.soulMarkdown.slice(0, 2400)
      : undefined;
  const contextSummary =
    typeof body.contextSummary === 'string'
      ? body.contextSummary.slice(0, 1200)
      : undefined;

  const history = sanitizeChatHistory(body.history, 10);
  const systemPrompt = buildAgentSystemPrompt({
    displayName,
    title: roleTitle,
    departmentName,
    soulMarkdown,
    contextSummary,
  });

  const messages: FreeLlmChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...history,
    { role: 'user', content: rawPrompt },
  ];

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  try {
    const upstream = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.4,
        max_tokens: 700,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });

    const routedVia =
      upstream.headers.get('x-routed-via') ??
      upstream.headers.get('x-provider') ??
      null;

    if (!upstream.ok) {
      if (upstream.status === 401 || upstream.status === 403) {
        return NextResponse.json(
          {
            ok: false,
            configured: false,
            error:
              'FreeLLMAPI rechazó la autenticación (401/403). Verifica FREELLMAPI_API_KEY en las variables de entorno del servidor.',
          },
          { status: 502 },
        );
      }
      if (upstream.status === 429) {
        return NextResponse.json(
          {
            ok: false,
            configured: true,
            error:
              'FreeLLMAPI alcanzó temporalmente el límite de peticiones de sus proveedores gratuitos. Intenta de nuevo en unos segundos.',
          },
          { status: 429 },
        );
      }
      return NextResponse.json(
        {
          ok: false,
          configured: config.configured,
          error: `FreeLLMAPI respondió con estado ${upstream.status}. Revisa que tu gateway y los proveedores gratuitos estén activos.`,
        },
        { status: 502 },
      );
    }

    const payload: unknown = await upstream.json();
    const reply = extractChatCompletionText(payload);

    if (!reply) {
      return NextResponse.json(
        {
          ok: false,
          configured: true,
          error: 'FreeLLMAPI respondió sin texto utilizable.',
        },
        { status: 502 },
      );
    }

    const resolvedModel =
      payload &&
      typeof payload === 'object' &&
      typeof (payload as { model?: unknown }).model === 'string'
        ? ((payload as { model: string }).model)
        : model;

    return NextResponse.json({
      ok: true,
      reply,
      model: resolvedModel,
      routedVia,
    });
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError');
    const message = isAbort
      ? 'FreeLLMAPI tardó demasiado en responder. Intenta nuevamente.'
      : config.configured
        ? 'No se pudo conectar con tu servidor de FreeLLMAPI. Verifica que el gateway esté encendido y accesible desde FREELLMAPI_BASE_URL.'
        : 'FreeLLMAPI todavía no está configurado en el servidor. Define FREELLMAPI_BASE_URL (ej. http://localhost:3001/v1 o la URL de tu gateway), FREELLMAPI_API_KEY y FREELLMAPI_MODEL=auto en las variables de entorno.';

    return NextResponse.json(
      {
        ok: false,
        configured: config.configured,
        error: message,
      },
      { status: 503 },
    );
  }
}
