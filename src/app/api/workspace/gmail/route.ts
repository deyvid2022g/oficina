import { NextRequest, NextResponse } from 'next/server';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

function extractBearerHeader(req: NextRequest): string | null {
  const authHeader = req.headers.get('Authorization')?.trim();
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  return token.length > 0 ? `Bearer ${token}` : null;
}

function sanitizeHeaderValue(val: string): string {
  return val.replace(/[\r\n]+/g, ' ').trim();
}

function encodeBase64Url(input: string): string {
  return Buffer.from(input, 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

interface GmailHeader {
  name?: string;
  value?: string;
}

export async function GET(req: NextRequest) {
  const authorization = extractBearerHeader(req);
  if (!authorization) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const query = req.nextUrl.searchParams.get('q')?.trim() ?? '';
  const params = new URLSearchParams({ maxResults: '12' });
  if (query.length > 0) {
    params.set('q', query);
  }

  try {
    const listRes = await fetch(
      `${GMAIL_API_BASE}/messages?${params.toString()}`,
      {
        headers: { Authorization: authorization },
        cache: 'no-store',
      },
    );
    const listData = await listRes.json();
    if (!listRes.ok) {
      return NextResponse.json(
        { error: listData?.error?.message ?? 'Error al listar correos de Gmail.' },
        { status: listRes.status },
      );
    }

    const messageRefs: Array<{ id: string; threadId?: string }> =
      listData.messages ?? [];

    const detailed = await Promise.all(
      messageRefs.map(async (ref) => {
        const msgRes = await fetch(
          `${GMAIL_API_BASE}/messages/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
          {
            headers: { Authorization: authorization },
            cache: 'no-store',
          },
        );
        if (!msgRes.ok) return null;
        const msg = await msgRes.json();
        const headers: GmailHeader[] = msg?.payload?.headers ?? [];
        const getHeader = (name: string) =>
          headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())
            ?.value ?? '';
        return {
          id: String(msg.id ?? ref.id),
          threadId: String(msg.threadId ?? ref.threadId ?? ''),
          subject: getHeader('Subject') || '(Sin asunto)',
          from: getHeader('From') || 'Desconocido',
          date: getHeader('Date') || '',
          snippet: typeof msg.snippet === 'string' ? msg.snippet : '',
          labelIds: Array.isArray(msg.labelIds) ? msg.labelIds : [],
        };
      }),
    );

    return NextResponse.json({
      messages: detailed.filter((m): m is NonNullable<typeof m> => m !== null),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Error de red consultando Gmail.',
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

  let body: { to?: unknown; subject?: unknown; text?: unknown };
  try {
    body = (await req.json()) as {
      to?: unknown;
      subject?: unknown;
      text?: unknown;
    };
  } catch {
    return NextResponse.json({ error: 'JSON inválido.' }, { status: 400 });
  }

  const to = typeof body.to === 'string' ? sanitizeHeaderValue(body.to) : '';
  const subject =
    typeof body.subject === 'string' ? sanitizeHeaderValue(body.subject) : '';
  const text = typeof body.text === 'string' ? body.text.trim() : '';

  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return NextResponse.json(
      { error: 'Correo destinatario inválido.' },
      { status: 400 },
    );
  }
  if (!subject) {
    return NextResponse.json(
      { error: 'El asunto del correo es obligatorio.' },
      { status: 400 },
    );
  }
  if (!text) {
    return NextResponse.json(
      { error: 'El cuerpo del correo no puede estar vacío.' },
      { status: 400 },
    );
  }

  const encodedSubject = `=?UTF-8?B?${Buffer.from(subject, 'utf-8').toString('base64')}?=`;
  const rfc2822 = [
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    text,
  ].join('\r\n');

  try {
    const res = await fetch(`${GMAIL_API_BASE}/messages/send`, {
      method: 'POST',
      headers: {
        Authorization: authorization,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: encodeBase64Url(rfc2822) }),
    });
    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message ?? 'No se pudo enviar el correo en Gmail.' },
        { status: res.status },
      );
    }
    return NextResponse.json({ sent: true, id: data.id }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Error de red enviando correo en Gmail.',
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

  const messageId = req.nextUrl.searchParams.get('messageId')?.trim() ?? '';
  if (!messageId || !/^[a-zA-Z0-9_-]{4,128}$/.test(messageId)) {
    return NextResponse.json(
      { error: 'ID de mensaje de Gmail inválido.' },
      { status: 400 },
    );
  }

  try {
    const res = await fetch(
      `${GMAIL_API_BASE}/messages/${encodeURIComponent(messageId)}/trash`,
      {
        method: 'POST',
        headers: { Authorization: authorization },
      },
    );
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return NextResponse.json(
        {
          error:
            data?.error?.message ?? 'No se pudo mover el mensaje a la papelera.',
        },
        { status: res.status },
      );
    }
    return NextResponse.json({ trashed: true, messageId });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Error de red moviendo mensaje a la papelera.',
      },
      { status: 500 },
    );
  }
}
