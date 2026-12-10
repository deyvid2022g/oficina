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
  StepForward,
  Target,
  Users,
  Video,
  Zap,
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
  const meetings = useOfficeStore((s) => s.meetings);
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
  const activeMeetingsCount = meetings.filter((m) => m.status !== 'completed').length;
  const isFocusMode = bridgeStatus.autoSprintEnabled === false;
  const isRealMode = bridgeStatus.mode === 'real';

  const navItems: Array<{
    id: ActivePanel;
    label: string;
    count?: number;
    icon: React.ReactNode;
  }> = [
    { id: 'office', label: 'Oficina 3D', icon: <Building2 className="h-3.5 w-3.5" /> },
    {
      id: 'kanban',
      label: 'Kanban',
      count: openTasksCount,
      icon: <Kanban className="h-3.5 w-3.5" />,
    },
    {
      id: 'meetings',
      label: 'Juntas',
      count: activeMeetingsCount > 0 ? activeMeetingsCount : undefined,
      icon: <Video className="h-3.5 w-3.5" />,
    },
    {
      id: 'org',
      label: 'Equipo',
      count: agentList.length,
      icon: <Users className="h-3.5 w-3.5" />,
    },
    {
      id: 'workspace',
      label: 'Google',
      icon: <HardDrive className="h-3.5 w-3.5" />,
    },
  ];

  const cameraOptions: Array<{ id: CameraMode; label: string; title: string }> = [
    { id: 'orbit', label: 'Libre', title: 'Cámara orbital libre' },
    { id: 'first_person', label: '1ª', title: 'Cámara en primera persona (WASD + arrastrar)' },
    { id: 'second_person', label: '2ª', title: 'Cámara frontal segunda persona' },
    { id: 'third_person', label: '3ª', title: 'Cámara seguimiento tercera persona' },
  ];

  return (
    <header className="z-30 shrink-0 border-b border-slate-800 bg-[#0B1220]">
      <div className="mx-auto flex max-w-[1680px] items-center justify-between gap-2 px-3 py-2.5">
        {/* Zone 1: Brand + quiet tabular status */}
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-400 text-xs font-extrabold tracking-tight text-slate-950">
            LC
          </div>
          <div className="leading-tight">
            <h1 className="whitespace-nowrap text-sm font-bold tracking-tight text-white">
              LegoAgent Corp
            </h1>
            <p className="whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-400">
              <span className="text-emerald-400">{activeCount} activos</span>
              <span aria-hidden="true"> · </span>
              <span>{agentList.length - activeCount} libres</span>
              <span aria-hidden="true"> · </span>
              <span>Tick {tick}</span>
            </p>
          </div>
        </div>

        {/* Zone 2: Clean segmented navigation + Camera POV */}
        <div className="flex min-w-0 items-center gap-2 overflow-x-auto">
          <nav
            aria-label="Vistas principales"
            className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-800 bg-[#111A2C] p-1"
          >
            {navItems.map((item) => {
              const active = activePanel === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={
                    item.id === 'workspace'
                      ? 'Google Drive y Gmail'
                      : item.label
                  }
                  onClick={() => setActivePanel(item.id)}
                  className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && (
                    <span className="font-mono text-[11px] tabular-nums text-slate-400">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {activePanel === 'office' && (
            <div
              role="group"
              aria-label="Modo de cámara"
              className="hidden shrink-0 items-center gap-0.5 rounded-lg border border-slate-800 bg-[#111A2C] p-1 md:flex"
            >
              <Camera className="mx-1.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              {cameraOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.title}
                  onClick={() => setCameraMode(opt.id)}
                  className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                    cameraMode === opt.id
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Zone 3: Simulation controls, Full-Team Sprint, Mode & CEO */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setMode(isRealMode ? 'simulation' : 'real')}
            title={
              isRealMode
                ? 'Conectado a puente local. Clic para volver a Simulación.'
                : 'Simulación local activa. Clic para conectar con puente local (127.0.0.1:55211).'
            }
            className={`hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors xl:flex ${
              isRealMode && wsConnectionState === 'connected'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : isRealMode
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                  : 'border-slate-800 bg-[#111A2C] text-slate-300 hover:border-slate-700 hover:text-white'
            }`}
          >
            <Radio className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isRealMode
                ? wsConnectionState === 'connected'
                  ? 'Puente Real'
                  : 'Conectando...'
                : 'Simulación'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleAutoSprint}
            title={
              isFocusMode
                ? 'Modo Foco ON: al terminar las tareas actuales el equipo espera órdenes (0 tokens).'
                : 'Modo Continuo: el equipo encadena tareas automáticamente. Clic para activar Modo Foco.'
            }
            className={`hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors lg:flex ${
              isFocusMode
                ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                : 'border-slate-800 bg-[#111A2C] text-slate-400 hover:border-slate-700 hover:text-white'
            }`}
          >
            <Target className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isFocusMode ? 'Foco ON' : 'Foco'}</span>
          </button>

          {/* Compact Playback Toolbar (No duplicate meeting or A2A demo buttons) */}
          <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-800 bg-[#111A2C] p-1">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={bridgeStatus.running ? 'Pausar simulación' : 'Reanudar simulación'}
              title={bridgeStatus.running ? 'Pausar simulación' : 'Reanudar simulación'}
              className="rounded-md p-1.5 text-slate-200 transition-colors hover:bg-slate-800"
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
              aria-label="Avanzar 1 tick"
              title="Avanzar 1 Tick"
              className="rounded-md p-1.5 text-sky-400 transition-colors hover:bg-slate-800"
            >
              <StepForward className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => resetSimulation(42)}
              aria-label="Reiniciar oficina"
              title="Reiniciar oficina"
              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Primary Action: Activate ALL 12 Agents Concurrently */}
          <button
            type="button"
            onClick={() => triggerScenario('full_company_sprint')}
            title="Activa todos los departamentos a la vez con revisiones SI/NO (Seguridad, QA, Docs) hasta aprobación final del AI CEO"
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-500/40 bg-emerald-600/20 px-2.5 py-1.5 text-xs font-bold text-emerald-300 transition-colors hover:bg-emerald-600/35 hover:text-emerald-200"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Trabajar Todos</span>
          </button>

          <button
            type="button"
            onClick={() => selectAgent('ai_ceo')}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-300"
          >
            <Crown className="h-3.5 w-3.5" aria-hidden="true" />
            AI CEO
          </button>
        </div>
      </div>

      {wsError && isRealMode && (
        <div className="flex items-center justify-center gap-3 border-t border-amber-900/50 bg-amber-950/70 px-4 py-1 text-[11px] text-amber-200">
          <span>{wsError}</span>
          <button
            type="button"
            onClick={() => setMode('simulation')}
            className="underline hover:text-white"
          >
            Volver a Simulación
          </button>
        </div>
      )}
    </header>
  );
}
