import { NextRequest, NextResponse } from 'next/server';
import {
  DRIVE_FOLDER_MIME,
  buildDriveListQuery,
  isValidDriveId,
} from '@/lib/drive-helpers';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

function extractBearerHeader(req: NextRequest): string | null {
  const authHeader = req.headers.get('Authorization')?.trim();
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  return token.length > 0 ? `Bearer ${token}` : null;
}

export async function GET(req: NextRequest) {
  const authorization = extractBearerHeader(req);
  if (!authorization) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const query = req.nextUrl.searchParams.get('q')?.trim() ?? '';
  const typeParam = req.nextUrl.searchParams.get('type')?.trim() ?? '';
  const folderIdParam = req.nextUrl.searchParams.get('folderId')?.trim() ?? '';

  if (folderIdParam && !isValidDriveId(folderIdParam)) {
    return NextResponse.json(
      { error: 'ID de carpeta de Google Drive inválido.' },
      { status: 400 },
    );
  }

  const onlyFolders = typeParam === 'folders';
  const driveQuery = buildDriveListQuery({
    query,
    onlyFolders,
    folderId: folderIdParam || null,
  });

  const params = new URLSearchParams({
    pageSize: onlyFolders ? '30' : '20',
    orderBy: onlyFolders ? 'modifiedTime desc,name' : 'modifiedTime desc',
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink,size,parents)',
    q: driveQuery,
  });

  try {
    const res = await fetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
      headers: { Authorization: authorization },
      cache: 'no-store',
    });
    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message ?? 'Error al consultar Google Drive.' },
        { status: res.status },
      );
    }
    return NextResponse.json({ files: data.files ?? [] });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Error de red consultando Google Drive.',
      },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const authorization = extractBearerHeader(req);
  if (!authorization) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: {
    kind?: unknown;
    name?: unknown;
    content?: unknown;
    mimeType?: unknown;
    parentId?: unknown;
  };
  try {
    body = (await req.json()) as {
      kind?: unknown;
      name?: unknown;
      content?: unknown;
      mimeType?: unknown;
      parentId?: unknown;
    };
  } catch {
    return NextResponse.json({ error: 'JSON inválido.' }, { status: 400 });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const parentId =
    typeof body.parentId === 'string' ? body.parentId.trim() : '';

  if (!name || name.length > 200) {
    return NextResponse.json(
      { error: 'Nombre requerido (máx. 200 caracteres).' },
      { status: 400 },
    );
  }

  if (parentId && !isValidDriveId(parentId)) {
    return NextResponse.json(
      { error: 'ID de carpeta destino de Google Drive inválido.' },
      { status: 400 },
    );
  }

  // Create a new Google Drive folder
  if (body.kind === 'folder') {
    try {
      const folderMetadata: {
        name: string;
        mimeType: string;
        parents?: string[];
      } = {
        name,
        mimeType: DRIVE_FOLDER_MIME,
        ...(parentId ? { parents: [parentId] } : {}),
      };
      const res = await fetch(
        `${DRIVE_API_BASE}/files?fields=id,name,mimeType,modifiedTime,webViewLink`,
        {
          method: 'POST',
          headers: {
            Authorization: authorization,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(folderMetadata),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        return NextResponse.json(
          {
            error:
              data?.error?.message ?? 'No se pudo crear la carpeta en Drive.',
          },
          { status: res.status },
        );
      }
      return NextResponse.json({ file: data }, { status: 201 });
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : 'Error de red creando carpeta en Google Drive.',
        },
        { status: 500 },
      );
    }
  }

  // Upload a document/deliverable file (optionally inside parentId folder)
  const content = typeof body.content === 'string' ? body.content : '';
  const mimeType =
    typeof body.mimeType === 'string' && body.mimeType.trim()
      ? body.mimeType.trim()
      : 'text/markdown';

  const boundary = `legoagent_${Date.now()}`;
  const metadata = JSON.stringify({
    name,
    mimeType,
    ...(parentId ? { parents: [parentId] } : {}),
  });
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    `Content-Type: ${mimeType}; charset=UTF-8`,
    '',
    content,
    `--${boundary}--`,
  ].join('\r\n');

  try {
    const res = await fetch(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink,size,parents`,
      {
        method: 'POST',
        headers: {
          Authorization: authorization,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      },
    );
    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message ?? 'No se pudo crear el archivo en Drive.' },
        { status: res.status },
      );
    }
    return NextResponse.json({ file: data }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Error de red creando archivo en Google Drive.',
      },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const authorization = extractBearerHeader(req);
  if (!authorization) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const fileId = req.nextUrl.searchParams.get('fileId')?.trim() ?? '';
  if (!isValidDriveId(fileId)) {
    return NextResponse.json(
      { error: 'ID de archivo de Google Drive inválido.' },
      { status: 400 },
    );
  }

  try {
    // Move to trash safely via PATCH { trashed: true }
    const res = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: authorization,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ trashed: true }),
      },
    );
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return NextResponse.json(
        {
          error:
            data?.error?.message ?? 'No se pudo mover el archivo a la papelera.',
        },
        { status: res.status },
      );
    }
    return NextResponse.json({ trashed: true, fileId });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Error de red eliminando archivo en Google Drive.',
      },
      { status: 500 },
    );
  }
}
