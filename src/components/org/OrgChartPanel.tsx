'use client';

import { useState } from 'react';
import { MessageSquare, Trash2, UserPlus } from 'lucide-react';
import {
  DEPARTMENT_LIST,
  STATE_PRIORITY,
  type DepartmentId,
} from '@shared/index';
import { useOfficeStore } from '@/store/office-store';

export function OrgChartPanel() {
  const profiles = useOfficeStore((s) => s.profiles);
  const agents = useOfficeStore((s) => s.agents);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const hireAgent = useOfficeStore((s) => s.hireAgent);
  const fireAgent = useOfficeStore((s) => s.fireAgent);

  const [displayName, setDisplayName] = useState('');
  const [title, setTitle] = useState('');
  const [departmentId, setDepartmentId] = useState<DepartmentId>('marketing');
  const [torsoColor, setTorsoColor] = useState('#FE8A18');
  const [soulMarkdown, setSoulMarkdown] = useState('');

  const profileList = Object.values(profiles);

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

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-4">
      {/* HR Hire Agent Form */}
      <form
        onSubmit={handleHire}
        className="rounded-xl border border-emerald-800/50 bg-slate-900/80 p-4"
      >
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-white">
          <UserPlus className="h-4 w-4 text-emerald-400" />
          RRHH — Contratar Nuevo Agente LEGO (aparece al instante en la oficina 3D)
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Nombre (ej. Sales Closer)"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder:text-slate-500"
          />
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Cargo (ej. Ventas & Conversión)"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder:text-slate-500"
          />
          <select
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value as DepartmentId)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
          >
            {DEPARTMENT_LIST.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300">
            <span>Color LEGO:</span>
            <input
              type="color"
              value={torsoColor}
              onChange={(e) => setTorsoColor(e.target.value)}
              className="h-5 w-8 cursor-pointer bg-transparent"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
          >
            + Contratar Agente
          </button>
        </div>
        <input
          type="text"
          value={soulMarkdown}
          onChange={(e) => setSoulMarkdown(e.target.value)}
          placeholder="Personalidad SOUL.md opcional (ej. Cierra ventas B2B, optimiza embudos y reporta ingresos al AI CEO)"
          className="mt-2.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500"
        />
      </form>

      {/* Priority Legend */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Máquina de Estados por Prioridad · Plantilla Actual: {profileList.length} agentes
        </h2>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          {Object.entries(STATE_PRIORITY)
            .sort((a, b) => b[1] - a[1])
            .map(([state, prio]) => (
              <span
                key={state}
                className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 font-mono text-slate-200"
              >
                {state} (P{prio})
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
              className="rounded-xl border border-slate-800 bg-slate-900/75 p-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className="h-3.5 w-3.5 rounded-sm"
                    style={{ backgroundColor: dept.legoColorHex }}
                  />
                  <h3 className="font-bold text-white">{dept.name}</h3>
                </div>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
                  {members.length} · Planta {dept.floor === 1 ? 'Alta' : 'Baja'}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">{dept.description}</p>

              <div className="mt-3 space-y-2">
                {members.map((member) => {
                  const runtime = agents[member.id];
                  if (!runtime) return null;
                  return (
                    <div
                      key={member.id}
                      className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 text-xs"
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
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                          {runtime.activityState} · {runtime.animation}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {member.title}
                      </p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => selectAgent(member.id)}
                          className="inline-flex items-center gap-1 rounded bg-blue-600/20 px-2 py-1 text-[11px] font-semibold text-blue-300 hover:bg-blue-600/35"
                        >
                          <MessageSquare className="h-3 w-3" />
                          Hablar / Inspeccionar
                        </button>
                        {member.id !== 'ai_ceo' && (
                          <button
                            type="button"
                            onClick={() => fireAgent(member.id)}
                            className="inline-flex items-center gap-1 rounded bg-red-950/60 px-2 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-900/70"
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
