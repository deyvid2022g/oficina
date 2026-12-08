import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BRIDGE_HOST,
  DEFAULT_BRIDGE_WS_PORT,
  DEFAULT_BRIDGE_WS_URL,
  parseClientMessage,
  parseServerMessage,
  serializeWsMessage,
  type ClientToServerMessage,
  type ServerToClientMessage,
} from '@shared/types/ws-contract';

describe('Contrato WebSocket (127.0.0.1:55211)', () => {
  it('usa 127.0.0.1 y puerto 55211 por defecto para compatibilidad Windows', () => {
    expect(DEFAULT_BRIDGE_HOST).toBe('127.0.0.1');
    expect(DEFAULT_BRIDGE_WS_PORT).toBe(55211);
    expect(DEFAULT_BRIDGE_WS_URL).toBe('ws://127.0.0.1:55211');
  });

  it('serializa y parsea mensajes válidos cliente -> servidor', () => {
    const msg: ClientToServerMessage = {
      type: 'agent.command',
      payload: {
        agentId: 'developer',
        command: 'send_prompt',
        provider: 'cursor',
        prompt: 'Implementa tests del NavMesh',
      },
    };
    const raw = serializeWsMessage(msg);
    const parsed = parseClientMessage(raw);
    expect(parsed).toEqual(msg);
  });

  it('serializa y parsea mensajes válidos servidor -> cliente', () => {
    const msg: ServerToClientMessage = {
      type: 'pong',
      payload: { timestamp: 1765000001000 },
    };
    const raw = serializeWsMessage(msg);
    const parsed = parseServerMessage(raw);
    expect(parsed).toEqual(msg);
  });

  it('rechaza payloads malformados o tipos desconocidos', () => {
    expect(parseClientMessage('not-json')).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: 'unknown' }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ type: 'pong' }))).toBeNull();
  });
});
