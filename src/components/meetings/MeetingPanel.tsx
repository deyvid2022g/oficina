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
        className="rounded-xl border border-slate-800 bg-slate-900/80 p-4"
      >
        <h2 className="flex items-center gap-2 text-sm font-bold text-white">
          <Video className="h-4 w-4 text-emerald-400" />
          Convocar Sala de Juntas (2–4 agentes)
        </h2>

        <div className="mt-3">
          <label className="block text-[11px] font-semibold uppercase text-slate-400">
            Tema de la Reunión
          </label>
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
        </div>

        <div className="mt-3">
          <label className="block text-[11px] font-semibold uppercase text-slate-400">
            Sala (Planta Alta)
          </label>
          <select
            value={roomId}
            onChange={(e) =>
              setRoomId(e.target.value as 'meeting_room_a' | 'meeting_room_b')
            }
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          >
            <option value="meeting_room_a">Sala de Juntas A (Oeste)</option>
            <option value="meeting_room_b">Sala de Juntas B (Este)</option>
          </select>
        </div>

        <div className="mt-3">
          <label className="block text-[11px] font-semibold uppercase text-slate-400">
            Participantes ({selectedIds.length}/4)
          </label>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {profileList.map((agent) => {
              const checked = selectedIds.includes(agent.id);
              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => toggleParticipant(agent.id)}
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[11px] font-semibold transition ${
                    checked
                      ? 'border-emerald-500 bg-emerald-950/60 text-emerald-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-sm"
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
            className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            Iniciar Reunión
          </button>
          <button
            type="button"
            onClick={() => stepSimulation(5)}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            Avanzar +5 Ticks
          </button>
        </div>
      </form>

      {/* Active Meetings & Minutes */}
      <div className="space-y-4 lg:col-span-2">
        {meetings.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-900/40 text-center">
            <Users className="h-8 w-8 text-slate-600" />
            <p className="mt-2 text-sm font-semibold text-slate-300">
              No hay reuniones activas todavía
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Convoca de 2 a 4 agentes para debatir por turnos y generar una Minuta Automática.
            </p>
          </div>
        ) : (
          [...meetings].reverse().map((meeting) => (
            <article
              key={meeting.id}
              className="rounded-xl border border-slate-800 bg-slate-900/80 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-white">
                    {meeting.topic}
                  </h3>
                  <p className="text-xs text-slate-400">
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
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold uppercase ${
                    meeting.status === 'completed'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-amber-500 text-slate-950'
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
                    className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 text-xs"
                  >
                    <span className="font-bold text-amber-300">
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
