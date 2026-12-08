import fs from 'node:fs';
import path from 'node:path';
import type { AgentRole, MeetingMinutes, MeetingSession } from '../shared/index';
import type { SimulationEngine } from '../shared/engine/simulation-engine';

function loadSoul(agentId: AgentRole): string {
  const folder = agentId.replace(/_/g, '-');
  const soulPath = path.join(process.cwd(), 'agents', folder, 'SOUL.md');
  try {
    if (fs.existsSync(soulPath)) {
      return fs.readFileSync(soulPath, 'utf8').slice(0, 1200);
    }
  } catch {
    // Non-fatal
  }
  return '';
}

async function askOllama(
  system: string,
  user: string,
): Promise<string | null> {
  const baseUrl = (
    process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434'
  ).replace(/\/+$/, '');
  const model = process.env.OLLAMA_MODEL || 'deepseek-coder-v2:16b';

  try {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { message?: { content?: string } };
    return data.message?.content?.trim() || null;
  } catch {
    return null;
  }
}

export async function runRealMeetingDebate(
  engine: SimulationEngine,
  meeting: MeetingSession,
): Promise<void> {
  const transcript: Array<{ speakerId: AgentRole; name: string; text: string }> =
    [];

  try {
    const participants = meeting.participantIds;

    // 2 rounds: Round 1 = concrete proposals, Round 2 = refutation / debate / agreements
    for (let round = 1; round <= 2; round++) {
      for (const speakerId of participants) {
        const soul = loadSoul(speakerId);
        const historyText =
          transcript.length > 0
            ? transcript
                .map((t) => `- ${t.name} (${t.speakerId}): ${t.text}`)
                .join('\n')
            : '(Nadie ha hablado todavía)';

        const roundInstruction =
          round === 1
            ? `Ronda 1 (Propuesta): Propón 1 idea concreta y accionable sobre "${meeting.topic}" desde tu rol. Si alguien ya habló, reacciona brevemente a su punto.`
            : `Ronda 2 (Debate y Refutación): Lee lo que dijeron tus colegas. Cuestiona o refuta con argumentos al menos un punto débil, riesgo o costo de una propuesta anterior, y propón un ajuste o acuerdo concreto.`;

        const system = [
          `Eres "${speakerId}" en una reunión de trabajo real en LegoAgent Corp.`,
          `Hablas en español, de forma directa, profesional y concisa (máximo 3-4 líneas).`,
          `No uses JSON ni saludos largos. Ve directo al argumento.`,
          soul ? `\nTu identidad:\n${soul}` : '',
        ]
          .filter(Boolean)
          .join('\n');

        const user = [
          `Tema de la reunión: "${meeting.topic}"`,
          `\nLo que se ha dicho hasta ahora:\n${historyText}`,
          `\n${roundInstruction}`,
        ].join('\n');

        const reply = await askOllama(system, user);
        if (!reply) {
          // Ollama unreachable or failed -> fall back cleanly
          engine.completeMeetingWithFallback(meeting.id);
          return;
        }

        transcript.push({ speakerId, name: speakerId, text: reply });
        engine.appendMeetingTurn(meeting.id, speakerId, reply);
      }
    }

    // Generate structured minutes from the real debate transcript
    const fullTranscript = transcript
      .map((t) => `${t.speakerId}: ${t.text}`)
      .join('\n');

    const minutesRaw = await askOllama(
      `Eres el secretario ejecutivo de LegoAgent Corp. Responde ÚNICAMENTE con un JSON válido (sin markdown ni texto extra) con esta estructura:
{"decisions":["..."],"actionItems":[{"ownerId":"...","description":"..."}],"risks":["..."]}`,
      `Tema: "${meeting.topic}"\nParticipantes válidos para ownerId: ${participants.join(', ')}\n\nTranscripción del debate:\n${fullTranscript}\n\nGenera 2-3 decisiones concretas, 1 actionItem por cada participante relevante usando su ownerId exacto, y 2 riesgos reales discutidos.`,
    );

    let parsedMinutes: MeetingMinutes | null = null;
    if (minutesRaw) {
      try {
        const jsonMatch = minutesRaw.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const obj = JSON.parse(jsonMatch[0]) as Partial<MeetingMinutes>;
          if (
            Array.isArray(obj.decisions) &&
            Array.isArray(obj.actionItems) &&
            Array.isArray(obj.risks)
          ) {
            parsedMinutes = {
              decisions: obj.decisions.map(String).slice(0, 4),
              actionItems: obj.actionItems
                .filter(
                  (a) =>
                    a &&
                    typeof a.description === 'string' &&
                    participants.includes(a.ownerId as AgentRole),
                )
                .map((a) => ({
                  ownerId: a.ownerId as AgentRole,
                  description: String(a.description),
                })),
              risks: obj.risks.map(String).slice(0, 4),
              generatedAt: Date.now(),
            };
          }
        }
      } catch {
        parsedMinutes = null;
      }
    }

    if (parsedMinutes && parsedMinutes.actionItems.length > 0) {
      engine.completeMeetingWithMinutes(meeting.id, parsedMinutes);
    } else {
      engine.completeMeetingWithFallback(meeting.id);
    }
  } catch {
    engine.completeMeetingWithFallback(meeting.id);
  }
}
