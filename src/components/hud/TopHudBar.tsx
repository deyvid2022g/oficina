'use client';

import {
  Building2,
  Camera,
  Crown,
  HardDrive,
  Kanban,
  Pause,
  Play,
  Radio,
  RotateCcw,
  ShieldAlert,
  StepForward,
  Target,
  Users,
  Video,
} from 'lucide-react';
import {
  useOfficeStore,
  type ActivePanel,
  type CameraMode,
} from '@/store/office-store';

export function TopHudBar() {
  const tick = useOfficeStore((s) => s.tick);
  const bridgeStatus = useOfficeStore((s) => s.bridgeStatus);
  const agents = useOfficeStore((s) => s.agents);
  const tasks = useOfficeStore((s) => s.tasks);
  const activePanel = useOfficeStore((s) => s.activePanel);
  const cameraMode = useOfficeStore((s) => s.cameraMode);
  const wsConnectionState = useOfficeStore((s) => s.wsConnectionState);
  const wsError = useOfficeStore((s) => s.wsError);

  const setActivePanel = useOfficeStore((s) => s.setActivePanel);
  const setCameraMode = useOfficeStore((s) => s.setCameraMode);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const togglePlay = useOfficeStore((s) => s.togglePlay);
  const toggleAutoSprint = useOfficeStore((s) => s.toggleAutoSprint);
  const stepSimulation = useOfficeStore((s) => s.stepSimulation);
  const resetSimulation = useOfficeStore((s) => s.resetSimulation);
  const triggerScenario = useOfficeStore((s) => s.triggerScenario);
  const setMode = useOfficeStore((s) => s.setMode);

  const agentList = Object.values(agents);
  const activeCount = agentList.filter((a) => a.consumesTokens).length;
  const openTasksCount = tasks.filter((t) => t.column !== 'DONE').length;
  const isFocusMode = bridgeStatus.autoSprintEnabled === false;

  const navItems: Array<{
    id: ActivePanel;
    label: string;
    badge?: number;
    icon: React.ReactNode;
  }> = [
    { id: 'office', label: 'Oficina 3D', icon: <Building2 className="h-3.5 w-3.5" /> },
    {
      id: 'kanban',
      label: 'Kanban',
      badge: openTasksCount,
      icon: <Kanban className="h-3.5 w-3.5" />,
    },
    { id: 'meetings', label: 'Juntas', icon: <Video className="h-3.5 w-3.5" /> },
    {
      id: 'org',
      label: 'Equipo / RRHH',
      badge: agentList.length,
      icon: <Users className="h-3.5 w-3.5" />,
    },
  ];

  const cameraOptions: Array<{ id: CameraMode; label: string }> = [
    { id: 'orbit', label: 'Libre' },
    { id: 'first_person', label: '1ª' },
    { id: 'second_person', label: '2ª' },
    { id: 'third_person', label: '3ª' },
  ];

  return (
    <header className="z-30 border-b border-slate-800/80 bg-slate-950/90 shadow-lg backdrop-blur-md">
      <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-2.5 px-4 py-2">
        {/* Brand + Live Status */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 font-black text-slate-950 shadow">
            LC
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-extrabold tracking-tight text-white">
                LegoAgent Corp
              </h1>
              <span
                title="Estado persistido automáticamente"
                className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300"
              >
                <HardDrive className="h-2.5 w-2.5" />
                Auto-guardado
              </span>
            </div>
            <p className="text-[10px] text-slate-400">
              <span className="font-semibold text-emerald-400">
                {activeCount} activos
              </span>{' '}
              · {agentList.length - activeCount} en espera · Tick {tick}
            </p>
          </div>
        </div>

        {/* Center Segmented Navigation + Camera POV */}
        <div className="flex flex-wrap items-center gap-2">
          <nav className="flex items-center gap-0.5 rounded-xl border border-slate-800 bg-slate-900/90 p-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePanel(item.id)}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  activePanel === item.id
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
                {typeof item.badge === 'number' && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[9px] font-bold ${
                      activePanel === item.id
                        ? 'bg-blue-500/60 text-white'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {activePanel === 'office' && (
            <div className="flex items-center gap-0.5 rounded-xl border border-slate-800 bg-slate-900/90 p-1">
              <Camera className="mx-1.5 h-3.5 w-3.5 text-sky-400" />
              {cameraOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCameraMode(opt.id)}
                  className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                    cameraMode === opt.id
                      ? 'bg-sky-500 text-slate-950 shadow-sm'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Controls: Dual Mode + Compact Actions + CEO */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Live Real Bridge Status Pill */}
          <button
            type="button"
            onClick={() => setMode('real')}
            title="Reconectar con el puente local (127.0.0.1:55211)"
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-bold transition ${
              wsConnectionState === 'connected'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            <span>
              {wsConnectionState === 'connected'
                ? 'Puente Real Conectado'
                : 'Reconectando Puente...'}
            </span>
          </button>

          {/* Modo Foco: termina lo actual y NO crea sprints automáticos */}
          <button
            type="button"
            onClick={toggleAutoSprint}
            title={
              isFocusMode
                ? 'Modo Foco ACTIVO: al terminar las tareas actuales, el equipo descansa (0 tokens) sin abrir nuevos sprints'
                : 'Activar Modo Foco (terminar lo actual y no crear más sprints automáticos)'
            }
            className={`flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition ${
              isFocusMode
                ? 'border-sky-400 bg-sky-500/20 text-sky-200 shadow-sm'
                : 'border-slate-800 bg-slate-900/90 text-slate-400 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Target className="h-3.5 w-3.5" />
            <span>{isFocusMode ? 'Modo Foco ON' : 'Modo Foco'}</span>
          </button>

          {/* Compact Icon Controls */}
          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900/90 p-1">
            <button
              type="button"
              onClick={togglePlay}
              title={bridgeStatus.running ? 'Pausar' : 'Reanudar'}
              className="rounded-lg p-1.5 text-slate-200 hover:bg-slate-800"
            >
              {bridgeStatus.running ? (
                <Pause className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Play className="h-3.5 w-3.5 text-emerald-400" />
              )}
            </button>
            <button
              type="button"
              onClick={() => stepSimulation(1)}
              title="Avanzar 1 Tick"
              className="rounded-lg p-1.5 text-sky-400 hover:bg-slate-800"
            >
              <StepForward className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => triggerScenario('security_audit_a2a')}
              title="Demo A2A Seguridad"
              className="rounded-lg p-1.5 text-amber-400 hover:bg-slate-800"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => triggerScenario('architecture_meeting')}
              title="Convocar Junta"
              className="rounded-lg p-1.5 text-emerald-400 hover:bg-slate-800"
            >
              <Video className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => resetSimulation(42)}
              title="Reiniciar oficina"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => selectAgent('ai_ceo')}
            className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 px-3 py-1.5 text-xs font-extrabold text-slate-950 shadow hover:brightness-110"
          >
            <Crown className="h-3.5 w-3.5" />
            AI CEO
          </button>
        </div>
      </div>

      {wsError && (
        <div className="border-t border-red-900/60 bg-red-950/80 px-4 py-1 text-center text-[11px] text-red-200">
          {wsError}
        </div>
      )}
    </header>
  );
}
