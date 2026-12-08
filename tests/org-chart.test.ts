import { describe, expect, it } from 'vitest';
import {
  AGENT_PROFILE_LIST,
  AGENT_PROFILES,
  DEPARTMENT_LIST,
  getAgentsByDepartment,
} from '@shared/config/org-chart';

describe('Organigrama de LegoAgent Corp', () => {
  it('define exactamente 5 departamentos y 12 agentes', () => {
    expect(DEPARTMENT_LIST).toHaveLength(5);
    expect(AGENT_PROFILE_LIST).toHaveLength(12);
  });

  it('distribuye correctamente los roles por departamento', () => {
    expect(getAgentsByDepartment('executive').map((a) => a.id)).toEqual([
      'ai_ceo',
      'product_manager',
    ]);
    expect(getAgentsByDepartment('engineering').map((a) => a.id)).toEqual([
      'tech_lead',
      'developer',
      'code_reviewer',
      'qa_engineer',
    ]);
    expect(getAgentsByDepartment('security').map((a) => a.id)).toEqual([
      'security_auditor',
    ]);
    expect(getAgentsByDepartment('marketing').map((a) => a.id)).toEqual([
      'content_strategist',
      'designer',
      'copywriter',
    ]);
    expect(getAgentsByDepartment('docs_ops').map((a) => a.id)).toEqual([
      'doc_engineer',
      'release_manager',
    ]);
  });

  it('restringe el acceso a la Oficina del CEO solo a Dirección', () => {
    expect(AGENT_PROFILES.ai_ceo.canEnterCeoOffice).toBe(true);
    expect(AGENT_PROFILES.product_manager.canEnterCeoOffice).toBe(true);
    expect(AGENT_PROFILES.developer.canEnterCeoOffice).toBe(false);
    expect(AGENT_PROFILES.security_auditor.canEnterCeoOffice).toBe(false);
    expect(AGENT_PROFILES.doc_engineer.canEnterCeoOffice).toBe(false);
  });

  it('habilita proveedores locales Cursor y Antigravity para el Developer', () => {
    expect(AGENT_PROFILES.developer.supportedProviders).toContain('cursor');
    expect(AGENT_PROFILES.developer.supportedProviders).toContain('antigravity');
  });
});
