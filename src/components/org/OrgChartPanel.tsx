'use client';

import { useEffect, useState } from 'react';
import { FolderOpen, MessageSquare, Trash2, UserPlus } from 'lucide-react';
import {
  DEPARTMENT_LIST,
  STATE_PRIORITY,
  type DepartmentId,
} from '@shared/index';
import {
  defaultModelForProvider,
  engineUsageLabel,
  modelPlaceholder,
  type AgentEngineAssignment,
  type LocalEngineProvider,
} from '@shared/config/agent-engines';
import {
  readAgentEngine,
  readWorkspacePath,
  writeAgentEngine,
  writeWorkspacePath,
} from '@/lib/agent-engine-prefs';
import { useOfficeStore } from '@/store/office-store';

export function OrgChartPanel() {
  const profiles = useOfficeStore((s) => s.profiles);
  const agents = useOfficeStore((s) => s.agents);
  const tasks = useOfficeStore((s) => s.tasks);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const hireAgent = useOfficeStore((s) => s.hireAgent);
  const fireAgent = useOfficeStore((s) => s.fireAgent);
  const runWorkspaceTurn = useOfficeStore((s) => s.runWorkspaceTurn);
  const freeLlmLoadingAgents = useOfficeStore((s) => s.freeLlmLoadingAgents);

  const [displayName, setDisplayName] = useState('');
  const [title, setTitle] = useState('');
  const [departmentId, setDepartmentId] = useState<DepartmentId>('marketing');
  const [torsoColor, setTorsoColor] = useState('#FE8A18');
  const [soulMarkdown, setSoulMarkdown] = useState('');
  const [workspacePath, setWorkspacePath] = useState('');
  const [workspaceNote, setWorkspaceNote] = useState('');

  useEffect(() => {
    setWorkspacePath(readWorkspacePath());
  }, []);

  const profileList = Object.values(profiles);
  const someoneWorking = Object.values(freeLlmLoadingAgents).some(Boolean);

  const handleHire = (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    hireAgent({
      displayName: displayName.trim(),
      title: title.trim() || 'Especialista de Crecimiento y Ventas',
      departmentId,
      torsoColor,
      soulMarkdown: soulMarkdown.trim() || undefined,
    });
    setDisplayName('');
    setTitle('');
    setSoulMarkdown('');
  };

  const connectWorkspace = async () => {
    const folder = workspacePath.trim();
    if (!folder) {
      writeWorkspacePath('');
      setWorkspaceNote('Sin carpeta. La empresa sigue en la oficina, sin tocar archivos.');
      return;
    }
    setWorkspaceNote('Comprobando la carpeta en este equipo...');
    try {
      const res = await fetch(`/api/workspace?path=${encodeURIComponent(folder)}`);
      const data = (await res.json()) as {
        ok?: boolean;
        path?: string;
        entries?: string[];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.path) {
        setWorkspaceNote(data.error || 'No se pudo conectar esa carpeta.');
        return;
      }
      writeWorkspacePath(data.path);
      setWorkspacePath(data.path);
      const preview = (data.entries ?? []).slice(0, 6).join(', ');
      setWorkspaceNote(
        preview
          ? `Conectada. Los agentes trabajan solo aquí. Visto: ${preview}`
          : 'Conectada. La carpeta está vacía y los agentes pueden crear archivos según su rol.',
      );
    } catch {
      setWorkspaceNote('No se pudo comprobar la carpeta. La oficina tiene que estar abierta en este equipo.');
    }
  };

  const workOnFolder = async () => {
    if (!readWorkspacePath()) {
      setWorkspaceNote('Primero conecta la carpeta de la empresa.');
      return;
    }
    const open = tasks.filter((task) => task.column !== 'DONE');
    const assigneeIds = [...new Set(open.map((task) => task.assigneeId))].slice(0, 4);
    if (assigneeIds.length === 0) {
      setWorkspaceNote('No hay tareas abiertas. Escribe una directiva al AI CEO o crea una tarea en Kanban.');
      return;
    }
    setWorkspaceNote(`Poniendo a trabajar a ${assigneeIds.length} personaje(s) en la carpeta...`);
    for (const agentId of assigneeIds) {
      const mine = open.filter((task) => task.assigneeId === agentId).slice(0, 2);
      const brief = mine
        .map((task) => `${task.title}: ${task.description}`)
        .join('\n');
      await runWorkspaceTurn({
        agentId,
        prompt: `Trabaja estas tareas en la carpeta conectada, siguiendo tu rol:\n${brief}`,
      });
    }
    setWorkspaceNote('El turno local terminó. Revisa la carpeta y el chat de cada personaje.');
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-4">
      <section className="rounded-xl border border-sky-500/30 bg-[#111A2C] p-4 shadow-lg">
        <h2 className="flex items-center gap-2 text-sm font-bold tracking-tight text-white">
          <FolderOpen className="h-4 w-4 text-sky-300" />
          Carpeta de la empresa
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          Conecta una carpeta de este equipo. Cada personaje escribe o borra solo lo que ya permite su rol: código para ingeniería, textos para marketing y docs, informes para dirección y seguridad.
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            aria-label="Carpeta local de la empresa"
            value={workspacePath}
            onChange={(e) => setWorkspacePath(e.target.value)}
            placeholder="C:\proyectos\mi-app"
            className="min-w-0 flex-1 rounded-lg border border-slate-700/80 bg-[#0B1220] px-3 py-1.5 font-mono text-xs text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void connectWorkspace()}
            className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-sky-500"
          >
            Conectar carpeta
          </button>
          <button
            type="button"
            onClick={() => void workOnFolder()}
            disabled={someoneWorking}
            className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-3.5 py-1.5 text-xs font-bold text-amber-100 transition hover:bg-amber-500/25 disabled:opacity-60"
          >
            {someoneWorking ? 'Trabajando...' : 'Poner a trabajar'}
          </button>
        </div>
        {workspaceNote && (
          <p className="mt-2 text-[11px] leading-relaxed text-slate-300">{workspaceNote}</p>
        )}
      </section>

      {/* HR Hire Agent Form */}
      <form
        onSubmit={handleHire}
        className="rounded-xl border border-emerald-500/30 bg-[#111A2C] p-4 shadow-lg"
      >
        <h2 className="flex items-center gap-2 text-sm font-bold tracking-tight text-white">
          <UserPlus className="h-4 w-4 text-emerald-400" />
          RRHH — Contratar Nuevo Agente LEGO (aparece al instante en la oficina 3D)
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <input
            type="text"
            aria-label="Nombre del nuevo agente"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Nombre (ej. Sales Closer)"
            className="rounded-lg border border-slate-700/80 bg-[#0B1220] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none"
          />
          <input
            type="text"
            aria-label="Cargo del nuevo agente"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Cargo (ej. Ventas & Conversión)"
            className="rounded-lg border border-slate-700/80 bg-[#0B1220] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none"
          />
          <select
            aria-label="Departamento"
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value as DepartmentId)}
            className="rounded-lg border border-slate-700/80 bg-[#0B1220] px-2.5 py-1.5 text-xs text-white focus:border-emerald-400/60 focus:outline-none"
          >
            {DEPARTMENT_LIST.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-700/80 bg-[#0B1220] px-2.5 py-1 text-xs text-slate-300">
            <span>Color LEGO</span>
            <input
              type="color"
              aria-label="Color de torso LEGO"
              value={torsoColor}
              onChange={(e) => setTorsoColor(e.target.value)}
              className="h-5 w-8 cursor-pointer bg-transparent"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-500"
          >
            + Contratar Agente
          </button>
        </div>
        <input
          type="text"
          aria-label="Personalidad SOUL opcional"
          value={soulMarkdown}
          onChange={(e) => setSoulMarkdown(e.target.value)}
          placeholder="Personalidad SOUL.md opcional (ej. Cierra ventas B2B, optimiza embudos y reporta ingresos al AI CEO)"
          className="mt-2.5 w-full rounded-lg border border-slate-800 bg-[#0B1220] px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none"
        />
      </form>

      {/* Priority Legend */}
      <div className="rounded-xl border border-slate-800/90 bg-[#111A2C] p-4">
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Máquina de Estados por Prioridad · Plantilla Actual:{' '}
          <span className="font-mono tabular-nums text-white">{profileList.length}</span> agentes
        </h2>
        <div className="mt-2.5 flex flex-wrap gap-2 text-xs">
          {Object.entries(STATE_PRIORITY)
            .sort((a, b) => b[1] - a[1])
            .map(([state, prio]) => (
              <span
                key={state}
                className="rounded-md border border-slate-800 bg-[#0B1220] px-2.5 py-1 font-mono text-[11px] tabular-nums text-slate-200"
              >
                {state} · P{prio}
              </span>
            ))}
        </div>
      </div>

      {/* Department Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {DEPARTMENT_LIST.map((dept) => {
          const members = profileList.filter((p) => p.departmentId === dept.id);
          return (
            <section
              key={dept.id}
              className="rounded-xl border border-slate-800/90 bg-[#111A2C] p-4 shadow-lg"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="h-3.5 w-3.5 rounded-[3px] ring-1 ring-white/20"
                    style={{ backgroundColor: dept.legoColorHex }}
                  />
                  <h3 className="font-bold tracking-tight text-white">{dept.name}</h3>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {members.length} · {dept.floor === 1 ? 'Ala Norte' : 'Ala Sur'}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{dept.description}</p>

              <div className="mt-3 space-y-2">
                {members.map((member) => {
                  const runtime = agents[member.id];
                  if (!runtime) return null;
                  return (
                    <div
                      key={member.id}
                      className="rounded-lg border border-slate-800/90 bg-[#0B1220] p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">
                          {member.displayName}
                          {member.isCustomHired && (
                            <span className="ml-1.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                              NUEVO
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-[10px] text-amber-300">
                          {runtime.activityState} · {runtime.animation}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {member.title}
                      </p>
                      <AgentEngineControls
                        role={member.id}
                        departmentId={member.departmentId}
                      />
                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => selectAgent(member.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-blue-500/30 bg-blue-600/15 px-2.5 py-1 text-[11px] font-semibold text-blue-300 transition hover:bg-blue-600/30"
                        >
                          <MessageSquare className="h-3 w-3" />
                          Inspeccionar
                        </button>
                        {member.id !== 'ai_ceo' && (
                          <button
                            type="button"
                            onClick={() => fireAgent(member.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-500/25 bg-red-950/50 px-2 py-1 text-[11px] font-semibold text-red-300 transition hover:bg-red-900/60"
                            title={`Despedir a ${member.displayName}`}
                          >
                            <Trash2 className="h-3 w-3" />
                            Despedir
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function AgentEngineControls({
  role,
  departmentId,
}: {
  role: string;
  departmentId: DepartmentId;
}) {
  const [engine, setEngine] = useState<AgentEngineAssignment>(() =>
    readAgentEngine(role, departmentId),
  );

  const changeProvider = (provider: LocalEngineProvider) => {
    const next = writeAgentEngine(
      role,
      { provider, model: defaultModelForProvider(provider, role, departmentId) },
      departmentId,
    );
    setEngine(next);
  };

  const changeModel = (model: string) => {
    setEngine((prev) => ({ ...prev, model }));
    writeAgentEngine(role, { model }, departmentId);
  };

  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex flex-col gap-1.5 sm:flex-row">
        <select
          aria-label={`Motor de ${role}`}
          value={engine.provider}
          onChange={(e) => changeProvider(e.target.value as LocalEngineProvider)}
          className="rounded-md border border-slate-700 bg-[#111A2C] px-2 py-1 text-[11px] font-semibold text-slate-200"
        >
          <option value="freellmapi">FreeLLMAPI</option>
          <option value="ollama">Ollama</option>
          <option value="cursor">Cursor</option>
          <option value="antigravity">Antigravity</option>
        </select>
        <input
          type="text"
          aria-label={`Modelo de ${role}`}
          value={engine.model}
          onChange={(e) => changeModel(e.target.value)}
          placeholder={modelPlaceholder(engine.provider)}
          className="min-w-0 flex-1 rounded-md border border-slate-700 bg-[#111A2C] px-2 py-1 font-mono text-[11px] text-slate-200 placeholder:text-slate-500"
        />
      </div>
      <p className="text-[10px] text-slate-500">{engineUsageLabel(engine.provider)}</p>
    </div>
  );
}
