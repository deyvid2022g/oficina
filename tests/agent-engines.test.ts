import { describe, expect, it } from 'vitest';
import { defaultEngineForAgent } from '@shared/config/agent-engines';

describe('motores por personaje', () => {
  it('deja el texto barato en FreeLLMAPI y lo importante en Cursor o Antigravity', () => {
    expect(defaultEngineForAgent('copywriter', 'marketing').provider).toBe('freellmapi');
    expect(defaultEngineForAgent('doc_engineer', 'docs_ops').provider).toBe('freellmapi');
    expect(defaultEngineForAgent('designer', 'marketing').provider).toBe('freellmapi');
    expect(defaultEngineForAgent('developer', 'engineering').provider).toBe('cursor');
    expect(defaultEngineForAgent('tech_lead', 'engineering').provider).toBe('cursor');
    expect(defaultEngineForAgent('ai_ceo', 'executive').provider).toBe('antigravity');
    expect(defaultEngineForAgent('security_auditor', 'security').model).toBe('pro');
    expect(defaultEngineForAgent('qa_engineer', 'engineering').provider).toBe('antigravity');
  });

  it('asigna a un contratado según su departamento', () => {
    expect(defaultEngineForAgent('hire_3', 'engineering').provider).toBe('cursor');
    expect(defaultEngineForAgent('hire_4', 'marketing').provider).toBe('freellmapi');
  });
});
