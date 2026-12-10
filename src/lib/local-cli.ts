import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function whereExe(name: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'where.exe',
      [name],
      { windowsHide: true, timeout: 4000 },
      (err, stdout) => {
        if (err) {
          resolve(null);
          return;
        }
        const first = stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .find(Boolean);
        resolve(first ?? null);
      },
    );
  });
}

function runProcess(
  command: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      windowsHide: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const timer = setTimeout(() => {
      child.kill();
      resolve({
        code: null,
        output: `${output}\n[Tiempo agotado a los ${Math.round(timeoutMs / 1000)}s]`.trim(),
      });
    }, timeoutMs);
    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
      if (output.length > 8000) output = output.slice(-8000);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
      if (output.length > 8000) output = output.slice(-8000);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: null, output: err.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, output: output.trim() });
    });
  });
}

export function writeDispatchBrief(root: string, body: string): void {
  const dir = path.join(root, '.legoagent');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'order.md'), body.slice(0, 20_000), 'utf8');
}

const CLI_ORDER =
  'Lee .legoagent/order.md y trabaja en esta carpeta. Crea, edita o borra solo lo que ese rol permite. No toques .env, .git ni node_modules.';

export async function runCursorOnWorkspace(
  root: string,
  model: string,
): Promise<{ ok: boolean; summary: string }> {
  const configured = (process.env.CURSOR_CLI_PATH ?? '').trim();
  const agentBin = await whereExe('agent');
  const cursorBin = configured || (await whereExe('cursor'));
  const modelArgs = model.trim() ? ['--model', model.trim()] : [];

  if (agentBin) {
    const result = await runProcess(
      agentBin,
      ['-p', '--force', ...modelArgs, CLI_ORDER],
      root,
      90_000,
    );
    return {
      ok: result.code === 0,
      summary: result.output || 'Cursor terminó sin texto de salida.',
    };
  }

  if (cursorBin) {
    const result = await runProcess(
      cursorBin,
      ['agent', '-p', '--force', ...modelArgs, CLI_ORDER],
      root,
      90_000,
    );
    const missingAgent = /unknown|not found|no se reconoce|is not a|unrecognized/i.test(
      result.output,
    );
    if (result.code === 0 && !missingAgent) {
      return { ok: true, summary: result.output || 'Cursor aceptó la orden.' };
    }
    if (!missingAgent && result.output) {
      return { ok: false, summary: result.output.slice(0, 500) };
    }
  }

  return {
    ok: false,
    summary:
      'No encontré el CLI de Cursor (agent o cursor) en este equipo. Instálalo, o cambia a este personaje a FreeLLMAPI en Equipo: ese motor sí escribe en la carpeta desde aquí.',
  };
}

export async function runAntigravityOnWorkspace(
  agentId: string,
  model: string,
  prompt: string,
): Promise<{ ok: boolean; summary: string }> {
  const lsAddress = (process.env.ANTIGRAVITY_LS_ADDRESS ?? '').trim();
  const csrfToken = (process.env.ANTIGRAVITY_CSRF_TOKEN ?? '').trim();
  const projectId = (process.env.ANTIGRAVITY_PROJECT_ID ?? '').trim();
  const tier =
    model === 'flash_lite' || model === 'flash' || model === 'pro' ? model : 'flash';

  if (!lsAddress || !csrfToken) {
    return {
      ok: false,
      summary:
        'Antigravity no está configurado en este equipo (faltan ANTIGRAVITY_LS_ADDRESS y ANTIGRAVITY_CSRF_TOKEN). Puedes dejar a este personaje en Cursor o en FreeLLMAPI desde Equipo.',
    };
  }

  const body: Record<string, unknown> = {
    title: `[LegoAgent · ${agentId}] ${prompt.slice(0, 52)}`,
    model: tier,
    tags: ['legoagent-corp', agentId, `tier:${tier}`],
    prompt: [{ text: prompt.slice(0, 6000) }],
  };
  if (projectId) body.projectId = projectId;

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
        signal: AbortSignal.timeout(20_000),
      },
    );
    if (!res.ok) {
      const errText = await res.text();
      return {
        ok: false,
        summary: `Antigravity respondió HTTP ${res.status}: ${errText.slice(0, 180)}`,
      };
    }
    const data = (await res.json()) as { conversation?: { id?: string } };
    const convId = data.conversation?.id ?? 'sin id';
    return {
      ok: true,
      summary: `Antigravity (${tier}) abrió la conversación ${convId} sobre la carpeta de la empresa. Revisa el trabajo en Antigravity.`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'sin conexión';
    return {
      ok: false,
      summary: `No pude hablar con Antigravity en este equipo (${detail}).`,
    };
  }
}
