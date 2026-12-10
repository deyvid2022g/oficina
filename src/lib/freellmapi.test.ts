import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FREELLMAPI_BASE_URL,
  DEFAULT_FREELLMAPI_MODEL,
  buildAgentSystemPrompt,
  extractChatCompletionText,
  formatFreeLlmReplyWithRoute,
  isLocalhostBaseUrl,
  normalizeFreeLlmBaseUrl,
  sanitizeChatHistory,
  sanitizeModelName,
} from './freellmapi';

describe('FreeLLMAPI helpers', () => {
  it('normalizes default and custom FreeLLMAPI base URLs cleanly', () => {
    assert.equal(normalizeFreeLlmBaseUrl(''), DEFAULT_FREELLMAPI_BASE_URL);
    assert.equal(normalizeFreeLlmBaseUrl(undefined), DEFAULT_FREELLMAPI_BASE_URL);
    assert.equal(
      normalizeFreeLlmBaseUrl('http://localhost:3001/'),
      'http://localhost:3001/v1',
    );
    assert.equal(
      normalizeFreeLlmBaseUrl('https://gateway.example.com/v1///'),
      'https://gateway.example.com/v1',
    );
    assert.equal(isLocalhostBaseUrl('http://localhost:3001/v1'), true);
    assert.equal(isLocalhostBaseUrl('https://gateway.example.com/v1'), false);
  });

  it('rejects unsafe protocols and cloud metadata endpoints', () => {
    assert.throws(() => normalizeFreeLlmBaseUrl('file:///etc/passwd'));
    assert.throws(() => normalizeFreeLlmBaseUrl('http://169.254.169.254/latest/meta-data'));
    assert.throws(() => normalizeFreeLlmBaseUrl('http://metadata.google.internal/computeMetadata/v1'));
    assert.throws(() => normalizeFreeLlmBaseUrl('not-a-valid-url'));
  });

  it('validates model names safely', () => {
    assert.equal(sanitizeModelName(''), DEFAULT_FREELLMAPI_MODEL);
    assert.equal(sanitizeModelName('auto'), 'auto');
    assert.equal(sanitizeModelName('gemini-2.5-flash'), 'gemini-2.5-flash');
    assert.equal(sanitizeModelName('groq/llama-3.3-70b-versatile'), 'groq/llama-3.3-70b-versatile');
    assert.throws(() => sanitizeModelName('auto; rm -rf /'));
    assert.throws(() => sanitizeModelName('model with spaces'));
  });

  it('sanitizes and bounds chat history turns', () => {
    const cleaned = sanitizeChatHistory([
      { role: 'system', content: 'should be ignored' },
      { role: 'user', content: 'Hola equipo' },
      { role: 'assistant', content: 'Listo, Fundador' },
      { role: 'user', content: '   ' },
      null,
    ]);
    assert.deepEqual(cleaned, [
      { role: 'user', content: 'Hola equipo' },
      { role: 'assistant', content: 'Listo, Fundador' },
    ]);
  });

  it('builds grounded Spanish system prompts from agent profile and office context', () => {
    const prompt = buildAgentSystemPrompt({
      displayName: 'Security Auditor',
      title: 'Auditor de Seguridad',
      departmentName: 'Seguridad',
      soulMarkdown: 'Revisa fugas de secretos antes de aprobar.',
      contextSummary: 'Carpeta de Drive: Proyecto Alpha',
    });
    assert.match(prompt, /Security Auditor/);
    assert.match(prompt, /Revisa fugas de secretos/);
    assert.match(prompt, /Proyecto Alpha/);
  });

  it('extracts assistant replies from string and array OpenAI completion formats', () => {
    assert.equal(
      extractChatCompletionText({
        choices: [{ message: { content: '  Plan aprobado sin fugas.  ' } }],
      }),
      'Plan aprobado sin fugas.',
    );
    assert.equal(
      extractChatCompletionText({
        choices: [
          {
            message: {
              content: [
                { type: 'text', text: 'Paso 1: Diseñar API' },
                { type: 'text', text: 'Paso 2: Auditar seguridad' },
              ],
            },
          },
        ],
      }),
      'Paso 1: Diseñar API\nPaso 2: Auditar seguridad',
    );
    assert.equal(extractChatCompletionText({}), '');
  });

  it('formats route metadata cleanly when present', () => {
    assert.equal(
      formatFreeLlmReplyWithRoute('Listo.', 'groq', 'llama-3.3-70b'),
      'Listo.\n\n[FreeLLMAPI · groq · llama-3.3-70b]',
    );
    assert.equal(
      formatFreeLlmReplyWithRoute('Listo.', 'gemini', 'auto'),
      'Listo.\n\n[FreeLLMAPI · vía gemini]',
    );
    assert.equal(formatFreeLlmReplyWithRoute('Listo.', null, 'auto'), 'Listo.');
  });
});
