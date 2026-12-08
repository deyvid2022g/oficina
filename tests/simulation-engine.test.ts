import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '@shared/engine/simulation-engine';
import type { ServerToClientMessage } from '@shared/types/ws-contract';

describe('Motor de Simulación Determinista', () => {
  it('produce resultados idénticos con la misma semilla (100% determinista)', () => {
    const engineA = new SimulationEngine({ seed: 1234 });
    const engineB = new SimulationEngine({ seed: 1234 });

    const eventsA: ServerToClientMessage[] = [];
    const eventsB: ServerToClientMessage[] = [];

    engineA.subscribe((ev) => eventsA.push(ev));
    engineB.subscribe((ev) => eventsB.push(ev));

    const snapA = engineA.step(12);
    const snapB = engineB.step(12);

    expect(snapA).toEqual(snapB);
    expect(eventsA).toEqual(eventsB);
  });

  it('ejecuta el flujo Kanban completo hasta DONE y celebra al finalizar', () => {
    const engine = new SimulationEngine({ seed: 7 });
    const initialTask = engine.createTask({
      title: 'Implementar módulo principal',
      description: 'Flujo completo de validación Kanban',
      assigneeId: 'developer',
      priority: 'high',
    });
    expect(initialTask.column).toBe('TODO');

    engine.moveTask(initialTask.id, 'IN_PROGRESS');
    expect(engine.getSnapshot().agents[initialTask.assigneeId]?.activityState).toBe('desk');

    engine.moveTask(initialTask.id, 'SECURITY_REVIEW');
    expect(engine.getSnapshot().activeA2AMessages.length).toBeGreaterThan(0);
    expect(engine.getSnapshot().agents.security_auditor?.activityState).toBe('a2a');

    engine.moveTask(initialTask.id, 'QA');
    expect(engine.getSnapshot().agents.qa_engineer?.activityState).toBe('review');

    engine.moveTask(initialTask.id, 'DOCS');
    expect(engine.getSnapshot().agents.doc_engineer?.activityState).toBe('desk');

    engine.moveTask(initialTask.id, 'DONE');
    const finalSnap = engine.getSnapshot();
    const updatedTask = finalSnap.tasks.find((t) => t.id === initialTask.id)!;
    expect(updatedTask.column).toBe('DONE');
    expect(finalSnap.agents[initialTask.assigneeId]?.animation).toBe('celebrate');
    expect(finalSnap.agents[initialTask.assigneeId]?.consumesTokens).toBe(false);
  });

  it('gestiona reuniones (2-4 agentes) por turnos y genera Minuta Automática', () => {
    const engine = new SimulationEngine({ seed: 99 });
    const meeting = engine.startMeeting(
      'Revisión de Seguridad del Puente Local',
      ['ai_ceo', 'tech_lead', 'developer', 'security_auditor'],
      'meeting_room_a',
    );

    expect(meeting.participantIds).toHaveLength(4);
    expect(engine.getSnapshot().agents.developer?.activityState).toBe('meeting');

    // Avanzar suficientes ticks para que lleguen a la sala y completen los 4 turnos + cierre
    const snap = engine.step(15);
    const finishedMeeting = snap.meetings.find((m) => m.id === meeting.id)!;

    expect(finishedMeeting.status).toBe('completed');
    expect(finishedMeeting.turns).toHaveLength(4);
    expect(finishedMeeting.minutes).not.toBeNull();
    expect(finishedMeeting.minutes!.decisions.length).toBeGreaterThan(0);
    expect(finishedMeeting.minutes!.actionItems).toHaveLength(4);
    expect(finishedMeeting.minutes!.risks.length).toBeGreaterThan(0);
  });

  it('soporta comandos de pausa, reanudación y rechazo desde Live Screen-Peeking', () => {
    const engine = new SimulationEngine({ seed: 55 });

    engine.handleClientMessage({
      type: 'agent.command',
      payload: { agentId: 'developer', command: 'pause' },
    });
    expect(engine.getSnapshot().agents.developer?.isPaused).toBe(true);
    expect(engine.getSnapshot().agents.developer?.runnerStatus).toBe('waiting_approval');

    engine.handleClientMessage({
      type: 'agent.command',
      payload: { agentId: 'developer', command: 'reject', prompt: 'Falta cubrir error de spawn' },
    });
    expect(engine.getSnapshot().agents.developer?.animation).toBe('error');

    engine.handleClientMessage({
      type: 'agent.command',
      payload: { agentId: 'developer', command: 'resume' },
    });
    expect(engine.getSnapshot().agents.developer?.isPaused).toBe(false);
  });
});
