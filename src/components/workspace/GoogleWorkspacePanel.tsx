'use client';

import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  LogOut,
  Mail,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  getWorkspaceAccessToken,
  googleWorkspaceSignIn,
  googleWorkspaceSignOut,
  initWorkspaceAuth,
} from '@/lib/google-workspace-auth';
import {
  DRIVE_FOLDER_MIME,
  type DriveProjectFolder,
} from '@/lib/drive-helpers';
import { useOfficeStore } from '@/store/office-store';

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
  size?: string;
}

interface GmailMessageItem {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  labelIds: string[];
}

interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
}

function formatDateLabel(raw?: string): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 22);
  return d.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatBytes(size?: string): string {
  if (!size) return '';
  const n = Number(size);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function GoogleWorkspacePanel() {
  const latestReport = useOfficeStore((s) => s.latestReport);
  const requestCeoReport = useOfficeStore((s) => s.requestCeoReport);
  const tasks = useOfficeStore((s) => s.tasks);
  const driveProjectFolder = useOfficeStore((s) => s.driveProjectFolder);
  const setDriveProjectFolder = useOfficeStore((s) => s.setDriveProjectFolder);

  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Drive state
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveFolders, setDriveFolders] = useState<DriveProjectFolder[]>([]);
  const [foldersLoading, setFoldersLoading] = useState(false);
  const [scopeMode, setScopeMode] = useState<'folder' | 'all'>('folder');
  const [newFolderName, setNewFolderName] = useState('');
  const [driveQuery, setDriveQuery] = useState('');
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [newFileName, setNewFileName] = useState('Reporte-LegoAgent-Corp.md');
  const [newFileContent, setNewFileContent] = useState('');

  // Gmail state
  const [gmailMessages, setGmailMessages] = useState<GmailMessageItem[]>([]);
  const [gmailQuery, setGmailQuery] = useState('');
  const [gmailLoading, setGmailLoading] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');

  // Feedback + mandatory confirmation dialog
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] =
    useState<PendingConfirmation | null>(null);
  const [isExecutingAction, setIsExecutingAction] = useState(false);

  const loadDriveFolders = useCallback(async () => {
    const token = await getWorkspaceAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setFoldersLoading(true);
    try {
      const res = await fetch('/api/workspace/drive?type=folders', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.status === 401) {
        setNeedsAuth(true);
        return;
      }
      if (res.ok) {
        const parsed: DriveProjectFolder[] = (data.files ?? []).map(
          (f: DriveFileItem) => ({
            id: f.id,
            name: f.name,
            webViewLink: f.webViewLink,
          }),
        );
        setDriveFolders(parsed);
      }
    } catch {
      // Non-fatal: file list error banner handles connectivity issues
    } finally {
      setFoldersLoading(false);
    }
  }, []);

  const loadDriveFiles = useCallback(
    async (q = '', folderIdOverride?: string | null) => {
      const token = await getWorkspaceAccessToken();
      if (!token) {
        setNeedsAuth(true);
        return;
      }
      setDriveLoading(true);
      setDriveError(null);
      try {
        const params = new URLSearchParams();
        if (q.trim()) {
          params.set('q', q.trim());
        }
        const effectiveFolderId =
          folderIdOverride !== undefined
            ? folderIdOverride
            : scopeMode === 'folder'
              ? driveProjectFolder?.id ?? null
              : null;
        if (effectiveFolderId) {
          params.set('folderId', effectiveFolderId);
        }
        const qs = params.toString() ? `?${params.toString()}` : '';
        const res = await fetch(`/api/workspace/drive${qs}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (res.status === 401) {
          setNeedsAuth(true);
          return;
        }
        if (!res.ok) {
          setDriveError(
            data.error ?? 'Error al cargar archivos de Google Drive.',
          );
          return;
        }
        setDriveFiles(data.files ?? []);
      } catch (err) {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'No se pudo conectar con Google Drive.',
        );
      } finally {
        setDriveLoading(false);
      }
    },
    [driveProjectFolder?.id, scopeMode],
  );

  const loadGmailMessages = useCallback(async (q = '') => {
    const token = await getWorkspaceAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setGmailLoading(true);
    setGmailError(null);
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const res = await fetch(`/api/workspace/gmail${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.status === 401) {
        setNeedsAuth(true);
        return;
      }
      if (!res.ok) {
        setGmailError(data.error ?? 'Error al cargar mensajes de Gmail.');
        return;
      }
      setGmailMessages(data.messages ?? []);
    } catch (err) {
      setGmailError(
        err instanceof Error ? err.message : 'No se pudo conectar con Gmail.',
      );
    } finally {
      setGmailLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = initWorkspaceAuth(
      (authedUser) => {
        setUser(authedUser);
        setNeedsAuth(false);
        void loadDriveFolders();
        void loadDriveFiles();
        void loadGmailMessages();
      },
      () => {
        setUser(null);
        setNeedsAuth(true);
      },
    );
    return () => unsub();
  }, [loadDriveFiles, loadDriveFolders, loadGmailMessages]);

  useEffect(() => {
    if (!needsAuth) {
      void loadDriveFiles(driveQuery);
    }
  }, [driveProjectFolder?.id, scopeMode, needsAuth, loadDriveFiles, driveQuery]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthError(null);
    try {
      const result = await googleWorkspaceSignIn();
      setUser(result.user);
      setNeedsAuth(false);
      await Promise.all([
        loadDriveFolders(),
        loadDriveFiles(),
        loadGmailMessages(),
      ]);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'No se completó el inicio de sesión con Google.',
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await googleWorkspaceSignOut();
    setUser(null);
    setNeedsAuth(true);
    setDriveFiles([]);
    setDriveFolders([]);
    setGmailMessages([]);
    setActionBanner(null);
  };

  const buildReportMarkdown = (): string => {
    if (latestReport?.markdown) {
      return latestReport.markdown;
    }
    requestCeoReport();
    const open = tasks.filter((t) => t.column !== 'DONE').length;
    const done = tasks.filter((t) => t.column === 'DONE').length;
    return [
      '# Reporte Ejecutivo — LegoAgent Corp',
      '',
      `- Tareas abiertas: ${open}`,
      `- Tareas completadas: ${done}`,
      '',
      ...tasks.map(
        (t) =>
          `- [${t.column}] ${t.title} (Responsable: ${t.assigneeId}, Sec: ${t.securityApproved ? 'OK' : 'Pendiente'}, QA: ${t.qaPassed ? 'OK' : 'Pendiente'})`,
      ),
    ].join('\n');
  };

  const handlePrefillDriveReport = () => {
    setNewFileName(
      `Reporte-Ejecutivo-LegoAgent-${new Date().toISOString().slice(0, 10)}.md`,
    );
    setNewFileContent(buildReportMarkdown());
  };

  const handlePrefillGmailReport = () => {
    setEmailTo(user?.email ?? '');
    setEmailSubject(
      `Reporte Ejecutivo LegoAgent Corp (${new Date().toLocaleDateString('es-ES')})`,
    );
    setEmailBody(buildReportMarkdown());
  };

  const requestCreateFolderConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newFolderName.trim();
    if (!cleanName) {
      setDriveError('Escribe un nombre para la nueva carpeta de Google Drive.');
      return;
    }
    setDriveError(null);
    setPendingConfirm({
      title: 'Confirmar creación de carpeta en Google Drive',
      description: `Se creará la carpeta "${cleanName}" en tu Google Drive y se vinculará como espacio de trabajo activo para los agentes.`,
      confirmLabel: 'Crear carpeta en Drive',
      onConfirm: async () => {
        const token = await getWorkspaceAccessToken();
        if (!token) {
          setNeedsAuth(true);
          return;
        }
        const res = await fetch('/api/workspace/drive', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            kind: 'folder',
            name: cleanName,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data.error ?? 'Error al crear la carpeta en Google Drive.',
          );
        }
        const created: DriveProjectFolder = {
          id: data.file.id,
          name: data.file.name,
          webViewLink: data.file.webViewLink,
        };
        setDriveProjectFolder(created);
        setScopeMode('folder');
        setNewFolderName('');
        setActionBanner(
          `Carpeta "${created.name}" creada en Google Drive y vinculada como proyecto activo.`,
        );
        await Promise.all([
          loadDriveFolders(),
          loadDriveFiles('', created.id),
        ]);
      },
    });
  };

  const requestDriveUploadConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newFileName.trim();
    const cleanContent = newFileContent.trim();
    if (!cleanName) {
      setDriveError('Indica un nombre de archivo antes de subirlo a Google Drive.');
      return;
    }
    if (!cleanContent) {
      setDriveError('Escribe contenido o carga el reporte del AI CEO antes de subir.');
      return;
    }
    setDriveError(null);
    const destinationLabel = driveProjectFolder
      ? `la carpeta "${driveProjectFolder.name}" de tu Google Drive`
      : 'la raíz de tu cuenta de Google Drive';
    setPendingConfirm({
      title: 'Confirmar creación de archivo en Google Drive',
      description: `Se creará el archivo "${cleanName}" (${cleanContent.length} caracteres) en ${destinationLabel}.`,
      confirmLabel: 'Subir a Google Drive',
      onConfirm: async () => {
        const token = await getWorkspaceAccessToken();
        if (!token) {
          setNeedsAuth(true);
          return;
        }
        const res = await fetch('/api/workspace/drive', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: cleanName,
            content: cleanContent,
            mimeType: cleanName.endsWith('.md') ? 'text/markdown' : 'text/plain',
            parentId: driveProjectFolder?.id,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error ?? 'Error al crear el archivo en Google Drive.');
        }
        setActionBanner(
          driveProjectFolder
            ? `Archivo "${cleanName}" guardado en Google Drive / ${driveProjectFolder.name}.`
            : `Archivo "${cleanName}" guardado en Google Drive.`,
        );
        setNewFileContent('');
        await loadDriveFiles(driveQuery);
      },
    });
  };

  const requestDriveTrashConfirmation = (file: DriveFileItem) => {
    setPendingConfirm({
      title: 'Mover archivo a la papelera de Google Drive',
      description: `¿Seguro que deseas mover "${file.name}" a la papelera de tu Google Drive?`,
      confirmLabel: 'Mover a papelera',
      destructive: true,
      onConfirm: async () => {
        const token = await getWorkspaceAccessToken();
        if (!token) {
          setNeedsAuth(true);
          return;
        }
        const res = await fetch(
          `/api/workspace/drive?fileId=${encodeURIComponent(file.id)}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data.error ?? 'No se pudo mover el archivo a la papelera.',
          );
        }
        setActionBanner(`"${file.name}" movido a la papelera de Google Drive.`);
        await loadDriveFiles(driveQuery);
      },
    });
  };

  const requestSendEmailConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    const to = emailTo.trim();
    const subject = emailSubject.trim();
    const text = emailBody.trim();
    if (!to || !subject || !text) {
      setGmailError('Completa destinatario, asunto y mensaje antes de enviar.');
      return;
    }
    setGmailError(null);
    setPendingConfirm({
      title: 'Confirmar envío de correo en Gmail',
      description: `Se enviará un correo real desde tu cuenta de Gmail a "${to}" con el asunto "${subject}".`,
      confirmLabel: 'Enviar correo',
      onConfirm: async () => {
        const token = await getWorkspaceAccessToken();
        if (!token) {
          setNeedsAuth(true);
          return;
        }
        const res = await fetch('/api/workspace/gmail', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ to, subject, text }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error ?? 'No se pudo enviar el correo.');
        }
        setActionBanner(`Correo enviado a ${to} a través de Gmail.`);
        setEmailSubject('');
        setEmailBody('');
        await loadGmailMessages(gmailQuery);
      },
    });
  };

  const requestGmailTrashConfirmation = (msg: GmailMessageItem) => {
    setPendingConfirm({
      title: 'Mover correo a la papelera de Gmail',
      description: `¿Seguro que deseas mover el correo "${msg.subject}" (de ${msg.from}) a la papelera de Gmail?`,
      confirmLabel: 'Mover a papelera',
      destructive: true,
      onConfirm: async () => {
        const token = await getWorkspaceAccessToken();
        if (!token) {
          setNeedsAuth(true);
          return;
        }
        const res = await fetch(
          `/api/workspace/gmail?messageId=${encodeURIComponent(msg.id)}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data.error ?? 'No se pudo mover el correo a la papelera.',
          );
        }
        setActionBanner(`Correo "${msg.subject}" movido a la papelera.`);
        await loadGmailMessages(gmailQuery);
      },
    });
  };

  const handleExecuteConfirmed = async () => {
    if (!pendingConfirm) return;
    setIsExecutingAction(true);
    try {
      await pendingConfirm.onConfirm();
      setPendingConfirm(null);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Ocurrió un error al ejecutar la acción.';
      if (pendingConfirm.title.includes('Drive')) {
        setDriveError(msg);
      } else {
        setGmailError(msg);
      }
      setPendingConfirm(null);
    } finally {
      setIsExecutingAction(false);
    }
  };

  if (needsAuth) {
    return (
      <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center p-6">
        <div className="w-full rounded-2xl border border-slate-800 bg-[#111A2C] p-8 text-center shadow-2xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center gap-1 rounded-xl border border-slate-700 bg-[#0B1220]">
            <HardDrive className="h-5 w-5 text-sky-400" />
            <Mail className="h-5 w-5 text-amber-400" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-white">
            Conectar Google Drive y Gmail
          </h2>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-300">
            Inicia sesión con tu cuenta de Google para explorar y guardar
            reportes ejecutivos del AI CEO en Google Drive, consultar tu bandeja
            de Gmail y enviar resúmenes con confirmación previa.
          </p>

          {authError && (
            <div className="mx-auto mt-4 max-w-md rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
              {authError}
            </div>
          )}

          <div className="mt-6 flex justify-center">
            <button
              type="button"
              onClick={handleLogin}
              disabled={isLoggingIn}
              className="gsi-material-button inline-flex items-center gap-3 rounded-md border border-[#747775] bg-white px-4 py-2.5 text-sm font-medium text-[#1F1F1F] shadow-sm transition-colors hover:bg-[#F8FAFD] disabled:opacity-60"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  className="block h-5 w-5"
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
              </span>
              <span>
                {isLoggingIn ? 'Conectando...' : 'Sign in with Google'}
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-full max-w-[1640px] flex-col gap-4 overflow-y-auto bg-[#0B1220] p-4">
      {/* Account header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#111A2C] px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/20 text-sky-300">
            <FolderOpen className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white">
              Google Workspace — Drive y Gmail
            </h2>
            <p className="text-xs text-slate-400">
              Conectado como{' '}
              <span className="font-semibold text-slate-200">
                {user?.displayName ?? user?.email ?? 'Cuenta Google'}
              </span>
              {user?.email ? ` (${user.email})` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void loadDriveFolders();
              void loadDriveFiles(driveQuery);
              void loadGmailMessages(gmailQuery);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar todo
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-red-500/50 hover:text-red-300"
          >
            <LogOut className="h-3.5 w-3.5" />
            Cerrar sesión
          </button>
        </div>
      </div>

      {actionBanner && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-4 py-2 text-xs text-emerald-200">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            {actionBanner}
          </span>
          <button
            type="button"
            aria-label="Cerrar notificación"
            onClick={() => setActionBanner(null)}
            className="text-emerald-300 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 2-Column Drive + Gmail Workspace */}
      <div className="grid flex-1 gap-4 lg:grid-cols-2">
        {/* Column 1: Google Drive */}
        <section className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#111A2C] p-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-bold text-white">Google Drive</h3>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadDriveFiles(driveQuery);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                aria-label="Buscar archivos en Google Drive"
                value={driveQuery}
                onChange={(e) => setDriveQuery(e.target.value)}
                placeholder="Buscar archivo..."
                className="w-40 rounded-lg border border-slate-700 bg-[#0B1220] px-2.5 py-1 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none sm:w-48"
              />
              <button
                type="submit"
                aria-label="Buscar en Drive"
                className="rounded-lg border border-slate-700 bg-[#0B1220] p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>

          {driveError && (
            <p className="rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
              {driveError}
            </p>
          )}

          {/* Active Project Workspace Folder in Google Drive */}
          <div className="space-y-2.5 rounded-lg border border-sky-500/35 bg-[#0B1220] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FolderOpen className="h-4 w-4 text-sky-400" />
                <span className="text-xs font-bold text-white">
                  Carpeta de proyecto activa (reemplaza rutas locales)
                </span>
              </div>
              {driveProjectFolder && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setScopeMode((m) => (m === 'folder' ? 'all' : 'folder'))
                    }
                    className="rounded-md border border-slate-700 bg-[#111A2C] px-2 py-0.5 text-[11px] font-semibold text-sky-300 hover:bg-slate-800"
                  >
                    {scopeMode === 'folder'
                      ? 'Viendo: Carpeta activa'
                      : 'Viendo: Todo Drive'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDriveProjectFolder(null);
                      setScopeMode('all');
                    }}
                    className="rounded-md border border-slate-700 px-2 py-0.5 text-[11px] text-slate-400 hover:border-red-500/40 hover:text-red-300"
                  >
                    Desvincular
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Seleccionar carpeta de proyecto en Google Drive"
                value={driveProjectFolder?.id ?? ''}
                onChange={(e) => {
                  const id = e.target.value;
                  if (!id) {
                    setDriveProjectFolder(null);
                    setScopeMode('all');
                    return;
                  }
                  const found = driveFolders.find((f) => f.id === id);
                  if (found) {
                    setDriveProjectFolder(found);
                    setScopeMode('folder');
                  }
                }}
                disabled={foldersLoading}
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#111A2C] px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
              >
                <option value="">
                  {foldersLoading
                    ? 'Cargando carpetas de Drive...'
                    : '— Selecciona una carpeta de Drive —'}
                </option>
                {driveProjectFolder &&
                  !driveFolders.some((f) => f.id === driveProjectFolder.id) && (
                    <option value={driveProjectFolder.id}>
                      {driveProjectFolder.name}
                    </option>
                  )}
                {driveFolders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
              </select>
              {driveProjectFolder?.webViewLink && (
                <a
                  href={driveProjectFolder.webViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Abrir carpeta activa en Google Drive"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#111A2C] px-2.5 py-1.5 text-xs font-semibold text-sky-300 hover:bg-slate-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Abrir
                </a>
              )}
            </div>

            <form
              onSubmit={requestCreateFolderConfirmation}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                aria-label="Nombre de nueva carpeta en Google Drive"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Crear nueva carpeta de proyecto en Drive..."
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#111A2C] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-500/20 px-2.5 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/35"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Crear
              </button>
            </form>
          </div>

          {/* Upload Report / File to Drive */}
          <form
            onSubmit={requestDriveUploadConfirmation}
            className="space-y-2 rounded-lg border border-slate-800 bg-[#0B1220] p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200">
                Guardar documento en{' '}
                <span className="text-sky-300">
                  {driveProjectFolder
                    ? `Drive / ${driveProjectFolder.name}`
                    : 'Google Drive'}
                </span>
              </span>
              <button
                type="button"
                onClick={handlePrefillDriveReport}
                className="rounded-md border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
              >
                Cargar Reporte del AI CEO
              </button>
            </div>
            <input
              type="text"
              aria-label="Nombre del archivo para Google Drive"
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              placeholder="Nombre del archivo (ej. Reporte-LegoAgent.md)"
              className="w-full rounded-lg border border-slate-700 bg-[#111A2C] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <textarea
              aria-label="Contenido del archivo para Google Drive"
              value={newFileContent}
              onChange={(e) => setNewFileContent(e.target.value)}
              rows={3}
              placeholder="Escribe contenido o carga el reporte ejecutivo para guardarlo en Drive..."
              className="w-full rounded-lg border border-slate-700 bg-[#111A2C] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400"
            >
              <Upload className="h-3.5 w-3.5" />
              {driveProjectFolder
                ? `Subir a "${driveProjectFolder.name}"`
                : 'Subir archivo a Drive'}
            </button>
          </form>

          {/* Drive file list */}
          <div className="flex-1 space-y-2 overflow-y-auto pr-1">
            {driveLoading && (
              <p className="py-4 text-center text-xs text-slate-400">
                Cargando archivos de Google Drive...
              </p>
            )}
            {!driveLoading && driveFiles.length === 0 && (
              <p className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
                {driveProjectFolder && scopeMode === 'folder'
                  ? `La carpeta "${driveProjectFolder.name}" aún no tiene archivos.`
                  : 'No se encontraron archivos recientes en Google Drive.'}
              </p>
            )}
            {driveFiles.map((file) => {
              const isFolder = file.mimeType === DRIVE_FOLDER_MIME;
              const isSelectedFolder = driveProjectFolder?.id === file.id;
              return (
                <div
                  key={file.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0B1220] px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {isFolder ? (
                      <Folder className="h-4 w-4 shrink-0 text-amber-400" />
                    ) : (
                      <FileText className="h-4 w-4 shrink-0 text-sky-400" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-white">
                        {file.name}
                      </p>
                      <p className="truncate text-[11px] text-slate-400">
                        {formatDateLabel(file.modifiedTime)}
                        {file.size ? ` · ${formatBytes(file.size)}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {isFolder && (
                      <button
                        type="button"
                        onClick={() => {
                          setDriveProjectFolder({
                            id: file.id,
                            name: file.name,
                            webViewLink: file.webViewLink,
                          });
                          setScopeMode('folder');
                        }}
                        className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                          isSelectedFolder
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'border border-slate-700 bg-[#111A2C] text-sky-300 hover:bg-slate-800'
                        }`}
                      >
                        {isSelectedFolder ? 'Activa' : 'Usar'}
                      </button>
                    )}
                    {file.webViewLink && (
                      <a
                        href={file.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Abrir ${file.name} en Google Drive`}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      aria-label={`Mover ${file.name} a la papelera`}
                      onClick={() => requestDriveTrashConfirmation(file)}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-red-950/60 hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Column 2: Gmail */}
        <section className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#111A2C] p-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-bold text-white">Gmail</h3>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadGmailMessages(gmailQuery);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                aria-label="Buscar correos en Gmail"
                value={gmailQuery}
                onChange={(e) => setGmailQuery(e.target.value)}
                placeholder="Buscar en Gmail..."
                className="w-40 rounded-lg border border-slate-700 bg-[#0B1220] px-2.5 py-1 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none sm:w-48"
              />
              <button
                type="submit"
                aria-label="Buscar correos"
                className="rounded-lg border border-slate-700 bg-[#0B1220] p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>

          {gmailError && (
            <p className="rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
              {gmailError}
            </p>
          )}

          {/* Compose Email */}
          <form
            onSubmit={requestSendEmailConfirmation}
            className="space-y-2 rounded-lg border border-slate-800 bg-[#0B1220] p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200">
                Enviar correo con Gmail
              </span>
              <button
                type="button"
                onClick={handlePrefillGmailReport}
                className="rounded-md border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
              >
                Prellenar con Reporte del AI CEO
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="email"
                aria-label="Destinatario del correo"
                value={emailTo}
                onChange={(e) => setEmailTo(e.target.value)}
                placeholder="Para: correo@ejemplo.com"
                className="w-full rounded-lg border border-slate-700 bg-[#111A2C] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
              <input
                type="text"
                aria-label="Asunto del correo"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                placeholder="Asunto"
                className="w-full rounded-lg border border-slate-700 bg-[#111A2C] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>
            <textarea
              aria-label="Mensaje del correo"
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
              rows={3}
              placeholder="Escribe el mensaje a enviar desde Gmail..."
              className="w-full rounded-lg border border-slate-700 bg-[#111A2C] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-300"
            >
              <Send className="h-3.5 w-3.5" />
              Enviar correo
            </button>
          </form>

          {/* Inbox list */}
          <div className="flex-1 space-y-2 overflow-y-auto pr-1">
            {gmailLoading && (
              <p className="py-4 text-center text-xs text-slate-400">
                Cargando correos de Gmail...
              </p>
            )}
            {!gmailLoading && gmailMessages.length === 0 && (
              <p className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
                No se encontraron correos recientes en Gmail.
              </p>
            )}
            {gmailMessages.map((msg) => (
              <article
                key={msg.id}
                className="rounded-lg border border-slate-800 bg-[#0B1220] p-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="truncate font-bold text-white">
                      {msg.subject}
                    </h4>
                    <p className="truncate text-[11px] text-slate-400">
                      {msg.from}
                      {msg.date ? ` · ${formatDateLabel(msg.date)}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Mover correo ${msg.subject} a la papelera`}
                    onClick={() => requestGmailTrashConfirmation(msg)}
                    className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-red-950/60 hover:text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {msg.snippet && (
                  <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-300">
                    {msg.snippet}
                  </p>
                )}
              </article>
            ))}
          </div>
        </section>
      </div>

      {/* Mandatory Explicit Confirmation Modal for all mutating/destructive Google Workspace operations */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={pendingConfirm.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-[#0F172A] p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  pendingConfirm.destructive
                    ? 'bg-red-500/20 text-red-400'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                <AlertTriangle className="h-5 w-5" />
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
                disabled={isExecutingAction}
                onClick={() => setPendingConfirm(null)}
                className="rounded-lg border border-slate-700 bg-[#111A2C] px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isExecutingAction}
                onClick={handleExecuteConfirmed}
                className={`rounded-lg px-4 py-1.5 text-xs font-bold transition-colors disabled:opacity-50 ${
                  pendingConfirm.destructive
                    ? 'bg-red-600 text-white hover:bg-red-500'
                    : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                }`}
              >
                {isExecutingAction ? 'Ejecutando...' : pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
