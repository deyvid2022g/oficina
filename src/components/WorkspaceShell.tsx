'use client';

import { useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useOfficeStore } from '@/store/office-store';
import { TopHudBar } from './hud/TopHudBar';
import { KanbanBoard } from './kanban/KanbanBoard';
import { MeetingPanel } from './meetings/MeetingPanel';
import { OrgChartPanel } from './org/OrgChartPanel';
import { AgentInspectorModal } from './modals/AgentInspectorModal';

const OfficeScene = dynamic(
  () => import('./scene/OfficeScene').then((mod) => mod.OfficeScene),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center bg-slate-950 text-sm text-slate-400">
        Cargando oficina 3D estilo LEGO...
      </div>
    ),
  },
);

export function WorkspaceShell() {
  const activePanel = useOfficeStore((s) => s.activePanel);
  const mode = useOfficeStore((s) => s.bridgeStatus.mode);
  const running = useOfficeStore((s) => s.bridgeStatus.running);
  const speed = useOfficeStore((s) => s.bridgeStatus.speed);
  const stepSimulation = useOfficeStore((s) => s.stepSimulation);
  const hydrateFromBrowserStorage = useOfficeStore(
    (s) => s.hydrateFromBrowserStorage,
  );

  // Restore saved mode (auto-reconnect to Puente Real) and saved state on browser load
  useEffect(() => {
    hydrateFromBrowserStorage();
  }, [hydrateFromBrowserStorage]);

  // Automatic deterministic tick loop in Simulation Mode when playing
  useEffect(() => {
    if (mode !== 'simulation' || !running) {
      return;
    }
    const intervalMs = Math.max(400, Math.round(1800 / speed));
    const timer = setInterval(() => {
      stepSimulation(1);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [mode, running, speed, stepSimulation]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <TopHudBar />

      <main className="relative flex-1 overflow-auto">
        <div
          className={
            activePanel === 'office'
              ? 'h-full w-full'
              : 'pointer-events-none fixed inset-0 -z-10 opacity-0'
          }
          aria-hidden={activePanel !== 'office'}
        >
          <OfficeScene />
        </div>
        {activePanel === 'kanban' && <KanbanBoard />}
        {activePanel === 'meetings' && <MeetingPanel />}
        {activePanel === 'org' && <OrgChartPanel />}
      </main>

      <AgentInspectorModal />
    </div>
  );
}
