'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  FileBarChart2,
  Footprints,
  ListChecks,
  Send,
  X,
} from 'lucide-react';
import { AGENT_PROFILES } from '@shared/index';
import { readAgentEngine, readWorkspacePath } from '@/lib/agent-engine-prefs';
import { useOfficeStore } from '@/store/office-store';

export function CeoDirectivePanel() {
  const profiles = useOfficeStore((s) => s.profiles);
  const activeDirective = useOfficeStore((s) => s.activeDirective);
  const escalations = useOfficeStore((s) => s.escalations);
  const latestReport = useOfficeStore((s) => s.latestReport);
  const submitCeoIdea = useOfficeStore((s) => s.submitCeoIdea);
  const runFounderDelivery = useOfficeStore((s) => s.runFounderDelivery);
  const requestCeoReport = useOfficeStore((s) => s.requestCeoReport);
  const resolveEscalation = useOfficeStore((s) => s.resolveEscalation);
  const selectAgent = useOfficeStore((s) => s.selectAgent);

  const [idea, setIdea] = useState('');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [showPlanPopover, setShowPlanPopover] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportFilter, setReportFilter] = useState<'all' | 'done' | 'bugs' | 'active'>('all');
  const [copied, setCopied] = useState(false);

  // Keyboard shortcut 'H' to toggle Cinema / Zen mode (collapse bottom dock)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'h') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pendingEscalations = escalations.filter((e) => e.status === 'pending');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = idea.trim();
    if (!clean) return;
    const workspace = readWorkspacePath();
    const ceoEngine = readAgentEngine('ai_ceo', 'executive');
    if (workspace) {
      void runFounderDelivery(clean);
    } else {
      submitCeoIdea(clean, undefined, ceoEngine.provider);
    }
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

  const activeSteps = activeDirective
    ? activeDirective.steps.filter(
        (s) => s.status === 'in_progress' || s.status === 'handoff' || s.status === 'rework',
      )
    : [];
  const reworkStep = activeDirective
    ? activeDirective.steps.find((s) => s.status === 'rework') ?? null
    : null;
  const completedStepsCount = activeDirective
    ? activeDirective.steps.filter((s) => s.status === 'completed').length
    : 0;
  const currentStep =
    reworkStep ??
    activeSteps[0] ??
    (activeDirective
      ? activeDirective.steps[activeDirective.currentStepIndex]
      : null);
  const currentOwner = currentStep
    ? (profiles[currentStep.ownerId] ?? AGENT_PROFILES.developer)
    : null;

  return (
    <>
      {/* Collapsible Bottom-Center Command Dock (No backdrop-blur over WebGL) */}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-20 flex w-full max-w-2xl -translate-x-1/2 flex-col items-center gap-2 px-4">
        {/* Collapse / Expand Cinema Mode Handle */}
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          aria-expanded={!dockCollapsed}
          aria-label={dockCollapsed ? 'Mostrar barra de comandos del CEO' : 'Ocultar barra de comandos del CEO'}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950/95 px-3 py-1 text-[11px] font-semibold text-slate-200 shadow-lg transition-colors hover:border-slate-500 hover:text-white"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5 text-amber-400" />
              <span>Mostrar controles (H)</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              <span>Ocultar controles</span>
            </>
          )}
        </button>

        {!dockCollapsed && (
          <>

            {/* Critical Owner Alert Toast */}
            {pendingEscalations.length > 0 && (
              <div className="pointer-events-auto flex w-full items-center justify-between gap-3 rounded-xl border border-red-500/60 bg-slate-950/95 px-3.5 py-2.5 text-xs shadow-2xl">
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
                    className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-500"
                  >
                    Autorizar
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      resolveEscalation(pendingEscalations[0]!.id, 'rejected')
                    }
                    className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-red-500"
                  >
                    Rechazar
                  </button>
                </div>
              </div>
            )}

            {/* Expandable Active Plan Popover */}
            {showPlanPopover && activeDirective && (
              <div className="pointer-events-auto w-full rounded-xl border border-slate-700 bg-slate-950/95 p-3.5 text-xs shadow-2xl">
                <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate font-bold text-white">
                        {activeDirective.idea}
                      </p>
                      {activeSteps.length > 1 && (
                        <span className="shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                          {activeSteps.length} en paralelo
                        </span>
                      )}
                      {reworkStep && (
                        <span className="shrink-0 rounded bg-red-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-red-300">
                          Devolución activa
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      Flujo: CEO delega → Equipo en paralelo → Revisión SI/NO (con devolución) → Docs → Aprobación final CEO
                    </p>
                    {activeDirective.projectPath && (
                      <p className="truncate font-mono text-[10px] text-sky-400">
                        {activeDirective.projectPath}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label="Cerrar detalle del plan"
                    onClick={() => setShowPlanPopover(false)}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-2.5 grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                  {activeDirective.steps.map((step) => {
                    const owner =
                      profiles[step.ownerId] ?? AGENT_PROFILES.developer;
                    const isRework = step.status === 'rework';
                    const isCurrent =
                      step.status === 'in_progress' || step.status === 'handoff';
                    const isCeoFinal = step.stage === 'ceo_approval';
                    return (
                      <button
                        key={step.order}
                        type="button"
                        onClick={() => selectAgent(step.ownerId)}
                        title={step.reviewNotes ?? step.title}
                        className={`flex flex-col gap-0.5 rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                          isRework
                            ? 'border-red-500/60 bg-red-950/40 text-red-100'
                            : isCurrent
                              ? 'border-amber-400/50 bg-amber-500/15 text-white'
                              : step.status === 'completed'
                                ? 'border-emerald-900/60 bg-emerald-950/35 text-emerald-300'
                                : isCeoFinal
                                  ? 'border-amber-500/30 bg-[#141A2C] text-amber-200/80 hover:border-amber-400/60'
                                  : 'border-slate-800 bg-[#111A2C] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="flex items-center gap-2 truncate">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-sm"
                              style={{ backgroundColor: owner.legoColors.torso }}
                            />
                            <span className="truncate font-semibold">
                              {step.order}. {owner.displayName}
                              {isCeoFinal ? ' (Cierre)' : ''}
                            </span>
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px]">
                            {step.status === 'completed' && (
                              <>
                                <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                                {step.reviewVerdict === 'approved' && 'SI'}
                              </>
                            )}
                            {step.status === 'rework' && (
                              <span className="font-bold text-red-300">
                                NO · Devuelto{step.reworkCount ? ` ×${step.reworkCount}` : ''}
                              </span>
                            )}
                            {step.status === 'handoff' && (
                              <Footprints className="h-3 w-3 text-amber-300" />
                            )}
                            {step.status === 'in_progress' &&
                              (step.stage === 'review_gate'
                                ? 'auditando'
                                : isCeoFinal
                                  ? 'aprobando'
                                  : 'activo')}
                          </span>
                        </div>
                        {step.reviewNotes && (
                          <span className="truncate text-[10px] text-slate-300/85">
                            {step.reviewNotes}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}


            {/* Main Floating Command Bar */}
            <form
              onSubmit={handleSubmit}
              className="pointer-events-auto flex w-full items-center gap-2 rounded-xl border border-slate-700 bg-slate-950/95 p-1.5 shadow-2xl ring-1 ring-white/5 focus-within:border-amber-400/70"
            >
              <button
                type="button"
                onClick={() => selectAgent('ai_ceo')}
                aria-label="Hablar con el AI CEO"
                title="Hablar con el AI CEO"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-400 text-slate-950 transition-colors hover:bg-amber-300"
              >
                <Crown className="h-4 w-4" />
              </button>

              <input
                type="text"
                aria-label="Instrucción para el AI CEO"
                value={idea}
                onChange={(e) => setIdea(e.target.value)}
                placeholder="Indica una directiva al AI CEO (ej. diseñar landing, auditar seguridad)..."
                className="min-w-0 flex-1 bg-transparent px-1.5 text-xs text-white placeholder:text-slate-400 focus:outline-none"
              />

              {activeDirective && (
                <button
                  type="button"
                  onClick={() => setShowPlanPopover((v) => !v)}
                  title="Ver progreso del plan"
                  className={`hidden items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] font-semibold tabular-nums transition-colors sm:inline-flex ${
                    reworkStep
                      ? 'border-red-400/50 bg-red-500/20 text-red-200 hover:bg-red-500/30'
                      : 'border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  }`}
                >
                  <ListChecks className="h-3.5 w-3.5" />
                  {completedStepsCount}/{activeDirective.steps.length}
                  {reworkStep ? (
                    <span className="max-w-[92px] truncate font-sans text-[10px] text-red-200">
                      · Devolución
                    </span>
                  ) : activeSteps.length > 1 ? (
                    <span className="max-w-[92px] truncate font-sans text-[10px] text-sky-200">
                      · {activeSteps.length} en paralelo
                    </span>
                  ) : (
                    currentOwner && (
                      <span className="max-w-[84px] truncate font-sans text-[10px] text-amber-100/80">
                        · {currentOwner.displayName}
                      </span>
                    )
                  )}
                </button>
              )}


              <button
                type="button"
                onClick={handleRequestReport}
                aria-label="Pedir reporte ejecutivo al AI CEO"
                title="Pedir Reporte Ejecutivo al AI CEO"
                className="rounded-lg border border-slate-800 bg-[#111A2C] p-1.5 text-amber-300 transition-colors hover:bg-slate-800"
              >
                <FileBarChart2 className="h-4 w-4" />
              </button>

              <button
                type="submit"
                aria-label="Enviar directiva al AI CEO"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-amber-400 px-3 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-300"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </>
        )}
      </div>

      {/* Executive CEO Report Modal */}
      {showReportModal && latestReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Reporte Ejecutivo del AI CEO"
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#0F172A] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Crown className="h-5 w-5 text-amber-400" />
                <div>
                  <h3 className="text-sm font-bold text-white">
                    {latestReport.headline}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Reporte ejecutivo generado bajo demanda por AI CEO
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Cerrar reporte ejecutivo"
                onClick={() => setShowReportModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3">
                  <p className="text-[11px] text-slate-400">Personal</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-white">
                    {latestReport.kpis.totalAgents}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3">
                  <p className="text-[11px] text-slate-400">Activos</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-400">
                    {latestReport.kpis.activeAgents}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3">
                  <p className="text-[11px] text-slate-400">Completadas</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-sky-400">
                    {latestReport.kpis.tasksDone}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3">
                  <p className="text-[11px] text-slate-400">Alertas</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-400">
                    {latestReport.kpis.pendingEscalations}
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
                <h4 className="font-semibold text-amber-300">
                  Estado de Proyecto
                </h4>
                <p className="mt-1 text-slate-200">
                  {latestReport.projectSummary}
                </p>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
                <h4 className="font-semibold text-slate-200">
                  Desglose por Departamento
                </h4>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {latestReport.departmentBreakdown.map((d) => (
                    <div
                      key={d.departmentId}
                      className="flex items-center justify-between rounded-lg bg-[#111A2C] px-3 py-1.5"
                    >
                      <span className="font-semibold text-white">{d.name}</span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-300">
                        {d.activeCount}/{d.headcount} activos
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#0B1220] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-semibold text-amber-300">
                    Catálogo de Entregables ({(latestReport.workItems ?? []).length})
                  </h4>
                  <div className="flex items-center gap-1 text-[11px]">
                    {(
                      [
                        ['all', 'Todos'],
                        ['done', 'Listos'],
                        ['bugs', 'Errores'],
                        ['active', 'En curso'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setReportFilter(key)}
                        className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${
                          reportFilter === key
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-[#111A2C] text-slate-400 hover:text-white'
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
                        className="space-y-1.5 rounded-lg border border-slate-800 bg-[#111A2C] p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h5 className="font-bold text-white">{item.title}</h5>
                          <span className="font-mono text-[11px] text-slate-400">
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
                        <p className="pt-1 text-[11px] text-slate-400">
                          Áreas: {item.areasPassed.join(' → ')}
                        </p>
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

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 bg-[#0B1220] px-5 py-3">
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#111A2C] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <Copy className="h-3.5 w-3.5" />
                {copied ? 'Copiado' : 'Copiar Markdown'}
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
