import fs from 'node:fs';
import path from 'node:path';
import {
  explainFileDenial,
  normalizeRelativePath,
  type ParsedFileAction,
  type WorkspaceLane,
} from '@shared/workspace/file-policy';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'coverage',
  '.legoagent',
]);

const SYSTEM_TOP_LEVEL = new Set([
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
  '$recycle.bin',
]);

export interface WorkspaceInspection {
  ok: true;
  root: string;
  entries: string[];
}

export interface WorkspaceInspectionError {
  ok: false;
  error: string;
}

export interface AppliedWorkspaceChange {
  written: string[];
  deleted: string[];
  skipped: Array<{ path: string; reason: string }>;
}

function unsafeRootReason(resolved: string): string | null {
  const parsed = path.parse(resolved);
  if (parsed.root === resolved) {
    return 'Elige una carpeta del proyecto, no la raíz del disco.';
  }
  const relative = resolved.slice(parsed.root.length);
  const parts = relative.split(/[\\/]/).filter(Boolean);
  const top = (parts[0] ?? '').toLowerCase();
  if (SYSTEM_TOP_LEVEL.has(top) && parts.length <= 2) {
    return 'Esa carpeta del sistema no se puede usar como proyecto de la empresa.';
  }
  return null;
}

export function inspectWorkspace(
  rawPath: string,
): WorkspaceInspection | WorkspaceInspectionError {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { ok: false, error: 'Indica la carpeta donde va a trabajar la empresa.' };
  }
  if (!path.isAbsolute(trimmed)) {
    return {
      ok: false,
      error: 'Usa una ruta absoluta de Windows, por ejemplo C:\\proyectos\\mi-app.',
    };
  }
  const root = path.resolve(trimmed);
  const blocked = unsafeRootReason(root);
  if (blocked) return { ok: false, error: blocked };
  if (!fs.existsSync(root)) {
    return { ok: false, error: 'Esa carpeta no existe en este equipo.' };
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(root);
  } catch {
    return { ok: false, error: 'No se pudo leer esa carpeta.' };
  }
  if (!stat.isDirectory()) {
    return {
      ok: false,
      error: 'Tiene que ser una carpeta. Si elegiste un archivo, usa la carpeta que lo contiene.',
    };
  }
  return { ok: true, root, entries: listWorkspaceEntries(root) };
}

export function listWorkspaceEntries(root: string, limit = 50): string[] {
  const found: string[] = [];

  const walk = (dir: string, depth: number) => {
    if (found.length >= limit || depth > 2) return;
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (found.length >= limit) return;
      if (SKIP_DIRS.has(name)) continue;
      const abs = path.join(dir, name);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(abs);
      } catch {
        continue;
      }
      const rel = path.relative(root, abs).replace(/\\/g, '/');
      if (stat.isDirectory()) {
        found.push(`${rel}/`);
        walk(abs, depth + 1);
      } else {
        found.push(rel);
      }
    }
  };

  walk(root, 0);
  return found;
}

export function resolveWorkspaceFile(root: string, relativePath: string): string | null {
  const rel = normalizeRelativePath(relativePath);
  if (!rel) return null;
  const rootResolved = path.resolve(root);
  const target = path.resolve(rootResolved, ...rel.split('/'));
  const prefix = rootResolved.endsWith(path.sep)
    ? rootResolved
    : rootResolved + path.sep;
  if (!target.startsWith(prefix)) return null;
  return target;
}

export function readWorkspaceContext(root: string, maxChars = 6000): string {
  const chunks: string[] = [];
  let used = 0;
  const sources = [
    { name: path.join('.legoagent', 'plan.md'), limit: 2800 },
    { name: 'README.md', limit: 800 },
    { name: 'readme.md', limit: 800 },
    { name: 'package.json', limit: 800 },
  ];
  for (const source of sources) {
    const abs = path.join(root, source.name);
    if (!fs.existsSync(abs)) continue;
    try {
      const text = fs.readFileSync(abs, 'utf8').slice(0, source.limit);
      const block = `--- ${source.name.replace(/\\/g, '/')} ---\n${text}`;
      if (used + block.length > maxChars) break;
      chunks.push(block);
      used += block.length;
    } catch {
      // Un archivo ilegible no impide el resto del contexto.
    }
  }
  return chunks.join('\n\n');
}

export function applyWorkspaceActions(
  root: string,
  lane: WorkspaceLane,
  actions: ParsedFileAction[],
): AppliedWorkspaceChange {
  const written: string[] = [];
  const deleted: string[] = [];
  const skipped: Array<{ path: string; reason: string }> = [];

  for (const action of actions) {
    const denial = explainFileDenial(lane, action.op, action.relativePath);
    if (denial) {
      skipped.push({ path: action.relativePath, reason: denial });
      continue;
    }
    const target = resolveWorkspaceFile(root, action.relativePath);
    if (!target) {
      skipped.push({ path: action.relativePath, reason: 'Ruta fuera de la carpeta.' });
      continue;
    }
    try {
      if (action.op === 'delete') {
        if (!fs.existsSync(target)) {
          skipped.push({ path: action.relativePath, reason: 'El archivo no existe.' });
          continue;
        }
        const stat = fs.statSync(target);
        if (!stat.isFile()) {
          skipped.push({
            path: action.relativePath,
            reason: 'Solo se borran archivos, no carpetas.',
          });
          continue;
        }
        fs.unlinkSync(target);
        deleted.push(action.relativePath);
        continue;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, action.content ?? '', 'utf8');
      written.push(action.relativePath);
    } catch (err) {
      skipped.push({
        path: action.relativePath,
        reason: err instanceof Error ? err.message : 'No se pudo aplicar el cambio.',
      });
    }
  }

  return { written, deleted, skipped };
}
