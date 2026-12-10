import type { ExtractedCeoPlan, ExtractedCeoTask } from './ceo-plan';

/** Orden real de una entrega: primero se ve, luego se programa, después se revisa. */
export const DELIVERY_CHAIN = [
  'designer',
  'developer',
  'security_auditor',
  'qa_engineer',
] as const;

export type DeliveryRole = (typeof DELIVERY_CHAIN)[number];

const DEFAULT_TITLE: Record<DeliveryRole, string> = {
  designer: 'Maquetar la página',
  developer: 'Programar la página',
  security_auditor: 'Revisar la página',
  qa_engineer: 'Probar la página',
};

const FILE_CONTRACT: Record<DeliveryRole, string> = {
  designer:
    'Crea ahora index.html y styles.css. La página se abre en el navegador, se lee bien en el móvil y se ve terminada: jerarquía, color, tipografía y las secciones del plan. Usa textos reales, no lorem ipsum. No escribas otro informe.',
  developer:
    'Lee index.html y styles.css. Crea script.js y conecta la acción principal (botón o formulario) sin deshacer el diseño. Si la maqueta no existe, créala tú también. El formulario no puede depender de un servidor: al enviarlo, confirma en la propia página.',
  security_auditor:
    'Lee index.html, styles.css y script.js. Escribe solo .legoagent/seguridad.md. La primera línea es exactamente "veredicto: SI" o "veredicto: NO". Después, hallazgos reales de esos archivos y cómo corregirlos. No inventes una auditoría de infraestructura.',
  qa_engineer:
    'Lee index.html, styles.css y script.js. Escribe solo .legoagent/qa.md. La primera línea es exactamente "veredicto: SI" o "veredicto: NO". Comprueba estructura, vista móvil y la acción principal. No reemplaces la página.',
};

const ROLE_ALIASES: Record<string, DeliveryRole> = {
  designer: 'designer',
  diseñador: 'designer',
  disenador: 'designer',
  developer: 'developer',
  desarrollador: 'developer',
  dev: 'developer',
  security_auditor: 'security_auditor',
  'security auditor': 'security_auditor',
  seguridad: 'security_auditor',
  qa_engineer: 'qa_engineer',
  'qa engineer': 'qa_engineer',
  qa: 'qa_engineer',
};

function asDeliveryRole(value: string | undefined): DeliveryRole | null {
  if (!value) return null;
  const key = value.trim().toLowerCase().replace(/\s+/g, ' ');
  return ROLE_ALIASES[key] ?? ROLE_ALIASES[key.replace(/ /g, '_')] ?? null;
}

function isUsefulBrief(text: string): boolean {
  const clean = text.trim();
  if (clean.length < 80) return false;
  if (/index\.html|secci[oó]n|color|tipograf|formulario|m[oó]vil/i.test(clean)) {
    return true;
  }
  if (/roi|monetiz|arquitectura base|protocolo de seguridad|sin m[eé]tricas no/i.test(clean)) {
    return false;
  }
  return clean.length >= 120;
}

function defaultBrief(role: DeliveryRole, idea: string, summary: string): string {
  const base = `Pedido del fundador: "${idea}". Dirección del CEO: ${summary}.`;
  if (role === 'designer') {
    return `${base} Define las secciones, los textos y el aspecto visual, y déjalos construidos en la maqueta.`;
  }
  if (role === 'developer') {
    return `${base} Haz que la acción principal funcione sobre la maqueta del diseñador.`;
  }
  if (role === 'security_auditor') {
    return `${base} Revisa el HTML, el CSS y el JavaScript que ya están en la carpeta.`;
  }
  return `${base} Prueba que la página se pueda usar de verdad.`;
}

/**
 * Convierte lo que dijo el CEO en una cadena ejecutable.
 * Si el modelo solo escribió estrategia, igual quedan diseño, desarrollo, seguridad y QA.
 */
export function normalizeDeliveryPlan(
  idea: string,
  extracted: ExtractedCeoPlan | null,
): ExtractedCeoPlan {
  const cleanIdea = idea.trim();
  const summary =
    extracted?.summary?.trim() || `Página pedida por el fundador: ${cleanIdea}`;
  const fromCeo = new Map<DeliveryRole, ExtractedCeoTask>();
  for (const task of extracted?.tasks ?? []) {
    const role = asDeliveryRole(task.assigneeId);
    if (!role || fromCeo.has(role)) continue;
    fromCeo.set(role, task);
  }

  const tasks = DELIVERY_CHAIN.map((role) => {
    const ceoTask = fromCeo.get(role);
    const brief =
      ceoTask && isUsefulBrief(ceoTask.description)
        ? ceoTask.description.trim()
        : defaultBrief(role, cleanIdea, summary);
    return {
      title: ceoTask?.title?.trim() || DEFAULT_TITLE[role],
      description: `${brief}\n\n${FILE_CONTRACT[role]}`,
      assigneeId: role,
      priority: role === 'designer' || role === 'developer' ? 'critical' : 'high',
    };
  });

  return {
    summary,
    projectPath: extracted?.projectPath,
    tasks,
  };
}

export function buildCeoPlanningPrompt(idea: string): string {
  return [
    'El fundador ya aprobó este trabajo. No lo rechaces y no pidas métricas para empezar.',
    'Tu entrega es el plan de producción. No escribas la página: el sistema se lo pasa, en este orden, al diseñador, al developer, a seguridad y a QA.',
    '',
    `Pedido del fundador: "${idea.trim()}"`,
    '',
    'Escribe .legoagent/plan.md con lo que hace falta para que la página quede bien hecha:',
    '- para quién es y qué debe entender el visitante en los primeros segundos',
    '- secciones en orden, con los textos que hay que usar',
    '- dirección visual: colores, tipografía, tono y cómo se ve en el móvil',
    '- la acción principal (botón o formulario)',
    '- qué archivo entrega cada rol',
    '',
    'Además responde con este JSON, una tarea por rol y en este orden. assigneeId tiene que ser exactamente esos valores:',
    '```json',
    '{"summary":"qué se va a publicar","tasks":[',
    '{"title":"Maquetar la página","description":"brief visual y de contenido, concreto","assigneeId":"designer","priority":"critical"},',
    '{"title":"Programar la página","description":"qué debe funcionar sobre la maqueta","assigneeId":"developer","priority":"critical"},',
    '{"title":"Revisar la página","description":"qué tiene que mirar en los archivos reales","assigneeId":"security_auditor","priority":"high"},',
    '{"title":"Probar la página","description":"qué tiene que comprobar QA","assigneeId":"qa_engineer","priority":"high"}',
    ']}',
    '```',
    'Cada descripción es una orden ejecutable, no un objetivo de empresa.',
    'No conviertas el pedido en un sitio 3D, un estudio de ROI ni una auditoría de infraestructura, salvo que el fundador lo haya pedido.',
    'La página se abre con index.html.',
  ].join('\n');
}

export function buildStagePrompt(input: {
  role: DeliveryRole;
  idea: string;
  summary: string;
  description: string;
  reworkNote?: string;
  retry?: boolean;
}): string {
  const lines = [
    `Pedido del fundador: "${input.idea.trim()}"`,
    `Plan del CEO: ${input.summary}`,
    '',
    'Haz solo tu parte:',
    input.description.trim(),
  ];
  if (input.reworkNote?.trim()) {
    lines.push('', 'Corrección pedida por la revisión anterior:', input.reworkNote.trim());
  }
  if (input.retry) {
    lines.push(
      '',
      'La carpeta no cambió en el intento anterior. Escribe los archivos ahora. Sin un plan nuevo.',
    );
  }
  lines.push(
    '',
    'Cada archivo va en un bloque ===FILE: ruta=== contenido ===END_FILE===. No afirmes un archivo que no esté en un bloque.',
  );
  return lines.join('\n');
}

export function buildReworkPrompt(idea: string, summary: string, review: string): string {
  return [
    `Pedido del fundador: "${idea.trim()}"`,
    `Plan del CEO: ${summary}`,
    '',
    'Seguridad o QA devolvió la página. Corrige solo lo que señalan y conserva el diseño y los textos.',
    'Puedes editar index.html, styles.css y script.js.',
    '',
    review.trim().slice(0, 2000),
    '',
    'Cada archivo que cambies va en un bloque ===FILE===.',
  ].join('\n');
}

export function buildCeoClosePrompt(idea: string, summary: string): string {
  return [
    'La cadena ya trabajó el pedido. Cierra con un reporte de lo que quedó en la carpeta.',
    `Pedido del fundador: "${idea.trim()}"`,
    `Plan: ${summary}`,
    '',
    'Escribe solo .legoagent/REPORTE_EJECUTIVO_001.md con: qué página quedó, cómo abrirla (index.html) y qué dijeron seguridad y QA.',
    'Si index.html existe, no rechaces el trabajo por falta de métricas y no pidas otro blueprint.',
  ].join('\n');
}

export function isBuildRole(role: string): boolean {
  return role === 'designer' || role === 'developer';
}

export function reviewSaysNo(summary: string): boolean {
  return /veredicto\s*:\s*no\b/i.test(summary);
}
