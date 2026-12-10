import { describe, expect, it } from 'vitest';
import {
  extractCeoPlan,
  readLocalFileResult,
  shouldAdvanceBuildTask,
} from '@shared/workspace/ceo-plan';

const FENCED = `
Como AI CEO preparé el plan.

\`\`\`json
{
  "summary": "Landing con visor 3D",
  "projectPath": "C:\\\\proyectos\\\\demo",
  "tasks": [
    {
      "title": "Wireframe",
      "description": "Estructura de la landing",
      "assigneeId": "product_manager",
      "priority": "critical"
    }
  ]
}
\`\`\`

No implementé el código.
`;

describe('plan del CEO en el chat', () => {
  it('lee el JSON aunque esté dentro de un bloque markdown', () => {
    const plan = extractCeoPlan(FENCED);
    expect(plan?.summary).toBe('Landing con visor 3D');
    expect(plan?.tasks).toHaveLength(1);
    expect(plan?.tasks[0]?.assigneeId).toBe('product_manager');
  });

  it('no cierra una tarea de construcción si el modelo solo escribió un relato', () => {
    expect(
      shouldAdvanceBuildTask({
        column: 'IN_PROGRESS',
        filesTouched: 0,
        planIngested: false,
      }),
    ).toBe(false);
    expect(
      shouldAdvanceBuildTask({
        column: 'IN_PROGRESS',
        filesTouched: 0,
        planIngested: true,
      }),
    ).toBe(true);
    expect(readLocalFileResult('Listo\n[resultado-local escritos=0 borrados=0]')).toEqual({
      written: 0,
      deleted: 0,
    });
  });
});
