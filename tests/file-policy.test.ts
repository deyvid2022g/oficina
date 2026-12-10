import { describe, expect, it } from 'vitest';
import {
  explainFileDenial,
  laneForAgent,
  parseWorkspaceActions,
} from '@shared/workspace/file-policy';

describe('normas de archivos por rol', () => {
  it('deja programar al developer y le niega secretos', () => {
    expect(laneForAgent('developer', 'engineering')).toBe('engineering');
    expect(explainFileDenial('engineering', 'write', 'src/app.ts')).toBeNull();
    expect(explainFileDenial('engineering', 'delete', '.env.local')).toMatch(/protegida/);
    expect(explainFileDenial('engineering', 'write', '../fuera.txt')).toMatch(/inválida/);
  });

  it('limita al copywriter a textos y al CEO a informes', () => {
    expect(laneForAgent('copywriter', 'marketing')).toBe('documents');
    expect(explainFileDenial('documents', 'write', 'marketing/landing.md')).toBeNull();
    expect(explainFileDenial('documents', 'delete', 'src/app.ts')).toMatch(/código/);
    expect(laneForAgent('ai_ceo', 'executive')).toBe('oversight');
    expect(explainFileDenial('oversight', 'write', '.legoagent/plan.md')).toBeNull();
    expect(explainFileDenial('oversight', 'delete', 'src/app.ts')).toMatch(/\.legoagent/);
  });

  it('lee bloques de escritura y borrado', () => {
    const actions = parseWorkspaceActions(
      'Listo.\n===FILE: docs/nota.md===\nHola\n===END_FILE===\n===DELETE: docs/viejo.md===',
    );
    expect(actions).toEqual([
      { op: 'write', relativePath: 'docs/nota.md', content: 'Hola\n' },
      { op: 'delete', relativePath: 'docs/viejo.md' },
    ]);
  });
});
