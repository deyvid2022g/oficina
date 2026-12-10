import { beforeEach, describe, expect, it } from 'vitest';
import { useOfficeStore } from '@/store/office-store';

describe('Zustand Office Store (Fase 2)', () => {
  beforeEach(() => {
    useOfficeStore.getState().resetSimulation(42);
    useOfficeStore.getState().selectAgent(null);
    useOfficeStore.getState().setActivePanel('office');
  });

  it('inicializa en modo simulación con los 12 agentes sentados en sus sillas (0 tokens)', () => {
    const state = useOfficeStore.getState();
    expect(state.bridgeStatus.mode).toBe('simulation');
    expect(Object.keys(state.agents)).toHaveLength(12);
    expect(state.agents.developer?.currentZoneId).toBe('dept_engineering');
    expect(state.agents.developer?.isSeated).toBe(true);
    expect(state.agents.developer?.consumesTokens).toBe(false);
  });

  it('envía una idea al Director (AI CEO) y ejecuta el plan ordenado paso a paso', () => {
    const store = useOfficeStore.getState();
    store.submitCeoIdea('Crear portal de clientes seguro');

    const afterSubmit = useOfficeStore.getState();
    expect(afterSubmit.activeDirective).not.toBeNull();
    expect(afterSubmit.activeDirective!.steps.length).toBeGreaterThanOrEqual(6);
    expect(afterSubmit.activeDirective!.steps[0]!.ownerId).toBe('ai_ceo');
    expect(afterSubmit.agents.ai_ceo?.activityState).toBe('desk');

    // Avanzar varios ticks para verificar handoff A2A ordenado (AI CEO -> Product Manager)
    useOfficeStore.getState().stepSimulation(3);
    const afterHandoff = useOfficeStore.getState();
    expect(afterHandoff.activeA2AMessages.length).toBeGreaterThan(0);
    expect(afterHandoff.agents.ai_ceo?.isSeated).toBe(false);
  });

  it('activa Marketing/Contenido + Programación al pedir contenido y ventas, y permite contratar/despedir y pedir reporte al CEO', () => {
    const store = useOfficeStore.getState();

    // 1. Contratar un agente de ventas
    store.hireAgent({
      displayName: 'Sales Closer',
      title: 'Ventas & Conversión',
      departmentId: 'marketing',
      torsoColor: '#FE8A18',
    });
    const afterHire = useOfficeStore.getState();
    const hired = Object.values(afterHire.profiles).find(
      (p) => p.displayName === 'Sales Closer',
    );
    expect(hired).toBeDefined();
    expect(Object.keys(afterHire.agents)).toHaveLength(13);

    // 2. Enviar orden de contenido + ventas + programación (ej. app cuaderno)
    afterHire.submitCeoIdea(
      'Continuar app cuaderno: creación de contenido, marketing, ventas y programación',
      'C:\\proyectos\\cuaderno',
    );
    const afterIdea = useOfficeStore.getState();
    expect(afterIdea.activeDirective!.evaluation?.verdict).toBe('GO');
    expect(afterIdea.activeDirective!.evaluation!.score).toBeGreaterThanOrEqual(12);
    expect(afterIdea.activeDirective!.executiveAction?.ceo_action).toBe('DELEGATE');
    const owners = afterIdea.activeDirective!.steps.map((s) => s.ownerId);
    expect(owners).toContain('content_strategist');
    expect(owners).toContain('designer');
    expect(owners).toContain('copywriter');
    expect(owners).toContain('developer');
    expect(owners).toContain('security_auditor');

    // 3. Pedir reporte ejecutivo al AI CEO
    afterIdea.requestCeoReport();
    const afterReport = useOfficeStore.getState();
    expect(afterReport.latestReport).not.toBeNull();
    expect(afterReport.latestReport!.kpis.totalAgents).toBe(13);
    expect(afterReport.latestReport!.markdown).toContain('Reporte Ejecutivo');

    // 4. Despedir al agente contratado (y verificar que AI CEO no se puede despedir)
    afterReport.fireAgent(hired!.id);
    afterReport.fireAgent('ai_ceo');
    const afterFire = useOfficeStore.getState();
    expect(afterFire.profiles[hired!.id]).toBeUndefined();
    expect(afterFire.profiles.ai_ceo).toBeDefined();
    expect(Object.keys(afterFire.agents)).toHaveLength(12);
  });

  it('crea y mueve tareas en el tablero Kanban sincronizado', () => {
    const store = useOfficeStore.getState();
    const initialCount = store.tasks.length;

    store.createTask({
      title: 'Auditar permisos de PowerShell',
      description: 'Validar ExecutionPolicy Bypass y cierre de procesos',
      assigneeId: 'developer',
      priority: 'high',
    });

    const afterCreate = useOfficeStore.getState();
    expect(afterCreate.tasks).toHaveLength(initialCount + 1);
    const created = afterCreate.tasks[afterCreate.tasks.length - 1]!;
    expect(created.column).toBe('TODO');

    afterCreate.moveTask(created.id, 'IN_PROGRESS');
    const afterMove = useOfficeStore.getState();
    expect(afterMove.tasks.find((t) => t.id === created.id)?.column).toBe('IN_PROGRESS');
    expect(afterMove.agents.developer?.activityState).toBe('desk');
  });

  it('permite seleccionar agente para Live Screen-Peeking y enviar comandos', () => {
    const store = useOfficeStore.getState();
    store.selectAgent('developer');
    expect(useOfficeStore.getState().selectedAgentId).toBe('developer');

    store.sendAgentCommand({
      agentId: 'developer',
      command: 'send_prompt',
      provider: 'cursor',
      prompt: 'Generar pruebas de NavMesh',
    });

    const updated = useOfficeStore.getState();
    expect(updated.agents.developer?.provider).toBe('cursor');
    expect(updated.agents.developer?.activityState).toBe('desk');
    expect(updated.recentLogs.some((l) => l.agentId === 'developer')).toBe(true);
  });

  it('inicia una reunión de 3 agentes y actualiza las minutas al avanzar ticks', () => {
    const store = useOfficeStore.getState();
    store.startMeeting(
      'Sync Release Windows',
      ['ai_ceo', 'developer', 'release_manager'],
      'meeting_room_b',
    );
    expect(useOfficeStore.getState().meetings).toHaveLength(1);

    useOfficeStore.getState().stepSimulation(14);
    const meeting = useOfficeStore.getState().meetings[0]!;
    expect(meeting.status).toBe('completed');
    expect(meeting.minutes).not.toBeNull();
  });

  it('alterna Modo Foco (set_auto_sprint) para pausar nuevos sprints automáticos', () => {
    const store = useOfficeStore.getState();
    expect(store.bridgeStatus.autoSprintEnabled).toBe(true);

    store.toggleAutoSprint();
    expect(useOfficeStore.getState().bridgeStatus.autoSprintEnabled).toBe(false);

    useOfficeStore.getState().toggleAutoSprint();
    expect(useOfficeStore.getState().bridgeStatus.autoSprintEnabled).toBe(true);
  });

  it('vincula una carpeta de Google Drive como espacio de trabajo y la adjunta al plan del AI CEO', () => {
    const store = useOfficeStore.getState();
    store.setDriveProjectFolder({
      id: 'folder_drive_01',
      name: 'App Cuaderno',
      webViewLink: 'https://drive.google.com/drive/folders/folder_drive_01',
    });

    expect(useOfficeStore.getState().driveProjectFolder?.name).toBe('App Cuaderno');

    useOfficeStore.getState().submitCeoIdea('Construir módulo de notas sincronizado en Drive');
    const afterSubmit = useOfficeStore.getState();
    expect(afterSubmit.activeDirective?.projectPath).toBe('Google Drive / App Cuaderno');

    // Limpiar carpeta activa
    useOfficeStore.getState().setDriveProjectFolder(null);
    expect(useOfficeStore.getState().driveProjectFolder).toBeNull();
  });
});
