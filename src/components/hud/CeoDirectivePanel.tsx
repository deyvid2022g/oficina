'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  ExternalLink,
  FileBarChart2,
  FolderOpen,
  FolderPlus,
  Footprints,
  HardDrive,
  ListChecks,
  RefreshCw,
  Send,
  Upload,
  X,
} from 'lucide-react';
import { AGENT_PROFILES, type RunnerProvider } from '@shared/index';
import {
  formatDriveProjectPath,
  type DriveProjectFolder,
} from '@/lib/drive-helpers';
import {
  getWorkspaceAccessToken,
  googleWorkspaceSignIn,
  initWorkspaceAuth,
} from '@/lib/google-workspace-auth';
import { useOfficeStore } from '@/store/office-store';

interface PendingDriveConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

export function CeoDirectivePanel() {
  const profiles = useOfficeStore((s) => s.profiles);
  const activeDirective = useOfficeStore((s) => s.activeDirective);
  const escalations = useOfficeStore((s) => s.escalations);
  const latestReport = useOfficeStore((s) => s.latestReport);
  const driveProjectFolder = useOfficeStore((s) => s.driveProjectFolder);
  const setDriveProjectFolder = useOfficeStore((s) => s.setDriveProjectFolder);
  const setActivePanel = useOfficeStore((s) => s.setActivePanel);
  const submitCeoIdea = useOfficeStore((s) => s.submitCeoIdea);
  const requestCeoReport = useOfficeStore((s) => s.requestCeoReport);
  const resolveEscalation = useOfficeStore((s) => s.resolveEscalation);
  const selectAgent = useOfficeStore((s) => s.selectAgent);

  const [idea, setIdea] = useState('');
  const [provider, setProvider] = useState<RunnerProvider>('freellmapi');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [showDrivePicker, setShowDrivePicker] = useState(false);
  const [showPlanPopover, setShowPlanPopover] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportFilter, setReportFilter] = useState<'all' | 'done' | 'bugs' | 'active'>('all');
  const [copied, setCopied] = useState(false);

  // Google Drive picker state
  const [driveAuthed, setDriveAuthed] = useState(false);
  const [driveLoggingIn, setDriveLoggingIn] = useState(false);
  const [driveFolders, setDriveFolders] = useState<DriveProjectFolder[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveBanner, setDriveBanner] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [pendingConfirm, setPendingConfirm] =
    useState<PendingDriveConfirmation | null>(null);
  const [isExecutingDrive, setIsExecutingDrive] = useState(false);

  // Restore saved Google Drive project folder metadata (non-secret) & preferred provider
  useEffect(() => {
    try {
      const savedFolderRaw = window.localStorage.getItem('legoagent.driveFolder');
      if (savedFolderRaw) {
        const parsed = JSON.parse(savedFolderRaw) as DriveProjectFolder;
        if (parsed?.id && parsed?.name) {
          setDriveProjectFolder(parsed);
        }
      }
      const savedProv = window.localStorage.getItem('legoagent.provider') as
        | RunnerProvider
        | null;
      if (
        savedProv === 'freellmapi' ||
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
  }, [setDriveProjectFolder]);

  const loadDriveFolders = useCallback(async () => {
    const token = await getWorkspaceAccessToken();
    if (!token) {
      setDriveAuthed(false);
      return;
    }
    setDriveAuthed(true);
    setDriveLoading(true);
    setDriveError(null);
    try {
      const res = await fetch('/api/workspace/drive?type=folders', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.status === 401) {
        setDriveAuthed(false);
        return;
      }
      if (!res.ok) {
        setDriveError(data.error ?? 'No se pudieron cargar tus carpetas de Drive.');
        return;
      }
      const folders: DriveProjectFolder[] = (data.files ?? []).map(
        (f: { id: string; name: string; webViewLink?: string }) => ({
          id: f.id,
          name: f.name,
          webViewLink: f.webViewLink,
        }),
      );
      setDriveFolders(folders);
    } catch (err) {
      setDriveError(
        err instanceof Error ? err.message : 'Error de red consultando Drive.',
      );
    } finally {
      setDriveLoading(false);
    }
  }, []);

  // Track Google auth state in-memory
  useEffect(() => {
    const unsub = initWorkspaceAuth(
      () => {
        setDriveAuthed(true);
        void loadDriveFolders();
      },
      () => {
        setDriveAuthed(false);
      },
    );
    return () => unsub();
  }, [loadDriveFolders]);

  // Refresh folder list whenever the Drive picker opens while signed in
  useEffect(() => {
    if (showDrivePicker && driveAuthed) {
      void loadDriveFolders();
    }
  }, [showDrivePicker, driveAuthed, loadDriveFolders]);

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

  const updateProvider = (val: RunnerProvider) => {
    setProvider(val);
    try {
      window.localStorage.setItem('legoagent.provider', val);
    } catch {
      // Ignore
    }
  };

  const handleGoogleSignIn = async () => {
    setDriveLoggingIn(true);
    setDriveError(null);
    try {
      await googleWorkspaceSignIn();
      setDriveAuthed(true);
      await loadDriveFolders();
    } catch (err) {
      setDriveError(
        err instanceof Error
          ? err.message
          : 'No se completó el inicio de sesión con Google.',
      );
    } finally {
      setDriveLoggingIn(false);
    }
  };

  const requestCreateDriveFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newFolderName.trim();
    if (!cleanName) {
      setDriveError('Escribe un nombre para la nueva carpeta en Google Drive.');
      return;
    }
    setDriveError(null);
    setPendingConfirm({
      title: 'Crear carpeta de proyecto en Google Drive',
      description: `Se creará la carpeta "${cleanName}" en tu Google Drive y se vinculará como espacio de trabajo de LegoAgent Corp.`,
      confirmLabel: 'Crear carpeta en Drive',
      onConfirm: async () => {
        const token = await getWorkspaceAccessToken();
        if (!token) {
          setDriveAuthed(false);
          return;
        }
        const res = await fetch('/api/workspace/drive', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ kind: 'folder', name: cleanName }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data.error ?? 'No se pudo crear la carpeta en Google Drive.',
          );
        }
        const created: DriveProjectFolder = {
          id: data.file.id,
          name: data.file.name,
          webViewLink: data.file.webViewLink,
        };
        setDriveProjectFolder(created);
        setNewFolderName('');
        setDriveBanner(`Carpeta "${created.name}" creada y vinculada desde Drive.`);
        await loadDriveFolders();
      },
    });
  };

  const requestSaveReportToDrive = () => {
    if (!latestReport) return;
    if (!driveAuthed) {
      setShowReportModal(false);
      setShowDrivePicker(true);
      return;
    }
    const filename = `Reporte-AI-CEO-${new Date().toISOString().slice(0, 10)}.md`;
    const destLabel = driveProjectFolder
      ? `la carpeta "${driveProjectFolder.name}" de Google Drive`
      : 'la raíz de tu Google Drive';

    setPendingConfirm({
      title: 'Guardar reporte ejecutivo en Google Drive',
      description: `Se guardará el archivo "${filename}" dentro de ${destLabel}.`,
      confirmLabel: 'Guardar en Drive',
      onConfirm: async () => {
        const token = await getWorkspaceAccessToken();
        if (!token) {
          setDriveAuthed(false);
          return;
        }
        const res = await fetch('/api/workspace/drive', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: filename,
            content: latestReport.markdown,
            mimeType: 'text/markdown',
            ...(driveProjectFolder?.id
              ? { parentId: driveProjectFolder.id }
              : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data.error ?? 'No se pudo guardar el reporte en Google Drive.',
          );
        }
        setDriveBanner(`Reporte "${filename}" guardado en ${destLabel}.`);
      },
    });
  };

  const handleConfirmDriveAction = async () => {
    if (!pendingConfirm) return;
    setIsExecutingDrive(true);
    try {
      await pendingConfirm.onConfirm();
      setPendingConfirm(null);
    } catch (err) {
      setDriveError(
        err instanceof Error ? err.message : 'Error ejecutando acción en Drive.',
      );
      setPendingConfirm(null);
    } finally {
      setIsExecutingDrive(false);
    }
  };

  const pendingEscalations = escalations.filter((e) => e.status === 'pending');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!idea.trim()) return;
    submitCeoIdea(
      idea.trim(),
      formatDriveProjectPath(driveProjectFolder),
      provider,
    );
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
            {driveBanner && (
              <div className="pointer-events-auto flex w-full items-center justify-between gap-2 rounded-xl border border-emerald-500/50 bg-slate-950/95 px-3.5 py-2 text-xs text-emerald-200 shadow-xl">
                <span className="inline-flex items-center gap-2 truncate">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="truncate">{driveBanner}</span>
                </span>
                <button
                  type="button"
                  aria-label="Cerrar aviso de Google Drive"
                  onClick={() => setDriveBanner(null)}
                  className="text-emerald-300 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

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

            {/* Google Drive Project Folder Picker Popover (Replaces local Windows folder path!) */}
            {showDrivePicker && (
              <div className="pointer-events-auto w-full rounded-xl border border-sky-500/40 bg-slate-950/95 p-3.5 text-xs shadow-2xl">
                <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
                  <div className="flex items-center gap-2">
                    <HardDrive className="h-4 w-4 text-sky-400" />
                    <div>
                      <p className="font-bold text-white">
                        Espacio de trabajo en Google Drive
                      </p>
                      <p className="text-[10px] text-slate-400">
                        Vincula una carpeta de Google Drive para que el equipo trabaje y guarde reportes en la nube
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {driveAuthed && (
                      <button
                        type="button"
                        onClick={() => void loadDriveFolders()}
                        aria-label="Actualizar carpetas de Google Drive"
                        title="Actualizar carpetas"
                        className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setShowDrivePicker(false);
                        setActivePanel('workspace');
                      }}
                      className="rounded-md border border-slate-700 bg-[#111A2C] px-2 py-0.5 text-[10px] font-semibold text-sky-300 hover:bg-slate-800"
                    >
                      Abrir Drive y Gmail
                    </button>
                    <button
                      type="button"
                      aria-label="Cerrar selector de Google Drive"
                      onClick={() => setShowDrivePicker(false)}
                      className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {driveError && (
                  <p className="mt-2 rounded-lg border border-red-500/40 bg-red-950/40 px-2.5 py-1.5 text-[11px] text-red-200">
                    {driveError}
                  </p>
                )}

                {!driveAuthed ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#111A2C] p-3">
                    <p className="text-[11px] text-slate-300">
                      Inicia sesión con Google para seleccionar o crear una carpeta de proyecto en Google Drive.
                    </p>
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={driveLoggingIn}
                      className="gsi-material-button inline-flex items-center gap-2 rounded-md border border-[#747775] bg-white px-3 py-1.5 text-xs font-medium text-[#1F1F1F] transition-colors hover:bg-[#F8FAFD] disabled:opacity-60"
                    >
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        className="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                        <path fill="none" d="M0 0h48v48H0z" />
                      </svg>
                      <span>
                        {driveLoggingIn ? 'Conectando...' : 'Sign in with Google'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="mt-2.5 space-y-2.5">
                    {driveProjectFolder && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-[11px]">
                        <span className="flex items-center gap-2 truncate text-sky-100">
                          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                          <span className="truncate font-semibold">
                            Carpeta activa: {driveProjectFolder.name}
                          </span>
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {driveProjectFolder.webViewLink && (
                            <a
                              href={driveProjectFolder.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label="Abrir carpeta activa en Google Drive"
                              className="text-sky-300 hover:text-white"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => setDriveProjectFolder(null)}
                            className="text-[10px] font-semibold text-slate-300 underline hover:text-white"
                          >
                            Desvincular
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Create a new Google Drive project folder */}
                    <form
                      onSubmit={requestCreateDriveFolder}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        aria-label="Nombre de nueva carpeta en Google Drive"
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        placeholder="Crear nueva carpeta de proyecto en Google Drive..."
                        className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#111A2C] px-2.5 py-1.5 text-[11px] text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-sky-400"
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                        Crear
                      </button>
                    </form>

                    {/* Existing Drive folders list */}
                    <div className="grid max-h-36 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                      {driveLoading && (
                        <p className="col-span-full py-2 text-center text-[11px] text-slate-400">
                          Cargando carpetas de Google Drive...
                        </p>
                      )}
                      {!driveLoading && driveFolders.length === 0 && (
                        <p className="col-span-full rounded-lg border border-dashed border-slate-800 py-2 text-center text-[11px] text-slate-500">
                          No hay carpetas todavía. Crea una arriba para trabajar en Drive.
                        </p>
                      )}
                      {driveFolders.map((folder) => {
                        const selected = driveProjectFolder?.id === folder.id;
                        return (
                          <button
                            key={folder.id}
                            type="button"
                            onClick={() => {
                              setDriveProjectFolder(folder);
                              setShowDrivePicker(false);
                            }}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                              selected
                                ? 'border-sky-400 bg-sky-500/20 text-white'
                                : 'border-slate-800 bg-[#111A2C] text-slate-300 hover:border-slate-600 hover:text-white'
                            }`}
                          >
                            <span className="flex items-center gap-1.5 truncate">
                              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                              <span className="truncate font-medium">
                                {folder.name}
                              </span>
                            </span>
                            {selected && (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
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
                placeholder={
                  driveProjectFolder
                    ? `Directiva para "${driveProjectFolder.name}" en Drive...`
                    : 'Indica una directiva al AI CEO (ej. diseñar landing, auditar seguridad)...'
                }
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

              {/* Google Drive Project Folder Button */}
              <button
                type="button"
                onClick={() => setShowDrivePicker((v) => !v)}
                aria-label="Vincular carpeta de Google Drive"
                title={
                  driveProjectFolder
                    ? `Carpeta en Drive: ${driveProjectFolder.name}`
                    : 'Vincular carpeta de proyecto en Google Drive'
                }
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                  showDrivePicker || driveProjectFolder
                    ? 'border border-sky-400/40 bg-sky-500/20 text-sky-200'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <HardDrive className="h-3.5 w-3.5 shrink-0" />
                {driveProjectFolder ? (
                  <span className="hidden max-w-[84px] truncate sm:inline">
                    {driveProjectFolder.name}
                  </span>
                ) : (
                  <span className="hidden sm:inline">Drive</span>
                )}
              </button>

              <select
                aria-label="Motor de ejecución"
                value={provider}
                onChange={(e) => updateProvider(e.target.value as RunnerProvider)}
                title="Motor de ejecución"
                className="rounded-lg border border-slate-800 bg-[#111A2C] px-2 py-1.5 text-[11px] font-semibold text-slate-300 focus:outline-none"
              >
                <option value="freellmapi">FreeLLMAPI ($0)</option>
                <option value="ollama">Ollama ($0)</option>
                <option value="antigravity">Antigravity</option>
                <option value="cursor">Cursor</option>
                <option value="both">AGY + Cursor</option>
              </select>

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
                    {driveProjectFolder ? ` · Drive: ${driveProjectFolder.name}` : ''}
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
                onClick={requestSaveReportToDrive}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
              >
                <Upload className="h-3.5 w-3.5" />
                {driveAuthed
                  ? driveProjectFolder
                    ? `Guardar en Drive (${driveProjectFolder.name})`
                    : 'Guardar en Google Drive'
                  : 'Conectar Drive para guardar'}
              </button>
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

      {/* Mandatory Explicit Confirmation Modal for Drive folder creation / report upload */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={pendingConfirm.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-[#0F172A] p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/20 text-sky-300">
                <HardDrive className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">
                  {pendingConfirm.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  {pendingConfirm.description}
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isExecutingDrive}
                onClick={() => setPendingConfirm(null)}
                className="rounded-lg border border-slate-700 bg-[#111A2C] px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isExecutingDrive}
                onClick={handleConfirmDriveAction}
                className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-50"
              >
                {isExecutingDrive ? 'Guardando...' : pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
