'use client';

import { useState } from 'react';
import { ArrowRight, CheckCircle2, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import {
  AGENT_PROFILE_LIST,
  AGENT_PROFILES,
  KANBAN_FLOW,
  type AgentRole,
  type KanbanColumnId,
  type KanbanTask,
} from '@shared/index';
import { useOfficeStore } from '@/store/office-store';

const COLUMN_META: Record<
  KanbanColumnId,
  { label: string; badgeClass: string }
> = {
  TODO: { label: 'TODO', badgeClass: 'bg-slate-700 text-slate-100' },
  IN_PROGRESS: { label: 'EN PROGRESO', badgeClass: 'bg-blue-600 text-white' },
  SECURITY_REVIEW: {
    label: 'SEGURIDAD / REVIEW',
    badgeClass: 'bg-amber-500 text-slate-950',
  },
  QA: { label: 'QA', badgeClass: 'bg-cyan-600 text-white' },
  DOCS: { label: 'DOCS', badgeClass: 'bg-emerald-600 text-white' },
  DONE: { label: 'DONE', badgeClass: 'bg-green-700 text-white' },
};

export function KanbanBoard() {
  const profiles = useOfficeStore((s) => s.profiles);
  const tasks = useOfficeStore((s) => s.tasks);
  const createTask = useOfficeStore((s) => s.createTask);
  const moveTask = useOfficeStore((s) => s.moveTask);
  const deleteTask = useOfficeStore((s) => s.deleteTask);
  const selectAgent = useOfficeStore((s) => s.selectAgent);

  const profileList = Object.values(profiles);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assigneeId, setAssigneeId] = useState<AgentRole>('developer');
  const [priority, setPriority] = useState<KanbanTask['priority']>('high');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    createTask({
      title: title.trim(),
      description:
        description.trim() || 'Entregable coordinado por Product Manager.',
      assigneeId,
      priority,
    });
    setTitle('');
    setDescription('');
  };

  return (
    <div className="mx-auto flex h-full min-h-0 max-w-[1640px] flex-col gap-4 overflow-hidden bg-[#0B1220] p-4">
      {/* Create Task Bar */}
      <form
        onSubmit={handleCreate}
        className="flex shrink-0 flex-wrap items-end gap-3 rounded-xl border border-slate-800 bg-[#111A2C] p-3.5"
      >
        <div className="min-w-[220px] flex-1">
          <label className="block text-xs font-semibold text-slate-300">
            Nueva tarea en Kanban
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ej. Implementar watcher de logs de Antigravity en Windows"
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>
        <div className="min-w-[200px] flex-1">
          <label className="block text-xs font-semibold text-slate-300">
            Descripción
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Criterios de aceptación..."
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-300">
            Agente
          </label>
          <select
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value as AgentRole)}
            className="mt-1.5 rounded-lg border border-slate-700 bg-[#0B1220] px-2.5 py-1.5 text-xs text-white"
          >
            {profileList.map((a) => (
              <option key={a.id} value={a.id}>
                {a.displayName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-300">
            Prioridad
          </label>
          <select
            value={priority}
            onChange={(e) =>
              setPriority(e.target.value as KanbanTask['priority'])
            }
            className="mt-1.5 rounded-lg border border-slate-700 bg-[#0B1220] px-2.5 py-1.5 text-xs text-white"
          >
            <option value="low">Baja</option>
            <option value="medium">Media</option>
            <option value="high">Alta</option>
            <option value="critical">Crítica (CEO)</option>
          </select>
        </div>
        <button
          type="submit"
          className="flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-300"
        >
          <Plus className="h-4 w-4" />
          Crear tarea
        </button>
      </form>

      {/* 6 Columns */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-x-auto overflow-y-auto md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 xl:overflow-y-hidden">
        {KANBAN_FLOW.map((col, colIndex) => {
          const colTasks = tasks.filter((t) => t.column === col);
          const nextCol = KANBAN_FLOW[colIndex + 1] ?? null;
          const meta = COLUMN_META[col];

          return (
            <div
              key={col}
              className="flex min-h-[280px] min-w-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#111A2C] p-3 xl:h-full xl:min-h-0"
            >
              <div className="mb-3 flex shrink-0 items-center justify-between gap-2 border-b border-slate-800 pb-2">
                <h2 className="truncate text-xs font-bold tracking-tight text-slate-100">
                  {meta.label}
                </h2>
                <span className="shrink-0 font-mono text-xs tabular-nums text-slate-400">
                  {colTasks.length}
                </span>
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
                {colTasks.length === 0 && (
                  <p className="rounded-lg border border-dashed border-slate-800 p-3 text-center text-[11px] text-slate-500">
                    Sin tareas
                  </p>
                )}

                {colTasks.map((task) => {
                  const assignee =
                    profiles[task.assigneeId] ?? AGENT_PROFILES.developer;
                  return (
                    <article
                      key={task.id}
                      className="min-w-0 rounded-lg border border-slate-800 bg-[#0B1220] p-3"
                    >
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <h3 className="min-w-0 break-words text-xs font-bold leading-snug text-white [overflow-wrap:anywhere]">
                          {task.title}
                        </h3>
                        <button
                          type="button"
                          onClick={() => deleteTask(task.id)}
                          aria-label={`Eliminar tarea ${task.title}`}
                          title="Eliminar tarea"
                          className="shrink-0 rounded p-1 text-slate-500 transition-colors hover:bg-red-950/70 hover:text-red-300"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <p className="mt-1 break-words text-[11px] leading-relaxed text-slate-400 [overflow-wrap:anywhere]">
                        {task.description}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-400">
                        <button
                          type="button"
                          onClick={() => selectAgent(task.assigneeId)}
                          className="inline-flex items-center gap-1.5 font-semibold text-slate-200 hover:text-amber-300"
                        >
                          <span
                            className="h-2 w-2 rounded-sm"
                            style={{ backgroundColor: assignee.legoColors.torso }}
                          />
                          {assignee.displayName}
                        </button>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[10px] text-amber-300">
                          {task.priority}
                        </span>
                        {task.securityApproved && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5 text-amber-300">
                              <ShieldCheck className="h-3 w-3" />
                              Sec OK
                            </span>
                          </>
                        )}
                        {task.qaPassed && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5 text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" />
                              QA OK
                            </span>
                          </>
                        )}
                        {task.docsUpdated && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-sky-300">Docs OK</span>
                          </>
                        )}
                        {task.column === 'DONE' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-amber-300">
                              CEO ✓
                            </span>
                          </>
                        )}
                        {(task.reworkCount ?? 0) > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              title={task.lastRejectionReason ?? 'Devuelta para corrección'}
                              className="rounded bg-red-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-red-300"
                            >
                              Devuelta ×{task.reworkCount}
                            </span>
                          </>
                        )}
                      </div>

                      {task.lastRejectionReason && task.column !== 'DONE' && (
                        <p className="mt-2 rounded border border-red-500/30 bg-red-950/30 px-2 py-1 text-[10px] text-red-200">
                          Motivo devolución: {task.lastRejectionReason}
                        </p>
                      )}

                      {nextCol && (
                        <button
                          type="button"
                          onClick={() => moveTask(task.id, nextCol)}
                          className="mt-3 flex w-full items-center justify-center gap-1 rounded-md border border-slate-700/80 bg-[#111A2C] py-1.5 text-[11px] font-semibold text-slate-200 transition-colors hover:border-amber-400/60 hover:text-white"
                        >
                          Avanzar a {COLUMN_META[nextCol].label}
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
