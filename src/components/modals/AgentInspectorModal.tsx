'use client';

import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  Send,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import {
  DEPARTMENTS,
  type AgentLogEntry,
} from '@shared/index';
import {
  defaultModelForProvider,
  type LocalEngineProvider,
} from '@shared/config/agent-engines';
import {
  readAgentEngine,
  readWorkspacePath,
  writeAgentEngine,
} from '@/lib/agent-engine-prefs';
import { useOfficeStore } from '@/store/office-store';

function isTechnicalPlumbingLog(log: AgentLogEntry): boolean {
  const m = log.message;
  return (
    m.startsWith('Modelo optimizado:') ||
    m.startsWith('Conversación real creada en Antigravity') ||
    m.startsWith('Iniciando proceso local') ||
    m.startsWith('Brief de misión guardado en') ||
    m.startsWith('Enviando tarea al servidor local') ||
    m.startsWith('{"ceo_action"') ||
    m.startsWith('Agente pausado por el usuario') ||
    m.startsWith('Agente reanudado por el usuario') ||
    m.startsWith('Tarea rechazada / requiere ajustes')
  );
}

function getQuickPromptsForRole(agentId: string): string[] {
  if (agentId === 'ai_ceo') {
    return [
      '¿Cómo van los equipos hoy?',
      'Activar a todos los equipos en paralelo',
      'Crear nueva funcionalidad con revisión de seguridad y QA',
    ];
  }
  if (agentId === 'security_auditor') {
    return [
      'Auditar fugas y permisos actuales',
      'Rechazar y devolver a Developer por fuga detectada',
      'Aprobar revisión sin fugas',
    ];
  }
  if (agentId === 'code_reviewer' || agentId === 'qa_engineer') {
    return [
      '¿Qué tienes en revisión ahora?',
      'Devolver a Developer para corregir hallazgos',
      'Aprobar compuerta actual',
    ];
  }
  if (agentId === 'doc_engineer' || agentId === 'release_manager') {
    return [
      '¿Qué documentación falta antes del AI CEO?',
      'Entregar paquete validado al AI CEO para aprobación',
    ];
  }
  return [
    '¿Cuál es tu estado actual?',
    'Validar avances con Security Auditor',
    'Reportar progreso al AI CEO',
  ];
}

export function AgentInspectorModal() {
  const selectedAgentId = useOfficeStore((s) => s.selectedAgentId);
  const profiles = useOfficeStore((s) => s.profiles);
  const agents = useOfficeStore((s) => s.agents);
  const tasks = useOfficeStore((s) => s.tasks);
  const activeDirective = useOfficeStore((s) => s.activeDirective);
  const recentLogs = useOfficeStore((s) => s.recentLogs);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const sendAgentCommand = useOfficeStore((s) => s.sendAgentCommand);
  const sendFreeLlmPrompt = useOfficeStore((s) => s.sendFreeLlmPrompt);
  const runWorkspaceTurn = useOfficeStore((s) => s.runWorkspaceTurn);
  const freeLlmLoadingAgents = useOfficeStore((s) => s.freeLlmLoadingAgents);

  const [prompt, setPrompt] = useState('');
  const [provider, setProvider] = useState<LocalEngineProvider>('freellmapi');
  const [model, setModel] = useState('auto');
  const [showTechLogs, setShowTechLogs] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectedAgentId) return;
    const profile = useOfficeStore.getState().profiles[selectedAgentId];
    const saved = readAgentEngine(selectedAgentId, profile?.departmentId);
    setProvider(saved.provider);
    setModel(saved.model);
  }, [selectedAgentId]);

  const updateProvider = (val: LocalEngineProvider) => {
    if (!selectedAgentId) return;
    const profile = useOfficeStore.getState().profiles[selectedAgentId];
    const next = writeAgentEngine(
      selectedAgentId,
      {
        provider: val,
        model: defaultModelForProvider(val, selectedAgentId, profile?.departmentId),
      },
      profile?.departmentId,
    );
    setProvider(next.provider);
    setModel(next.model);
  };

  const updateModel = (val: string) => {
    if (!selectedAgentId) return;
    const profile = useOfficeStore.getState().profiles[selectedAgentId];
    setModel(val);
    writeAgentEngine(selectedAgentId, { model: val }, profile?.departmentId);
  };

  const agentLogs = selectedAgentId
    ? recentLogs.filter((l) => l.agentId === selectedAgentId)
    : [];
  const chatMessages = agentLogs.filter((l) => !isTechnicalPlumbingLog(l));
  const techLogs = agentLogs.filter(isTechnicalPlumbingLog);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages.length, selectedAgentId]);

  if (!selectedAgentId) {
    return null;
  }

  const profile = profiles[selectedAgentId];
  const runtime = agents[selectedAgentId];
  if (!profile || !runtime) {
    return null;
  }
  const dept = DEPARTMENTS[profile.departmentId];
  const currentTask =
    tasks.find((t) => t.id === runtime.currentTaskId) ??
    tasks.find((t) => t.assigneeId === selectedAgentId && t.column !== 'DONE') ??
    null;
  const activeStep = activeDirective?.steps.find(
    (s) =>
      s.ownerId === selectedAgentId &&
      (s.status === 'in_progress' || s.status === 'handoff' || s.status === 'rework'),
  );
  const quickPrompts = getQuickPromptsForRole(selectedAgentId);

  const isWaitingFreeLlm = Boolean(freeLlmLoadingAgents[selectedAgentId]);

  const sendMessage = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    if (readWorkspacePath()) {
      void runWorkspaceTurn({ agentId: selectedAgentId, prompt: clean });
      return;
    }
    if (provider === 'freellmapi') {
      void sendFreeLlmPrompt({
        agentId: selectedAgentId,
        prompt: clean,
        taskId: currentTask?.id,
      });
      return;
    }
    sendAgentCommand({
      agentId: selectedAgentId,
      command: 'send_prompt',
      provider,
      prompt: clean,
    });
  };

  const handleDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isWaitingFreeLlm) return;
    sendMessage(prompt);
    setPrompt('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Chat directo con ${profile.displayName}`}
    >
      <div className="flex h-[84vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#0F172A] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-lg font-extrabold text-white"
              style={{ backgroundColor: profile.legoColors.torso }}
            >
              {profile.displayName.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <h2 className="text-base font-bold text-white">
                  {profile.displayName}
                </h2>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="font-semibold text-amber-300">{dept.name}</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span
                  className={
                    runtime.runnerStatus === 'working'
                      ? 'font-semibold text-emerald-400'
                      : runtime.runnerStatus === 'error'
                        ? 'font-semibold text-red-400'
                        : 'text-slate-400'
                  }
                >
                  {runtime.runnerStatus === 'working'
                    ? 'Trabajando'
                    : runtime.runnerStatus === 'error'
                      ? 'En corrección'
                      : 'Disponible'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {profile.title} — {runtime.statusMessage}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Cerrar inspector de agente"
            onClick={() => selectAgent(null)}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body: Clean Chat Left (60%) + Active Task, SOUL & Controls Right (40%) */}
        <div className="grid min-h-0 flex-1 gap-4 p-4 md:grid-cols-5">
          {/* Clean Conversational Chat */}
          <section className="flex min-h-0 flex-col rounded-xl border border-slate-800 bg-slate-950 md:col-span-3">
            <div className="flex items-center justify-between border-b border-slate-800/80 px-3.5 py-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                <MessageSquare className="h-3.5 w-3.5 text-amber-400" />
                Chat Directo con {profile.displayName}
              </span>
              {techLogs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowTechLogs((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-slate-400 hover:text-slate-200"
                >
                  <Terminal className="h-3 w-3" />
                  Logs ({techLogs.length})
                  {showTechLogs ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              )}
            </div>

            {/* Chat Bubbles Area */}
            <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
              {chatMessages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-4 text-center text-xs text-slate-400">
                  <MessageSquare className="mb-2 h-6 w-6 text-slate-600" />
                  <p>
                    Habla directamente con <strong className="text-white">{profile.displayName}</strong> para asignarle tareas reales en Kanban, pedir avances, devolver hallazgos o coordinar con Seguridad y el AI CEO.
                  </p>
                </div>
              ) : (
                chatMessages.slice(-30).map((msg, idx) => {
                  const isFounder =
                    msg.message.startsWith('Fundador ->') ||
                    msg.message.startsWith('Dueño ->');
                  const cleanText = msg.message
                    .replace(/^(Fundador|Dueño) -> [^:]+:\s*/, '')
                    .replace(/^\[AUTO-APROBADO POR AI CEO\]\s*/, '');

                  return (
                    <div
                      key={`${msg.id}-${idx}`}
                      className={`flex ${isFounder ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[86%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow ${
                          isFounder
                            ? 'rounded-br-sm bg-blue-600 text-white'
                            : msg.level === 'error'
                              ? 'rounded-bl-sm border border-red-800/60 bg-red-950/60 text-red-200'
                              : msg.level === 'warn'
                                ? 'rounded-bl-sm border border-amber-700/60 bg-amber-950/50 text-amber-100'
                                : 'rounded-bl-sm border border-slate-800 bg-slate-900 text-slate-100'
                        }`}
                      >
                        <p className="mb-0.5 text-[10px] font-bold opacity-75">
                          {isFounder ? 'Tú (Fundador)' : profile.displayName}
                        </p>
                        <p className="whitespace-pre-wrap">{cleanText}</p>
                      </div>
                    </div>
                  );
                })
              )}
              {isWaitingFreeLlm && (
                <div className="flex justify-start">
                  <div className="max-w-[80%] rounded-2xl rounded-bl-sm border border-sky-500/40 bg-slate-900 px-3.5 py-2 text-xs text-sky-200 shadow">
                    <p className="mb-0.5 text-[10px] font-bold opacity-75">
                      {profile.displayName} · FreeLLMAPI
                    </p>
                    <p>Consultando FreeLLMAPI...</p>
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Optional Collapsible Technical Logs */}
            {showTechLogs && techLogs.length > 0 && (
              <div className="max-h-28 overflow-y-auto border-t border-slate-800 bg-slate-900/70 p-2 font-mono text-[10px] text-slate-400">
                {techLogs.slice(-10).map((log, idx) => (
                  <div key={`${log.id}-${idx}`} className="truncate py-0.5">
                    [{log.source}] {log.message}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Right Sidebar: Current Task + SOUL.md + Controls */}
          <section className="flex min-h-0 flex-col gap-3 md:col-span-2">
            {/* Active Task & Quality Gate Summary */}
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                  Tarea / Revisión Actual
                </h3>
                {currentTask && (
                  <span className="font-mono text-[10px] font-semibold text-amber-300">
                    {currentTask.column}
                  </span>
                )}
              </div>
              {currentTask ? (
                <div className="mt-1.5 space-y-1 text-[11px]">
                  <p className="font-semibold text-white">{currentTask.title}</p>
                  <div className="flex flex-wrap gap-2 font-mono text-[10px] text-slate-400">
                    <span className={currentTask.securityApproved ? 'text-emerald-400' : ''}>
                      Sec {currentTask.securityApproved ? '✓' : '·'}
                    </span>
                    <span className={currentTask.qaPassed ? 'text-emerald-400' : ''}>
                      QA {currentTask.qaPassed ? '✓' : '·'}
                    </span>
                    <span className={currentTask.docsUpdated ? 'text-emerald-400' : ''}>
                      Docs {currentTask.docsUpdated ? '✓' : '·'}
                    </span>
                    <span className={currentTask.approvedByCeo ? 'text-amber-300' : ''}>
                      CEO {currentTask.approvedByCeo ? '✓' : '·'}
                    </span>
                    {(currentTask.reworkCount ?? 0) > 0 && (
                      <span className="text-red-400">
                        Devueltas: {currentTask.reworkCount}
                      </span>
                    )}
                  </div>
                  {activeStep?.status === 'rework' && (
                    <p className="text-[10px] text-amber-300">
                      En retrabajo: esperando corrección del encargado anterior.
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-1 text-[11px] text-slate-500">
                  Sin tarea abierta. Escribe abajo para asignarle una tarea real.
                </p>
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-3.5">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Personalidad (SOUL.md)
              </h3>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-300">
                {profile.soulMarkdown}
              </pre>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Control de Revisión y Flujo
              </h3>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    sendAgentCommand({
                      agentId: selectedAgentId,
                      command: 'approve',
                      taskId: currentTask?.id,
                    })
                  }
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
                >
                  <CheckCircle className="h-3.5 w-3.5" />
                  Aprobar
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sendAgentCommand({
                      agentId: selectedAgentId,
                      command: 'reject',
                      taskId: currentTask?.id,
                      prompt: 'Hallazgo detectado: devolver al responsable para corregir',
                    })
                  }
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-500"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Devolver
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sendAgentCommand({
                      agentId: selectedAgentId,
                      command: runtime.isPaused ? 'resume' : 'pause',
                    })
                  }
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-700"
                >
                  {runtime.isPaused ? (
                    <>
                      <PlayCircle className="h-3.5 w-3.5 text-emerald-400" />
                      Reanudar
                    </>
                  ) : (
                    <>
                      <PauseCircle className="h-3.5 w-3.5 text-amber-400" />
                      Pausar
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Quick Prompts + Clean Chat Input Footer */}
        <div className="border-t border-slate-800 bg-slate-950/95 px-4 py-2.5">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {quickPrompts.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => sendMessage(q)}
                className="rounded-md border border-slate-800 bg-[#111A2C] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-amber-400/50 hover:text-white"
              >
                {q}
              </button>
            ))}
          </div>
          <form onSubmit={handleDispatch} className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Motor de ejecución del agente"
              value={provider}
              onChange={(e) => updateProvider(e.target.value as LocalEngineProvider)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-200"
            >
              <option value="freellmapi">FreeLLMAPI</option>
              <option value="ollama">Ollama</option>
              <option value="antigravity">Antigravity</option>
              <option value="cursor">Cursor</option>
            </select>
            <input
              type="text"
              aria-label="Modelo de este personaje"
              value={model}
              onChange={(e) => updateModel(e.target.value)}
              placeholder="modelo"
              className="w-28 rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 font-mono text-[11px] text-slate-200 placeholder:text-slate-500"
            />
            <input
              type="text"
              aria-label={`Mensaje para ${profile.displayName}`}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={`Escribe una orden o pregunta a ${profile.displayName}...`}
              className="min-w-[220px] flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isWaitingFreeLlm}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-300 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              {isWaitingFreeLlm ? 'Consultando...' : 'Enviar'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
