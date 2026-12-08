'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Crown,
  FileBarChart2,
  FolderGit2,
  Footprints,
  ListChecks,
  Send,
  X,
} from 'lucide-react';
import { AGENT_PROFILES, type RunnerProvider } from '@shared/index';
import { useOfficeStore } from '@/store/office-store';

export function CeoDirectivePanel() {
  const profiles = useOfficeStore((s) => s.profiles);
  const activeDirective = useOfficeStore((s) => s.activeDirective);
  const escalations = useOfficeStore((s) => s.escalations);
  const latestReport = useOfficeStore((s) => s.latestReport);
  const submitCeoIdea = useOfficeStore((s) => s.submitCeoIdea);
  const requestCeoReport = useOfficeStore((s) => s.requestCeoReport);
  const resolveEscalation = useOfficeStore((s) => s.resolveEscalation);
  const selectAgent = useOfficeStore((s) => s.selectAgent);

  const [idea, setIdea] = useState('');
  const [projectPath, setProjectPath] = useState('');
  const [provider, setProvider] = useState<RunnerProvider>('ollama');
  const [showFolderInput, setShowFolderInput] = useState(false);
  const [showPlanPopover, setShowPlanPopover] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportFilter, setReportFilter] = useState<'all' | 'done' | 'bugs' | 'active'>('all');
  const [copied, setCopied] = useState(false);

  // Persist project folder & preferred provider across page refreshes
  useEffect(() => {
    try {
      const savedPath = window.localStorage.getItem('legoagent.projectPath');
      const savedProv = window.localStorage.getItem('legoagent.provider') as
        | RunnerProvider
        | null;
      if (savedPath) setProjectPath(savedPath);
      if (
        savedProv === 'cursor' ||
        savedProv === 'antigravity' ||
        savedProv === 'both' ||
        savedProv === 'ollama'
      ) {
        setProvider(savedProv);
      }
    } catch {
      // Ignore storage issues
    }
  }, []);

  const updateProjectPath = (val: string) => {
    setProjectPath(val);
    try {
      window.localStorage.setItem('legoagent.projectPath', val);
    } catch {
      // Ignore
    }
  };

  const updateProvider = (val: RunnerProvider) => {
    setProvider(val);
    try {
      window.localStorage.setItem('legoagent.provider', val);
    } catch {
      // Ignore
    }
  };

  const pendingEscalations = escalations.filter((e) => e.status === 'pending');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!idea.trim()) return;
    submitCeoIdea(idea.trim(), projectPath.trim() || undefined, provider);
    setIdea('');
    setShowPlanPopover(true);
  };

  const handleRequestReport = () => {
    requestCeoReport();
    setShowReportModal(true);
  };

  const handleCopyMarkdown = async () => {
    if (!latestReport) return;
    try {
      await navigator.clipboard.writeText(latestReport.markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission issues
    }
  };

  const currentStep = activeDirective
    ? activeDirective.steps[activeDirective.currentStepIndex]
    : null;
  const currentOwner = currentStep
    ? (profiles[currentStep.ownerId] ?? AGENT_PROFILES.developer)
    : null;

  return (
    <>
      {/* Sleek Bottom-Center Command Dock (keeps 3D office 100% unobstructed) */}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-20 flex w-full max-w-2xl -translate-x-1/2 flex-col items-center gap-2 px-4">
        {/* Critical Owner Alert Toast (only appears when truly needed) */}
        {pendingEscalations.length > 0 && (
          <div className="pointer-events-auto flex w-full items-center justify-between gap-3 rounded-xl border border-red-500/60 bg-slate-950/95 px-3.5 py-2 text-xs shadow-2xl backdrop-blur">
            <div className="flex min-w-0 items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
              <div className="min-w-0">
                <p className="truncate font-bold text-white">
                  {pendingEscalations[0]!.title}
                </p>
                <p className="truncate text-[11px] text-slate-300">
                  {pendingEscalations[0]!.reason}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  resolveEscalation(pendingEscalations[0]!.id, 'approved')
                }
                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-500"
              >
                Autorizar
              </button>
              <button
                type="button"
                onClick={() =>
                  resolveEscalation(pendingEscalations[0]!.id, 'rejected')
                }
                className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-500"
              >
                Rechazar
              </button>
            </div>
          </div>
        )}

        {/* Expandable Active Plan Popover */}
        {showPlanPopover && activeDirective && (
          <div className="pointer-events-auto w-full rounded-2xl border border-slate-700/80 bg-slate-950/95 p-3 text-xs shadow-2xl backdrop-blur">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div className="min-w-0">
                <p className="truncate font-bold text-white">
                  {activeDirective.idea}
                </p>
                {activeDirective.projectPath && (
                  <p className="truncate font-mono text-[10px] text-sky-400">
                    {activeDirective.projectPath}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowPlanPopover(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2 grid max-h-40 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
              {activeDirective.steps.map((step) => {
                const owner =
                  profiles[step.ownerId] ?? AGENT_PROFILES.developer;
                const isCurrent =
                  step.status === 'in_progress' || step.status === 'handoff';
                return (
                  <button
                    key={step.order}
                    type="button"
                    onClick={() => selectAgent(step.ownerId)}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] transition ${
                      isCurrent
                        ? 'border border-amber-400/60 bg-amber-500/15 text-white'
                        : step.status === 'completed'
                          ? 'bg-emerald-950/40 text-emerald-300'
                          : 'bg-slate-900/70 text-slate-400 hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: owner.legoColors.torso }}
                      />
                      <span className="truncate font-semibold">
                        {step.order}. {owner.displayName}
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px]">
                      {step.status === 'completed' && (
                        <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                      )}
                      {step.status === 'handoff' && (
                        <Footprints className="h-3 w-3 text-amber-300" />
                      )}
                      {step.status === 'in_progress' && 'activo'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Optional Folder Input Row (only visible when toggled) */}
        {showFolderInput && (
          <div className="pointer-events-auto flex w-full items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-950/95 px-3 py-1.5 text-xs shadow-xl backdrop-blur">
            <FolderGit2 className="h-4 w-4 shrink-0 text-sky-400" />
            <input
              type="text"
              value={projectPath}
              onChange={(e) => updateProjectPath(e.target.value)}
              placeholder="Ruta de carpeta del proyecto (ej. C:\Users\USUARIO\proyectos\cuaderno)"
              className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            {projectPath && (
              <button
                type="button"
                onClick={() => updateProjectPath('')}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Main Floating Command Pill */}
        <form
          onSubmit={handleSubmit}
          className="pointer-events-auto flex w-full items-center gap-2 rounded-2xl border border-slate-700/80 bg-slate-950/90 p-1.5 shadow-2xl backdrop-blur-md focus-within:border-amber-400/70"
        >
          <button
            type="button"
            onClick={() => selectAgent('ai_ceo')}
            title="Hablar con el AI CEO"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-red-600 to-amber-500 text-white shadow hover:brightness-110"
          >
            <Crown className="h-4 w-4" />
          </button>

          <input
            type="text"
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="Dile al AI CEO qué hacer (ej. continuar app cuaderno: contenido, ventas y código)..."
            className="min-w-0 flex-1 bg-transparent px-1 text-xs text-white placeholder:text-slate-400 focus:outline-none"
          />

          {/* Compact Active Plan Pill */}
          {activeDirective && (
            <button
              type="button"
              onClick={() => setShowPlanPopover((v) => !v)}
              title="Ver progreso del plan"
              className="hidden items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25 sm:inline-flex"
            >
              <ListChecks className="h-3.5 w-3.5" />
              {Math.min(
                activeDirective.currentStepIndex + 1,
                activeDirective.steps.length,
              )}
              /{activeDirective.steps.length}
              {currentOwner && (
                <span className="max-w-[80px] truncate text-[10px] text-amber-100/80">
                  · {currentOwner.displayName}
                </span>
              )}
            </button>
          )}

          {/* Toggle Project Folder Button */}
          <button
            type="button"
            onClick={() => setShowFolderInput((v) => !v)}
            title="Vincular carpeta de proyecto existente"
            className={`rounded-lg p-1.5 transition ${
              showFolderInput || projectPath
                ? 'bg-sky-500/20 text-sky-300'
                : 'text-slate-400 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <FolderGit2 className="h-4 w-4" />
          </button>

          {/* Compact Provider Selector */}
          <select
            value={provider}
            onChange={(e) => updateProvider(e.target.value as RunnerProvider)}
            title="Motor de ejecución"
            className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-300 focus:outline-none"
          >
            <option value="ollama">Ollama ($0)</option>
            <option value="antigravity">Antigravity</option>
            <option value="cursor">Cursor</option>
            <option value="both">AGY + Cursor</option>
          </select>

          {/* CEO Executive Report Button */}
          <button
            type="button"
            onClick={handleRequestReport}
            title="Pedir Reporte Ejecutivo al AI CEO"
            className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-amber-300 hover:bg-slate-800"
          >
            <FileBarChart2 className="h-4 w-4" />
          </button>

          <button
            type="submit"
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl bg-amber-400 px-3 text-xs font-bold text-slate-950 hover:bg-amber-300"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>

      {/* Executive CEO Report Modal */}
      {showReportModal && latestReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Reporte Ejecutivo del AI CEO"
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/40 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Crown className="h-5 w-5 text-amber-400" />
                <div>
                  <h3 className="text-sm font-extrabold text-white">
                    {latestReport.headline}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Reporte ejecutivo generado bajo demanda por AI CEO
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <p className="text-[10px] uppercase text-slate-400">Personal</p>
                  <p className="mt-1 text-lg font-black text-white">
                    {latestReport.kpis.totalAgents}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <p className="text-[10px] uppercase text-slate-400">Activos</p>
                  <p className="mt-1 text-lg font-black text-emerald-400">
                    {latestReport.kpis.activeAgents}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <p className="text-[10px] uppercase text-slate-400">DONE</p>
                  <p className="mt-1 text-lg font-black text-sky-400">
                    {latestReport.kpis.tasksDone}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <p className="text-[10px] uppercase text-slate-400">Alertas</p>
                  <p className="mt-1 text-lg font-black text-amber-400">
                    {latestReport.kpis.pendingEscalations}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
                <h4 className="font-bold uppercase text-amber-300">
                  Estado de Proyecto
                </h4>
                <p className="mt-1 text-slate-200">
                  {latestReport.projectSummary}
                </p>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
                <h4 className="font-bold uppercase text-slate-300">
                  Desglose por Departamento
                </h4>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {latestReport.departmentBreakdown.map((d) => (
                    <div
                      key={d.departmentId}
                      className="flex items-center justify-between rounded-lg bg-slate-900 px-3 py-1.5"
                    >
                      <span className="font-semibold text-white">{d.name}</span>
                      <span className="font-mono text-[11px] text-slate-300">
                        {d.activeCount}/{d.headcount} activos
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold uppercase text-amber-300">
                    Catálogo de Entregables, Errores y Áreas ({(latestReport.workItems ?? []).length})
                  </h4>
                  <div className="flex items-center gap-1 text-[10px]">
                    {(
                      [
                        ['all', 'Todos'],
                        ['done', 'DONE'],
                        ['bugs', 'Errores'],
                        ['active', 'En Curso'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setReportFilter(key)}
                        className={`rounded-md px-2 py-0.5 font-bold transition ${
                          reportFilter === key
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-900 text-slate-400 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-3 space-y-2.5">
                  {(latestReport.workItems ?? [])
                    .filter((item) => {
                      if (reportFilter === 'done') return item.status === 'DONE';
                      if (reportFilter === 'bugs') return item.isBugFix;
                      if (reportFilter === 'active') return item.status !== 'DONE';
                      return true;
                    })
                    .map((item) => (
                      <article
                        key={item.taskId}
                        className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h5 className="font-extrabold text-white">
                            {item.title}
                          </h5>
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                              item.status === 'DONE'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-blue-500/20 text-blue-300'
                            }`}
                          >
                            {item.status} · {item.ownerName}
                          </span>
                        </div>

                        <p className="text-[11px] text-slate-200">
                          <strong className="text-sky-300">Trabajo hecho:</strong>{' '}
                          {item.workDone}
                        </p>
                        <p className="text-[11px] text-slate-200">
                          <strong className={item.isBugFix ? 'text-red-300' : 'text-slate-400'}>
                            Error / problema:
                          </strong>{' '}
                          {item.errorFixed}
                        </p>
                        <p className="text-[11px] text-slate-300">
                          <strong className="text-emerald-300">Cómo se corrigió:</strong>{' '}
                          {item.howFixed}
                        </p>
                        <div className="flex flex-wrap items-center gap-1 pt-1">
                          <span className="text-[10px] font-bold uppercase text-slate-400">
                            Áreas:
                          </span>
                          {item.areasPassed.map((area, idx) => (
                            <span
                              key={`${item.taskId}-area-${idx}`}
                              className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] font-semibold text-amber-200"
                            >
                              {idx > 0 && <span className="text-slate-500">→</span>}
                              {area}
                            </span>
                          ))}
                        </div>
                      </article>
                    ))}
                  {(latestReport.workItems ?? []).length === 0 && (
                    <p className="text-slate-500">
                      Aún no hay entregables registrados en el Kanban.
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-800 bg-slate-950 px-5 py-3">
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <Copy className="h-3.5 w-3.5" />
                {copied ? '¡Copiado!' : 'Copiar Markdown'}
              </button>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="rounded-lg bg-amber-400 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
