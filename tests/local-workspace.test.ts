import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyWorkspaceActions, inspectWorkspace } from '@/lib/local-workspace';

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('carpeta local', () => {
  it('escribe y borra dentro de la carpeta y rechaza la raíz del disco', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'legoagent-'));
    created.push(root);
    fs.writeFileSync(path.join(root, 'viejo.md'), 'adios', 'utf8');

    const inspected = inspectWorkspace(root);
    expect(inspected.ok).toBe(true);

    const applied = applyWorkspaceActions(root, 'documents', [
      { op: 'write', relativePath: 'docs/nota.md', content: 'hola' },
      { op: 'delete', relativePath: 'viejo.md' },
      { op: 'delete', relativePath: 'src/app.ts' },
    ]);

    expect(applied.written).toEqual(['docs/nota.md']);
    expect(applied.deleted).toEqual(['viejo.md']);
    expect(applied.skipped[0]?.path).toBe('src/app.ts');
    expect(fs.readFileSync(path.join(root, 'docs', 'nota.md'), 'utf8')).toBe('hola');
    expect(fs.existsSync(path.join(root, 'viejo.md'))).toBe(false);
    expect(inspectWorkspace(path.parse(root).root).ok).toBe(false);
  });
});
