'use client';

import { useState } from 'react';
import { FileText, Users, Video } from 'lucide-react';
import {
  AGENT_PROFILE_LIST,
  AGENT_PROFILES,
  type AgentRole,
} from '@shared/index';
import { useOfficeStore } from '@/store/office-store';

export function MeetingPanel() {
  const profiles = useOfficeStore((s) => s.profiles);
  const meetings = useOfficeStore((s) => s.meetings);
  const startMeeting = useOfficeStore((s) => s.startMeeting);
  const stepSimulation = useOfficeStore((s) => s.stepSimulation);

  const profileList = Object.values(profiles);

  const [topic, setTopic] = useState('Revisión de Release Windows y Seguridad');
  const [roomId, setRoomId] = useState<'meeting_room_a' | 'meeting_room_b'>(
    'meeting_room_a',
  );
  const [selectedIds, setSelectedIds] = useState<AgentRole[]>([
    'ai_ceo',
    'tech_lead',
    'developer',
    'security_auditor',
  ]);

  const toggleParticipant = (id: AgentRole) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 4) {
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleStart = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length < 2 || !topic.trim()) return;
    startMeeting(topic.trim(), selectedIds, roomId);
  };

  return (
    <div className="mx-auto grid max-w-[1400px] gap-5 p-4 lg:grid-cols-3">
      {/* Launcher */}
      <form
        onSubmit={handleStart}
        className="rounded-xl border border-slate-800/90 bg-[#111A2C] p-4 shadow-lg"
      >
        <h2 className="flex items-center gap-2 text-sm font-bold tracking-tight text-white">
          <Video className="h-4 w-4 text-emerald-400" />
          Convocar Sala de Juntas (2–4 agentes)
        </h2>

        <div className="mt-3.5">
          <label
            htmlFor="meeting-topic-input"
            className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
          >
            Tema de la Reunión
          </label>
          <input
            id="meeting-topic-input"
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-700/80 bg-[#0B1220] px-3 py-2 text-xs text-white focus:border-amber-400/60 focus:outline-none"
          />
        </div>

        <div className="mt-3.5">
          <label
            htmlFor="meeting-room-select"
            className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
          >
            Sala (Ala Norte)
          </label>
          <select
            id="meeting-room-select"
            value={roomId}
            onChange={(e) =>
              setRoomId(e.target.value as 'meeting_room_a' | 'meeting_room_b')
            }
            className="mt-1.5 w-full rounded-lg border border-slate-700/80 bg-[#0B1220] px-3 py-2 text-xs text-white focus:border-amber-400/60 focus:outline-none"
          >
            <option value="meeting_room_a">Sala de Juntas A (Oeste)</option>
            <option value="meeting_room_b">Sala de Juntas B (Este)</option>
          </select>
        </div>

        <div className="mt-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Participantes
            </span>
            <span className="font-mono text-[11px] tabular-nums text-emerald-400">
              {selectedIds.length}/4
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {profileList.map((agent) => {
              const checked = selectedIds.includes(agent.id);
              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => toggleParticipant(agent.id)}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-semibold transition ${
                    checked
                      ? 'border-emerald-500/70 bg-emerald-950/60 text-emerald-200'
                      : 'border-slate-800 bg-[#0B1220] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-[3px] ring-1 ring-white/15"
                    style={{ backgroundColor: agent.legoColors.torso }}
                  />
                  <span className="truncate">{agent.displayName}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="submit"
            disabled={selectedIds.length < 2}
            className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:opacity-40"
          >
            Iniciar Reunión
          </button>
          <button
            type="button"
            onClick={() => stepSimulation(5)}
            className="rounded-lg border border-slate-700/80 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            +5 Ticks
          </button>
        </div>

        {/* Quick Meeting Presets (consolidated cleanly inside Juntas) */}
        <div className="mt-4 border-t border-slate-800 pt-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Plantillas rápidas
          </p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() =>
                startMeeting(
                  'Arquitectura, Seguridad y Release',
                  ['ai_ceo', 'tech_lead', 'developer', 'security_auditor'],
                  'meeting_room_a',
                )
              }
              className="rounded-lg border border-slate-800 bg-[#0B1220] px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-300 transition hover:border-emerald-500/50 hover:text-white"
            >
              Comité Técnico & Sec
            </button>
            <button
              type="button"
              onClick={() =>
                startMeeting(
                  'Estrategia Producto, Diseño y Crecimiento',
                  ['ai_ceo', 'product_manager', 'designer', 'content_strategist'],
                  'meeting_room_b',
                )
              }
              className="rounded-lg border border-slate-800 bg-[#0B1220] px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-300 transition hover:border-amber-400/50 hover:text-white"
            >
              Producto & Marketing
            </button>
          </div>
        </div>
      </form>

      {/* Active Meetings & Minutes */}
      <div className="space-y-4 lg:col-span-2">
        {meetings.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-[#111A2C]/60 text-center">
            <Users className="h-8 w-8 text-slate-500" />
            <p className="mt-2.5 text-sm font-semibold text-slate-200">
              No hay reuniones activas todavía
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              Convoca de 2 a 4 agentes para debatir por turnos en la oficina 3D y generar una Minuta Automática.
            </p>
          </div>
        ) : (
          [...meetings].reverse().map((meeting) => (
            <article
              key={meeting.id}
              className="rounded-xl border border-slate-800/90 bg-[#111A2C] p-4 shadow-lg"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold tracking-tight text-white">
                    {meeting.topic}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {meeting.roomId === 'meeting_room_a'
                      ? 'Sala de Juntas A'
                      : 'Sala de Juntas B'}{' '}
                    ·{' '}
                    {meeting.participantIds
                      .map((id) => (profiles[id] ?? AGENT_PROFILES.developer).displayName)
                      .join(', ')}
                  </p>
                </div>
                <span
                  className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
                    meeting.status === 'completed'
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                      : 'bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/40'
                  }`}
                >
                  {meeting.status}
                </span>
              </div>

              {/* Turns */}
              <div className="mt-3 space-y-1.5">
                {meeting.turns.map((turn, idx) => (
                  <div
                    key={`${meeting.id}-turn-${idx}`}
                    className="rounded-lg border border-slate-800/90 bg-[#0B1220] p-2.5 text-xs leading-relaxed"
                  >
                    <span className="font-semibold text-amber-300">
                      {(profiles[turn.speakerId] ?? AGENT_PROFILES.developer).displayName}:
                    </span>{' '}
                    <span className="text-slate-200">{turn.text}</span>
                  </div>
                ))}
              </div>

              {/* Automatic Minutes */}
              {meeting.minutes && (
                <div className="mt-4 rounded-xl border border-emerald-800/70 bg-emerald-950/30 p-3.5 text-xs">
                  <h4 className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-emerald-300">
                    <FileText className="h-4 w-4" />
                    Minuta Automática
                  </h4>
                  <div className="mt-2 grid gap-3 md:grid-cols-3">
                    <div>
                      <p className="font-semibold text-white">Decisiones</p>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-300">
                        {meeting.minutes.decisions.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="font-semibold text-white">Action Items</p>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-300">
                        {meeting.minutes.actionItems.map((item, i) => (
                          <li key={i}>
                            <strong>
                              {(profiles[item.ownerId] ?? AGENT_PROFILES.developer).displayName}:
                            </strong>{' '}
                            {item.description}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="font-semibold text-white">Riesgos</p>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-300">
                        {meeting.minutes.risks.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}
            </article>
          ))
        )}
      </div>
    </div>
  );
}
