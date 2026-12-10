import { describe, expect, it } from 'vitest';
import type { ExtractedCeoPlan } from '@shared/workspace/ceo-plan';
import {
  DELIVERY_CHAIN,
  buildCeoPlanningPrompt,
  normalizeDeliveryPlan,
  reviewSaysNo,
} from '@shared/workspace/delivery-chain';

const VAGUE: ExtractedCeoPlan = {
  summary: 'Sitio 3D con ROI',
  tasks: [
    {
      title: 'Definir arquitectura',
      description: 'Protocolo de seguridad y monetización sin métricas no entra.',
      assigneeId: 'product_manager',
      priority: 'high',
    },
  ],
};

describe('cadena de entrega del CEO', () => {
  it('arma diseño, desarrollo, seguridad y QA aunque el CEO solo haya escrito estrategia', () => {
    const plan = normalizeDeliveryPlan('haz una página web de la cafetería', VAGUE);
    expect(plan.tasks.map((task) => task.assigneeId)).toEqual([...DELIVERY_CHAIN]);
    expect(plan.summary).toBe('Sitio 3D con ROI');
    expect(plan.tasks[0]?.description).toContain('index.html');
    expect(plan.tasks[1]?.description).toContain('script.js');
    expect(plan.tasks[2]?.description).toContain('veredicto: SI');
    expect(plan.tasks[3]?.description).toContain('.legoagent/qa.md');
  });

  it('conserva el brief concreto del diseñador', () => {
    const plan = normalizeDeliveryPlan('landing de la oficina', {
      summary: 'Home de LegoAgent',
      tasks: [
        {
          title: 'Home oscura',
          description:
            'Sección de apertura, tres servicios y un formulario de contacto. Fondo azul noche, tipografía clara y lectura cómoda en el móvil.',
          assigneeId: 'Designer',
          priority: 'critical',
        },
      ],
    });
    expect(plan.tasks[0]?.title).toBe('Home oscura');
    expect(plan.tasks[0]?.description).toContain('formulario de contacto');
    expect(plan.tasks[0]?.description).toContain('styles.css');
    expect(plan.tasks[2]?.assigneeId).toBe('security_auditor');
  });

  it('la orden al CEO pide el pase y no un rechazo', () => {
    const prompt = buildCeoPlanningPrompt('una página para vender cuadernos');
    expect(prompt).toContain('una página para vender cuadernos');
    expect(prompt).toContain('assigneeId":"designer"');
    expect(prompt).toContain('No lo rechaces');
    expect(prompt).toContain('index.html');
  });

  it('lee el veredicto NO de seguridad o QA', () => {
    expect(reviewSaysNo('veredicto: NO\nFalta escapar el nombre.')).toBe(true);
    expect(reviewSaysNo('veredicto: SI\nLa página no pide secretos.')).toBe(false);
  });
});
