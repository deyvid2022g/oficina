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

  it('activa a los 12 agentes en paralelo con el escenario full_company_sprint', () => {
    const engine = new SimulationEngine({ seed: 101 });
    engine.triggerScenario('full_company_sprint');

    const snap = engine.getSnapshot();
    const allAgents = Object.values(snap.agents);
    expect(allAgents.length).toBeGreaterThanOrEqual(12);

    const activeWorkers = allAgents.filter((a) => a.consumesTokens);
    expect(activeWorkers.length).toBe(allAgents.length);
    expect(snap.activeDirective).not.toBeNull();
    expect(snap.activeDirective!.executionMode).toBe('parallel');
  });

  it('ejecuta revisión SI/NO con devolución de Seguridad al Developer y cierra solo al aprobar el AI CEO', () => {
    const engine = new SimulationEngine({ seed: 202 });
    const directive = engine.submitCeoIdea('Crear API de pagos segura con portal web');

    // El último paso obligatorio debe ser la aprobación ejecutiva final del AI CEO (nunca muere en Docs)
    const lastStep = directive.steps[directive.steps.length - 1]!;
    expect(lastStep.ownerId).toBe('ai_ceo');
    expect(lastStep.stage).toBe('ceo_approval');

    let sawReworkBounce = false;
    let sawParallelBuild = false;
    let sawCeoFinalApprovalInProgress = false;

    for (let i = 0; i < 120; i += 1) {
      const snap = engine.step(1);
      const d = snap.activeDirective;
      if (!d) break;

      const activeBuild = d.steps.filter(
        (s) => s.stage === 'build' && s.status === 'in_progress',
      );
      if (activeBuild.length >= 2) sawParallelBuild = true;

      const secStep = d.steps.find((s) => s.ownerId === 'security_auditor');
      if (secStep?.status === 'rework' && (secStep.reworkCount ?? 0) >= 1) {
        sawReworkBounce = true;
        // Mientras está devuelto, el flujo no debe haberse cerrado todavía
        expect(d.status).not.toBe('completed');
      }

      const finalStep = d.steps[d.steps.length - 1]!;
      if (finalStep.stage === 'ceo_approval' && finalStep.status === 'in_progress') {
        sawCeoFinalApprovalInProgress = true;
      }

      if (d.status === 'completed') break;
    }

    const finalSnap = engine.getSnapshot();
    expect(sawParallelBuild).toBe(true);
    expect(sawReworkBounce).toBe(true);
    expect(sawCeoFinalApprovalInProgress).toBe(true);
    expect(finalSnap.activeDirective?.status).toBe('completed');

    const finalCeoStep =
      finalSnap.activeDirective!.steps[finalSnap.activeDirective!.steps.length - 1]!;
    expect(finalCeoStep.ownerId).toBe('ai_ceo');
    expect(finalCeoStep.stage).toBe('ceo_approval');
    expect(finalCeoStep.status).toBe('completed');
    expect(finalCeoStep.reviewVerdict).toBe('approved');

    // La tarea del Kanban debe estar en DONE con todas las aprobaciones en verde y rework registrado en Seguridad
    const secStep = finalSnap.activeDirective!.steps.find(
      (s) => s.ownerId === 'security_auditor',
    )!;
    const secTask = finalSnap.tasks.find((t) => t.id === secStep.taskId)!;
    expect(secTask.column).toBe('DONE');
    expect(secTask.securityApproved).toBe(true);
    expect(secTask.qaPassed).toBe(true);
    expect(secTask.docsUpdated).toBe(true);
    expect(secTask.approvedByCeo).toBe(true);
    expect(secTask.reworkCount ?? 0).toBeGreaterThanOrEqual(1);
    expect(finalSnap.latestReport).not.toBeNull();
  });

  it('responde con acciones reales al chatear individualmente con cada agente', () => {
    const engine = new SimulationEngine({ seed: 303 });

    // 1. Conversación con Developer crea tarea real en Kanban y lo activa
    engine.handleClientMessage({
      type: 'agent.command',
      payload: {
        agentId: 'developer',
        command: 'send_prompt',
        prompt: 'Implementa validación estricta de sesiones OAuth',
      },
    });
    let snap = engine.getSnapshot();
    expect(snap.tasks.length).toBeGreaterThanOrEqual(1);
    expect(snap.agents.developer?.consumesTokens).toBe(true);
    expect(
      snap.recentLogs.filter((l) => l.agentId === 'developer').length,
    ).toBeGreaterThanOrEqual(2);

    // 2. Conversación con Security Auditor devolviendo tarea por fuga real
    const taskId = snap.tasks[0]!.id;
    engine.moveTask(taskId, 'SECURITY_REVIEW');
    engine.handleClientMessage({
      type: 'agent.command',
      payload: {
        agentId: 'security_auditor',
        command: 'send_prompt',
        prompt: 'Rechazar por fuga de token en cabecera',
        taskId,
      },
    });
    snap = engine.getSnapshot();
    const bouncedTask = snap.tasks.find((t) => t.id === taskId)!;
    expect(bouncedTask.column).toBe('IN_PROGRESS');
    expect(bouncedTask.securityApproved).toBe(false);
    expect((bouncedTask.reworkCount ?? 0)).toBeGreaterThanOrEqual(1);

    // 3. Conversación con AI CEO pidiendo activar a todo el equipo en paralelo
    engine.handleClientMessage({
      type: 'agent.command',
      payload: {
        agentId: 'ai_ceo',
        command: 'send_prompt',
        prompt: 'Pon a todos a trabajar en el nuevo lanzamiento',
      },
    });
    snap = engine.getSnapshot();
    const workingCount = Object.values(snap.agents).filter((a) => a.consumesTokens).length;
    expect(workingCount).toBe(Object.values(snap.agents).length);
  });

  it('nunca superpone visitantes simultáneos ante Security Auditor ni al rotar turnos', () => {
    const engine = new SimulationEngine({ seed: 404 });
    engine.triggerA2ADialogue('developer', 'security_auditor', 'Auditar PR #1');
    engine.triggerA2ADialogue('doc_engineer', 'security_auditor', 'Auditar Docs #11');

    let snap = engine.getSnapshot();
    const devPos = snap.agents.developer!.targetPosition;
    const docPos = snap.agents.doc_engineer!.targetPosition;
    expect(Math.hypot(devPos.x - docPos.x, devPos.z - docPos.z)).toBeGreaterThan(1.4);

    // Ahora Developer se retira y Release Manager llega mientras Doc Engineer sigue ahí: ¡jamás deben chocar!
    engine.handleClientMessage({
      type: 'agent.command',
      payload: { agentId: 'developer', command: 'approve' },
    });
    engine.triggerA2ADialogue('release_manager', 'security_auditor', 'Auditar Release #12');
    snap = engine.getSnapshot();
    const docAfter = snap.agents.doc_engineer!.targetPosition;
    const relPos = snap.agents.release_manager!.targetPosition;
    expect(Math.hypot(docAfter.x - relPos.x, docAfter.z - relPos.z)).toBeGreaterThan(1.4);
  });

  it('nunca deja a un agente solo en Sala de Juntas al hablar con el AI CEO y QA revisa de pie sin sentarse en el aire', () => {
    const engine = new SimulationEngine({ seed: 505 });

    // 1. Doc Engineer solicita aprobación final al AI CEO -> AMBOS van a Sala de Juntas A en sillas distintas
    engine.triggerA2ADialogue(
      'doc_engineer',
      'ai_ceo',
      'Documentación y release listos para aprobación final.',
    );
    let snap = engine.getSnapshot();
    const doc = snap.agents.doc_engineer!;
    const ceo = snap.agents.ai_ceo!;
    expect(doc.targetZoneId).toBe('meeting_room_a');
    expect(ceo.targetZoneId).toBe('meeting_room_a');
    expect(
      Math.hypot(
        doc.targetPosition.x - ceo.targetPosition.x,
        doc.targetPosition.z - ceo.targetPosition.z,
      ),
    ).toBeGreaterThan(2.0);

    // 2. Cuando expira el A2A (9 ticks), ninguno se queda varado solo en la sala de juntas
    snap = engine.step(10);
    expect(snap.agents.doc_engineer!.targetZoneId).not.toBe('meeting_room_a');
    expect(snap.agents.ai_ceo!.targetZoneId).not.toBe('meeting_room_a');

    // 3. QA Engineer revisando en el escritorio de Release Manager debe estar DE PIE (nunca sit_type en el aire)
    const relTask = engine.createTask({
      title: 'Checklist de despliegue',
      description: 'Validar empaquetado final',
      assigneeId: 'release_manager',
      priority: 'high',
    });
    engine.moveTask(relTask.id, 'QA');
    snap = engine.step(8);
    const qa = snap.agents.qa_engineer!;
    expect(qa.isSeated).toBe(false);
    expect(qa.animation).not.toBe('sit_type');
  });
});


