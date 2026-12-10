import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import type { AgentRole, RunnerProvider, RunnerStatus } from '../shared/index';
import { AGENT_PROFILES } from '../shared/config/org-chart';
import { formatLocalFileResult } from '../shared/workspace/ceo-plan';
import {
  laneForAgent,
  laneRuleText,
  parseWorkspaceActions,
  stripWorkspaceActions,
} from '../shared/workspace/file-policy';
import { applyWorkspaceActions, inspectWorkspace } from '../src/lib/local-workspace';
import type { BridgeConfig } from './config';
import {
  resolveWindowsExecutable,
  terminateProcessTree,
} from './process-utils';

export interface RunnerEventCallbacks {
  onStatus: (agentId: AgentRole, status: RunnerStatus, message: string) => void;
  onLog: (
    agentId: AgentRole,
    level: 'info' | 'warn' | 'error' | 'success',
    provider: RunnerProvider,
    message: string,
  ) => void;
  onComplete?: (agentId: AgentRole, ok: boolean, summary: string) => void;
}

export type ModelTier = 'flash_lite' | 'flash' | 'pro';

/**
 * Routes each agent role to the most cost-effective Antigravity model tier
 * to minimize token consumption while preserving quality on strategic roles.
 */
export function selectOptimalModelTier(agentId: AgentRole): ModelTier {
  if (agentId === 'ai_ceo' || agentId === 'tech_lead') {
    return 'pro';
  }
  if (
    agentId === 'doc_engineer' ||
    agentId === 'copywriter' ||
    agentId === 'release_manager' ||
    agentId === 'content_strategist'
  ) {
    return 'flash_lite';
  }
  return 'flash';
}

export class LocalCliRunner {
  private activeChildren = new Map<AgentRole, ChildProcess>();
  private activePolls = new Map<AgentRole, ReturnType<typeof setInterval>>();
  private recentDispatchCache = new Map<string, number>();
  private chatHistory = new Map<
    AgentRole,
    Array<{ role: 'user' | 'assistant'; content: string }>
  >();
  private readonly maxConcurrentRealAgents = Number(
    process.env.MAX_CONCURRENT_AGENTS || 4,
  );
  private readonly dedupeWindowMs = 60_000;

  constructor(
    private readonly config: BridgeConfig,
    private readonly callbacks: RunnerEventCallbacks,
  ) {}

  private async dispatchViaAntigravityService(
    agentId: AgentRole,
    prompt: string,
    workspaceCwd: string,
  ): Promise<boolean> {
    const lsAddress = process.env.ANTIGRAVITY_LS_ADDRESS;
    const csrfToken = process.env.ANTIGRAVITY_CSRF_TOKEN;
    const projectId = process.env.ANTIGRAVITY_PROJECT_ID;

    if (!lsAddress || !csrfToken) {
      return false;
    }

    // Skip spawning a heavy Antigravity conversation for trivial greetings (e.g. "hola")
    const normalized = prompt.trim().toLowerCase();
    if (
      normalized.length <= 14 &&
      /^(hola|buenas|hey|hi|ok|gracias|listo|saludos)[!.\s?]*$/.test(normalized)
    ) {
      this.callbacks.onStatus(agentId, 'idle', 'Listo para recibir instrucciones.');
      return true;
    }

    // 1. Token guard: deduplicate identical prompts within 60s
    const cacheKey = `${agentId}::${workspaceCwd}::${prompt.trim().toLowerCase()}`;
    const lastSent = this.recentDispatchCache.get(cacheKey);
    if (lastSent && Date.now() - lastSent < this.dedupeWindowMs) {
      this.callbacks.onLog(
        agentId,
        'warn',
        'antigravity',
        'Ahorro de tokens: orden idéntica ya enviada hace menos de 60s (evitado duplicado).',
      );
      return true;
    }

    // 2. Token guard: cap concurrent active Antigravity agents to protect quota
    if (this.activePolls.size >= this.maxConcurrentRealAgents) {
      this.callbacks.onStatus(
        agentId,
        'waiting_approval',
        `En cola por límite de ahorro (${this.maxConcurrentRealAgents} agentes simultáneos).`,
      );
      this.callbacks.onLog(
        agentId,
        'warn',
        'antigravity',
        `Límite de concurrencia alcanzado (${this.maxConcurrentRealAgents}). Espera a que termine un agente para ahorrar cuota.`,
      );
      return true;
    }

    const modelTier = selectOptimalModelTier(agentId);
    this.recentDispatchCache.set(cacheKey, Date.now());

    this.callbacks.onStatus(
      agentId,
      'working',
      `Antigravity (${modelTier}): ${prompt.slice(0, 64)}`,
    );
    this.callbacks.onLog(
      agentId,
      'info',
      'antigravity',
      `Modelo optimizado: ${modelTier} · Enviando prompt compacto a Antigravity (${lsAddress})...`,
    );

    // 3. Compact, zero-fluff prompt to minimize input & output tokens
    const fullPrompt = [
      `Rol: ${agentId} (LegoAgent Corp).`,
      `Workspace: ${workspaceCwd}`,
      `Tarea: ${prompt}`,
      `Regla de tokens: sé conciso, lee solo archivos necesarios y entrega evidencia breve.`,
    ].join('\n');

    const body: Record<string, unknown> = {
      title: `[LegoAgent · ${agentId}] ${prompt.slice(0, 52)}`,
      model: modelTier,
      tags: ['legoagent-corp', agentId, `tier:${modelTier}`],
      prompt: [{ text: fullPrompt }],
    };
    if (projectId) {
      body.projectId = projectId;
    }

    try {
      const res = await fetch(
        `http://${lsAddress}/product.v1.ConversationService/CreateConversation`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Connect-Protocol-Version': '1',
            'x-antigravity-csrf-token': csrfToken,
          },
          body: JSON.stringify(body),
        },
      );

      if (!res.ok) {
        const errText = await res.text();
        this.callbacks.onStatus(
          agentId,
          'error',
          `Antigravity respondió HTTP ${res.status}`,
        );
        this.callbacks.onLog(
          agentId,
          'error',
          'antigravity',
          `Error CreateConversation (${res.status}): ${errText.slice(0, 180)}`,
        );
        this.callbacks.onComplete?.(
          agentId,
          false,
          `Error HTTP ${res.status} en Antigravity`,
        );
        return true;
      }

      const data = (await res.json()) as {
        conversation?: { id?: string; state?: { summary?: string } };
      };
      const convId = data.conversation?.id;

      this.callbacks.onLog(
        agentId,
        'success',
        'antigravity',
        `Conversación real creada en Antigravity (ID: ${convId ?? 'N/A'}). Trabajando en vivo...`,
      );

      if (convId) {
        const poll = setInterval(async () => {
          try {
            const pollRes = await fetch(
              `http://${lsAddress}/product.v1.ConversationService/GetConversation`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Connect-Protocol-Version': '1',
                  'x-antigravity-csrf-token': csrfToken,
                },
                body: JSON.stringify({ conversationId: convId }),
              },
            );
            if (!pollRes.ok) return;
            const pollData = (await pollRes.json()) as {
              state?: { runState?: string; summary?: string };
              conversation?: { state?: { runState?: string; summary?: string } };
            };
            const stateObj = pollData.conversation?.state ?? pollData.state;
            const runState = stateObj?.runState;
            const summary = stateObj?.summary;

            if (runState === 'RUN_STATE_IDLE') {
              clearInterval(poll);
              this.activePolls.delete(agentId);

              // Auto-archive finished background conversation so the Antigravity sidebar stays clean
              void fetch(
                `http://${lsAddress}/product.v1.ConversationService/UpdateConversation`,
                {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Connect-Protocol-Version': '1',
                    'x-antigravity-csrf-token': csrfToken,
                  },
                  body: JSON.stringify({
                    conversationId: convId,
                    annotations: { archived: true },
                  }),
                },
              ).catch(() => {});

              this.callbacks.onStatus(
                agentId,
                'done',
                summary ? `Completado: ${summary}` : 'Tarea completada.',
              );
              this.callbacks.onLog(
                agentId,
                'success',
                'antigravity',
                summary || 'Tarea completada.',
              );
              this.callbacks.onComplete?.(
                agentId,
                true,
                summary || 'Tarea completada.',
              );
            }
          } catch {
            // Keep polling quietly on transient hiccups
          }
        }, 4000);

        this.activePolls.set(agentId, poll);
      }

      return true;
    } catch (err) {
      this.callbacks.onStatus(
        agentId,
        'error',
        `No se pudo contactar Antigravity local: ${err instanceof Error ? err.message : 'error'}`,
      );
      this.callbacks.onLog(
        agentId,
        'error',
        'antigravity',
        err instanceof Error ? err.message : 'Error conectando con Antigravity',
      );
      this.callbacks.onComplete?.(
        agentId,
        false,
        err instanceof Error ? err.message : 'Error conectando con Antigravity',
      );
      return true;
    }
  }

  private loadAgentSoul(agentId: AgentRole): string {
    const folder = agentId.replace(/_/g, '-');
    const soulPath = path.join(process.cwd(), 'agents', folder, 'SOUL.md');
    try {
      if (fs.existsSync(soulPath)) {
        return fs.readFileSync(soulPath, 'utf8').slice(0, 1800);
      }
    } catch {
      // Non-fatal if SOUL.md cannot be read
    }
    return '';
  }

  private async dispatchViaOllama(
    agentId: AgentRole,
    prompt: string,
    workspaceCwd: string,
  ): Promise<void> {
    const baseUrl = (
      process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434'
    ).replace(/\/+$/, '');
    const model = process.env.OLLAMA_MODEL || 'deepseek-coder-v2:16b';

    this.callbacks.onStatus(
      agentId,
      'working',
      `Ollama (${model} · $0): ${prompt.slice(0, 60)}`,
    );

    // Gather lightweight local project context without spending cloud tokens
    let projectContext = `Carpeta: ${workspaceCwd}`;
    try {
      if (fs.existsSync(workspaceCwd)) {
        const entries = fs.readdirSync(workspaceCwd).slice(0, 18).join(', ');
        projectContext += `\nArchivos raíz: ${entries}`;
        const pkgPath = path.join(workspaceCwd, 'package.json');
        if (fs.existsSync(pkgPath)) {
          const pkgRaw = fs.readFileSync(pkgPath, 'utf8').slice(0, 800);
          projectContext += `\npackage.json: ${pkgRaw}`;
        }
      }
    } catch {
      // Non-fatal if workspace cannot be listed
    }

    const soul = this.loadAgentSoul(agentId);
    const history = this.chatHistory.get(agentId) ?? [];
    const systemContent = [
      `Eres el agente "${agentId}" de LegoAgent Corp ("la oficina"). Estás conversando directamente con el Fundador.`,
      `Responde siempre en español, de forma directa, natural, concisa y accionable, manteniendo tu rol.`,
      `No des consejos genéricos ni inventes temas ajenos (como loterías, apuestas o trading) si no vienen al caso.`,
      `Si tu SOUL.md menciona formatos JSON de auditoría, úsalos solo para reportes formales, NO en una charla normal con el Fundador.`,
      soul ? `\n--- TU IDENTIDAD (SOUL.md) ---\n${soul}\n--- FIN SOUL.md ---` : '',
      `\n--- CONTEXTO DEL PROYECTO ---\n${projectContext}`,
      `Si necesitas CREAR o EDITAR archivos reales dentro de la carpeta del proyecto, incluye bloques exactos así:`,
      `===FILE: ruta/relativa/archivo.ext===`,
      `contenido completo del archivo`,
      `===END_FILE===`,
      `Si necesitas EJECUTAR un comando en consola PowerShell dentro del proyecto (ej. npm.cmd test, npm.cmd run typecheck, node script.js), incluye:`,
      `===CMD: comando_a_ejecutar===`,
      `Si necesitas BUSCAR información actual en internet (precios, librerías, clientes, noticias), incluye:`,
      `===WEB: consulta de búsqueda===`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          messages: [
            {
              role: 'system',
              content: systemContent,
            },
            ...history.slice(-12),
            {
              role: 'user',
              content: prompt,
            },
          ],
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        const msg = `Ollama respondió HTTP ${res.status}: ${errText.slice(0, 140)}`;
        this.callbacks.onStatus(agentId, 'error', msg);
        this.callbacks.onLog(agentId, 'error', 'ollama', msg);
        this.callbacks.onComplete?.(agentId, false, msg);
        return;
      }

      const data = (await res.json()) as {
        message?: { content?: string };
      };
      let reply =
        data.message?.content?.trim() ||
        'Ollama completó la respuesta sin contenido.';

      // Execute any ===WEB: ...=== search queries and feed real snippets back to Ollama
      const webRegex = /===WEB:\s*([^\r\n=]+)===/g;
      const webQueries: string[] = [];
      let webMatch: RegExpExecArray | null;
      while ((webMatch = webRegex.exec(reply)) !== null) {
        const q = webMatch[1]?.trim();
        if (q) webQueries.push(q);
      }

      if (webQueries.length > 0) {
        const webResults: string[] = [];
        for (const q of webQueries.slice(0, 2)) {
          try {
            const searchRes = await fetch(
              `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
              {
                headers: {
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
                },
              },
            );
            const html = await searchRes.text();
            const snippets = Array.from(
              html.matchAll(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g),
            )
              .slice(0, 4)
              .map((m) => (m[1] ?? '').replace(/<[^>]+>/g, '').trim())
              .filter(Boolean);
            webResults.push(
              snippets.length > 0
                ? `Resultados para "${q}":\n- ${snippets.join('\n- ')}`
                : `Sin resultados claros para "${q}".`,
            );
          } catch {
            webResults.push(`No se pudo consultar internet para "${q}".`);
          }
        }

        try {
          const followUp = await fetch(`${baseUrl}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model,
              stream: false,
              messages: [
                {
                  role: 'system',
                  content: `Eres el agente "${agentId}". Responde en español de forma concisa usando estos resultados reales de internet.`,
                },
                { role: 'user', content: prompt },
                {
                  role: 'user',
                  content: `Resultados web obtenidos:\n${webResults.join('\n\n')}`,
                },
              ],
            }),
          });
          if (followUp.ok) {
            const followData = (await followUp.json()) as {
              message?: { content?: string };
            };
            if (followData.message?.content?.trim()) {
              reply = followData.message.content.trim();
            }
          }
        } catch {
          // Keep original reply if follow-up fails
        }
      }

      // Persist conversation history for this agent (capped at 16 messages)
      const updatedHistory = [
        ...history,
        { role: 'user' as const, content: prompt },
        { role: 'assistant' as const, content: reply },
      ].slice(-16);
      this.chatHistory.set(agentId, updatedHistory);

      // Apply any ===FILE: ...=== blocks safely inside workspaceCwd
      const writtenFiles: string[] = [];
      const fileBlockRegex = /===FILE:\s*([^\r\n=]+)===\r?\n([\s\S]*?)===END_FILE===/g;
      const resolvedRoot = path.resolve(workspaceCwd);
      let match: RegExpExecArray | null;
      while ((match = fileBlockRegex.exec(reply)) !== null) {
        const relPath = match[1]?.trim();
        const fileBody = match[2] ?? '';
        if (!relPath) continue;
        const targetPath = path.resolve(resolvedRoot, relPath);
        // Security guard: strictly prevent writing outside workspaceCwd
        if (
          targetPath !== resolvedRoot &&
          targetPath.startsWith(resolvedRoot + path.sep)
        ) {
          fs.mkdirSync(path.dirname(targetPath), { recursive: true });
          fs.writeFileSync(targetPath, fileBody, 'utf8');
          writtenFiles.push(relPath);
        }
      }

      // Execute any ===CMD: ...=== blocks safely inside workspaceCwd
      const cmdOutputs: string[] = [];
      const cmdRegex = /===CMD:\s*([^\r\n=]+)===/g;
      let cmdMatch: RegExpExecArray | null;
      while ((cmdMatch = cmdRegex.exec(reply)) !== null) {
        const cmdLine = cmdMatch[1]?.trim();
        if (!cmdLine) continue;
        const output = await new Promise<string>((resolve) => {
          const child = spawn('powershell.exe', ['-NoProfile', '-Command', cmdLine], {
            cwd: resolvedRoot,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
          });
          let buf = '';
          const timer = setTimeout(() => {
            void terminateProcessTree(child);
            resolve(`$ ${cmdLine}\n[Timeout 25s] ${buf.slice(0, 400)}`);
          }, 25_000);
          child.stdout?.on('data', (c: Buffer) => {
            buf += c.toString('utf8');
          });
          child.stderr?.on('data', (c: Buffer) => {
            buf += c.toString('utf8');
          });
          child.on('close', (code) => {
            clearTimeout(timer);
            resolve(`$ ${cmdLine} (exit ${String(code)})\n${buf.trim().slice(0, 600)}`);
          });
          child.on('error', (e) => {
            clearTimeout(timer);
            resolve(`$ ${cmdLine} (error: ${e.message})`);
          });
        });
        cmdOutputs.push(output);
      }

      const cleanReply = reply
        .replace(fileBlockRegex, '')
        .replace(cmdRegex, '')
        .trim();
      const extras: string[] = [];
      if (writtenFiles.length > 0) {
        extras.push(`Archivos guardados en ${workspaceCwd}: ${writtenFiles.join(', ')}`);
      }
      if (cmdOutputs.length > 0) {
        extras.push(`Consola:\n${cmdOutputs.join('\n\n')}`);
      }
      const finalSummary = [
        extras.length > 0 ? `${cleanReply}\n\n${extras.join('\n\n')}` : cleanReply,
        formatLocalFileResult(writtenFiles.length, 0),
      ]
        .filter(Boolean)
        .join('\n\n');

      this.callbacks.onStatus(agentId, 'done', finalSummary.slice(0, 120));
      this.callbacks.onLog(agentId, 'success', 'ollama', finalSummary);
      this.callbacks.onComplete?.(agentId, true, finalSummary);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Error de conexión';
      const msg = `Ollama no responde en ${baseUrl} (${detail}). Verifica que Ollama esté abierto y hayas ejecutado: ollama pull ${model}`;
      this.callbacks.onStatus(agentId, 'error', msg);
      this.callbacks.onLog(agentId, 'error', 'ollama', msg);
      this.callbacks.onComplete?.(agentId, false, msg);
    }
  }

  private async dispatchViaFreeLlmApi(
    agentId: AgentRole,
    prompt: string,
    workspaceCwd: string = process.cwd(),
  ): Promise<void> {
    const rawBase = (
      this.config.freellmapiBaseUrl ||
      process.env.FREELLMAPI_BASE_URL ||
      'http://localhost:3001/v1'
    )
      .trim()
      .replace(/\/+$/, '');
    const apiKey = (
      this.config.freellmapiApiKey ||
      process.env.FREELLMAPI_API_KEY ||
      ''
    ).trim();
    const model = (
      this.config.freellmapiModel ||
      process.env.FREELLMAPI_MODEL ||
      'auto'
    ).trim();

    this.callbacks.onStatus(
      agentId,
      'working',
      `Consultando FreeLLMAPI (${model}): ${prompt.slice(0, 80)}`,
    );

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    try {
      const res = await fetch(`${rawBase}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content: [
                `Eres el agente ${agentId} en LegoAgent Corp. Responde en español, breve y concreto.`,
                laneRuleText(
                  laneForAgent(
                    agentId,
                    AGENT_PROFILES[agentId as keyof typeof AGENT_PROFILES]?.departmentId ??
                      'docs_ops',
                  ),
                ),
                'Si creas o editas un archivo usa ===FILE: ruta/relativa=== luego el contenido y ===END_FILE===.',
                'Si borras un archivo usa ===DELETE: ruta/relativa===.',
                'No afirmes carpetas ni archivos que no estén en esos bloques.',
              ].join('\n'),
            },
            { role: 'user', content: prompt },
          ],
          temperature: 0.4,
          max_tokens: 8000,
        }),
        signal: AbortSignal.timeout(120_000),
      });

      if (!res.ok) {
        const msg = `FreeLLMAPI respondió con estado ${res.status}. Verifica FREELLMAPI_BASE_URL y FREELLMAPI_API_KEY.`;
        this.callbacks.onStatus(agentId, 'error', msg);
        this.callbacks.onLog(agentId, 'error', 'freellmapi', msg);
        this.callbacks.onComplete?.(agentId, false, msg);
        return;
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const reply = data.choices?.[0]?.message?.content?.trim() || '';
      const profile = AGENT_PROFILES[agentId as keyof typeof AGENT_PROFILES];
      const lane = laneForAgent(agentId, profile?.departmentId ?? 'docs_ops');
      const inspected = inspectWorkspace(workspaceCwd);
      const applied = inspected.ok
        ? applyWorkspaceActions(inspected.root, lane, parseWorkspaceActions(reply))
        : { written: [], deleted: [], skipped: [] };
      const spoken = stripWorkspaceActions(reply);
      const short = spoken.length > 500 ? `${spoken.slice(0, 500)}…` : spoken;
      const marker = formatLocalFileResult(applied.written.length, applied.deleted.length);
      const fileNote = [
        applied.written.length > 0 ? `Escribió: ${applied.written.join(', ')}` : '',
        applied.deleted.length > 0 ? `Borró: ${applied.deleted.join(', ')}` : '',
        applied.skipped.length > 0
          ? `No aplicado: ${applied.skipped.map((item) => `${item.path} (${item.reason})`).join('; ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');
      const routedVia = res.headers.get('x-routed-via');
      const visible = [short, fileNote, marker, routedVia ? `[FreeLLMAPI · vía ${routedVia}]` : '']
        .filter(Boolean)
        .join('\n\n');
      const finalSummary = [reply, marker].filter(Boolean).join('\n\n');

      this.callbacks.onStatus(agentId, 'done', 'Completado vía FreeLLMAPI.');
      this.callbacks.onLog(agentId, 'success', 'freellmapi', visible || 'FreeLLMAPI completó la solicitud.');
      this.callbacks.onComplete?.(agentId, true, finalSummary);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Error de conexión';
      const msg = `FreeLLMAPI no responde (${detail}). Verifica que el gateway esté activo en FREELLMAPI_BASE_URL.`;
      this.callbacks.onStatus(agentId, 'error', msg);
      this.callbacks.onLog(agentId, 'error', 'freellmapi', msg);
      this.callbacks.onComplete?.(agentId, false, msg);
    }
  }

  public async dispatchTask(
    agentId: AgentRole,
    provider: Exclude<RunnerProvider, 'simulation'>,
    prompt: string,
    workspaceCwd: string = process.cwd(),
  ): Promise<void> {
    if (provider === 'freellmapi') {
      await this.stopAgent(agentId);
      await this.dispatchViaFreeLlmApi(agentId, prompt, workspaceCwd);
      return;
    }

    if (provider === 'ollama') {
      await this.stopAgent(agentId);
      await this.dispatchViaOllama(agentId, prompt, workspaceCwd);
      return;
    }

    if (provider === 'both') {
      await this.dispatchViaAntigravityService(agentId, prompt, workspaceCwd);
      await this.dispatchTask(agentId, 'cursor', prompt, workspaceCwd);
      return;
    }

    // Stop any previous running child or poll for this agent cleanly
    await this.stopAgent(agentId);

    // Real Antigravity ConversationService integration (native local HTTP+JSON)
    if (provider === 'antigravity') {
      const handled = await this.dispatchViaAntigravityService(
        agentId,
        prompt,
        workspaceCwd,
      );
      if (handled) {
        return;
      }
    }

    const binaryName = provider === 'cursor' ? 'cursor' : 'antigravity';
    const configuredPath =
      provider === 'cursor'
        ? this.config.cursorCliPath
        : this.config.antigravityCliPath;

    const resolved = resolveWindowsExecutable(binaryName, configuredPath);

    if (!resolved) {
      this.callbacks.onLog(
        agentId,
        'warn',
        provider,
        `${binaryName} no está en este equipo. Esta tarea sigue por FreeLLMAPI.`,
      );
      await this.dispatchViaFreeLlmApi(agentId, prompt, workspaceCwd);
      return;
    }

    this.callbacks.onStatus(
      agentId,
      'working',
      `Ejecutando en ${provider}: ${prompt.slice(0, 80)}`,
    );
    this.callbacks.onLog(
      agentId,
      'info',
      provider,
      `Iniciando proceso local (${resolved.command}) con windowsHide: true`,
    );

    // Write an up-to-date mission brief inside the target workspace so Cursor/Antigravity can act on it immediately
    try {
      const briefPath = path.join(workspaceCwd, '.legoagent-brief.md');
      const briefContent = [
        `# LegoAgent Corp — Orden Activa`,
        `- **Agente:** ${agentId}`,
        `- **Proveedor:** ${provider}`,
        `- **Fecha:** ${new Date().toISOString()}`,
        ``,
        `## Objetivo / Instrucción`,
        prompt,
      ].join('\n');
      fs.writeFileSync(briefPath, briefContent, 'utf8');
      this.callbacks.onLog(
        agentId,
        'info',
        provider,
        `Brief de misión guardado en ${briefPath}`,
      );
    } catch {
      // Non-fatal if workspace is read-only
    }

    const args =
      provider === 'cursor'
        ? [workspaceCwd]
        : ['--version'];

    const child = spawn(resolved.command, args, {
      cwd: workspaceCwd,
      windowsHide: true,
      shell: resolved.needsShell,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    this.activeChildren.set(agentId, child);

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim();
      if (text) {
        this.callbacks.onLog(agentId, 'info', provider, text);
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim();
      if (text) {
        this.callbacks.onLog(agentId, 'warn', provider, text);
      }
    });

    child.on('error', (err) => {
      this.activeChildren.delete(agentId);
      this.callbacks.onStatus(agentId, 'error', `Error CLI: ${err.message}`);
      this.callbacks.onLog(agentId, 'error', provider, err.message);
      this.callbacks.onComplete?.(agentId, false, `Error CLI: ${err.message}`);
    });

    child.on('close', (code) => {
      this.activeChildren.delete(agentId);
      if (code === 0) {
        this.callbacks.onStatus(
          agentId,
          'done',
          `Tarea completada en ${provider} (prompt registrado).`,
        );
        this.callbacks.onLog(
          agentId,
          'success',
          provider,
          `Proceso finalizado con código 0. Prompt: "${prompt}"`,
        );
        this.callbacks.onComplete?.(
          agentId,
          true,
          `Completado en ${provider} (código 0).`,
        );
      } else {
        this.callbacks.onStatus(
          agentId,
          'error',
          `Proceso ${provider} terminó con código ${String(code)}.`,
        );
        this.callbacks.onLog(
          agentId,
          'error',
          provider,
          `Salida con código ${String(code)}.`,
        );
        this.callbacks.onComplete?.(
          agentId,
          false,
          `Proceso ${provider} terminó con código ${String(code)}.`,
        );
      }
    });
  }

  public async stopAgent(agentId: AgentRole): Promise<void> {
    const poll = this.activePolls.get(agentId);
    if (poll) {
      clearInterval(poll);
      this.activePolls.delete(agentId);
    }
    const child = this.activeChildren.get(agentId);
    if (!child) return;
    this.activeChildren.delete(agentId);
    await terminateProcessTree(child);
  }

  public async stopAll(): Promise<void> {
    const ids = new Set<AgentRole>([
      ...this.activeChildren.keys(),
      ...this.activePolls.keys(),
    ]);
    await Promise.all(Array.from(ids).map((id) => this.stopAgent(id)));
  }
}
