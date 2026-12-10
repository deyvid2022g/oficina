export interface ExtractedCeoTask {
  title: string;
  description: string;
  assigneeId?: string;
  priority?: string;
}

export interface ExtractedCeoPlan {
  summary?: string;
  projectPath?: string;
  tasks: ExtractedCeoTask[];
}

function asTask(value: unknown): ExtractedCeoTask | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const title = typeof record.title === 'string' ? record.title.trim() : '';
  const description =
    typeof record.description === 'string' ? record.description.trim() : '';
  if (!title || !description) return null;
  return {
    title,
    description,
    assigneeId: typeof record.assigneeId === 'string' ? record.assigneeId : undefined,
    priority: typeof record.priority === 'string' ? record.priority : undefined,
  };
}

function parsePlan(raw: string): ExtractedCeoPlan | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!Array.isArray(parsed.tasks)) return null;
    const tasks = parsed.tasks
      .map(asTask)
      .filter((task): task is ExtractedCeoTask => task !== null);
    if (tasks.length === 0) return null;
    return {
      summary: typeof parsed.summary === 'string' ? parsed.summary : undefined,
      projectPath: typeof parsed.projectPath === 'string' ? parsed.projectPath : undefined,
      tasks,
    };
  } catch {
    return null;
  }
}

/** Saca el plan del CEO aunque venga dentro de un bloque ```json o rodeado de texto. */
export function extractCeoPlan(text: string): ExtractedCeoPlan | null {
  const fences = text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi);
  for (const fence of fences) {
    const plan = parsePlan((fence[1] ?? '').trim());
    if (plan) return plan;
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return parsePlan(text.slice(start, end + 1));
  }
  return null;
}

export function formatLocalFileResult(written: number, deleted: number): string {
  return `[resultado-local escritos=${written} borrados=${deleted}]`;
}

export function readLocalFileResult(
  summary: string,
): { written: number; deleted: number } | null {
  const match = summary.match(/\[resultado-local escritos=(\d+) borrados=(\d+)\]/);
  if (!match) return null;
  return { written: Number(match[1]), deleted: Number(match[2]) };
}

/**
 * Una tarea de construcción solo avanza si la carpeta cambió o el CEO dejó un plan real.
 * Una revisión (seguridad, QA, docs) puede cerrarse con el veredicto.
 * Si no hay marca de archivos, se asume un CLI externo que edita por su cuenta.
 */
export function shouldAdvanceBuildTask(input: {
  column: string;
  filesTouched: number | null;
  planIngested: boolean;
}): boolean {
  if (input.column !== 'TODO' && input.column !== 'IN_PROGRESS') return true;
  if (input.planIngested) return true;
  if (input.filesTouched === null) return true;
  return input.filesTouched > 0;
}
