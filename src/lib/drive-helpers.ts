export interface DriveProjectFolder {
  id: string;
  name: string;
  webViewLink?: string;
}

export const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

const SAFE_DRIVE_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/;

export function isValidDriveId(id: string | null | undefined): id is string {
  return typeof id === 'string' && SAFE_DRIVE_ID_RE.test(id.trim());
}

export function escapeDriveQueryValue(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/'/g, "\\'").trim();
}

export function buildDriveListQuery(options: {
  query?: string;
  onlyFolders?: boolean;
  folderId?: string | null;
}): string {
  const clauses: string[] = ['trashed = false'];

  if (options.onlyFolders) {
    clauses.push(`mimeType = '${DRIVE_FOLDER_MIME}'`);
  }

  if (options.folderId && isValidDriveId(options.folderId)) {
    clauses.push(`'${options.folderId.trim()}' in parents`);
  }

  const cleanQ = options.query ? escapeDriveQueryValue(options.query) : '';
  if (cleanQ.length > 0) {
    clauses.push(`name contains '${cleanQ}'`);
  }

  return clauses.join(' and ');
}

export function formatDriveProjectPath(
  folder: DriveProjectFolder | null | undefined,
): string | undefined {
  if (!folder?.name.trim()) return undefined;
  return `Google Drive / ${folder.name.trim()}`;
}
