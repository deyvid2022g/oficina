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
  type RunnerProvider,
} from '@shared/index';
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

export function AgentInspectorModal() {
  const selectedAgentId = useOfficeStore((s) => s.selectedAgentId);
  const profiles = useOfficeStore((s) => s.profiles);
  const agents = useOfficeStore((s) => s.agents);
  const recentLogs = useOfficeStore((s) => s.recentLogs);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const sendAgentCommand = useOfficeStore((s) => s.sendAgentCommand);

  const [prompt, setPrompt] = useState('');
  const [provider, setProvider] = useState<RunnerProvider>('ollama');
  const [showTechLogs, setShowTechLogs] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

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

  const handleDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    sendAgentCommand({
      agentId: selectedAgentId,
      command: 'send_prompt',
      provider,
      prompt: prompt.trim(),
    });
    setPrompt('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Chat directo con ${profile.displayName}`}
    >
      <div className="flex h-[82vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl font-black text-white shadow-inner"
              style={{ backgroundColor: profile.legoColors.torso }}
            >
              {profile.displayName.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-white">
                  {profile.displayName}
                </h2>
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                  {dept.name}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    runtime.runnerStatus === 'working'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : runtime.runnerStatus === 'error'
                        ? 'bg-red-500/20 text-red-300'
                        : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {runtime.runnerStatus === 'working'
                    ? 'Trabajando'
                    : runtime.runnerStatus === 'error'
                      ? 'Con incidencia'
                      : 'Disponible'}
                </span>
              </div>
              <p className="text-xs text-slate-400">{profile.title}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => selectAgent(null)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body: Clean Chat Left (60%) + SOUL & Controls Right (40%) */}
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
                <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-500">
                  <MessageSquare className="mb-2 h-6 w-6 text-slate-700" />
                  <p>
                    Escríbele directamente a <strong>{profile.displayName}</strong> para darle una orden o pedirle avances.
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
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow ${
                          isFounder
                            ? 'rounded-br-sm bg-blue-600 text-white'
                            : msg.level === 'error'
                              ? 'rounded-bl-sm border border-red-800/60 bg-red-950/60 text-red-200'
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

          {/* Right Sidebar: SOUL.md + Controls */}
          <section className="flex min-h-0 flex-col gap-3 md:col-span-2">
            <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-3.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Personalidad (SOUL.md)
              </h3>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-300">
                {profile.soulMarkdown}
              </pre>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Acciones Rápidas
              </h3>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    sendAgentCommand({
                      agentId: selectedAgentId,
                      command: 'approve',
                    })
                  }
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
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
                      prompt: 'Revisar y corregir antes de continuar',
                    })
                  }
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Corregir
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sendAgentCommand({
                      agentId: selectedAgentId,
                      command: runtime.isPaused ? 'resume' : 'pause',
                    })
                  }
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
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

        {/* Clean Chat Input Footer */}
        <form
          onSubmit={handleDispatch}
          className="flex flex-wrap items-center gap-2 border-t border-slate-800 bg-slate-950/90 px-4 py-3"
        >
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as RunnerProvider)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-200"
          >
            <option value="ollama">Ollama ($0)</option>
            <option value="antigravity">Antigravity</option>
            <option value="cursor">Cursor</option>
            <option value="both">AGY + Cursor</option>
          </select>
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={`Escribe un mensaje a ${profile.displayName}...`}
            className="min-w-[220px] flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
          >
            <Send className="h-3.5 w-3.5" />
            Enviar
          </button>
        </form>
      </div>
    </div>
  );
}
