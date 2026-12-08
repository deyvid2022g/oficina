import { describe, expect, it } from 'vitest';
import {
  STATE_PRIORITY,
  canAgentAccessZone,
  canTransitionState,
  deriveAgentAnimation,
  resolveAgentDestination,
  resolveHighestPriorityState,
} from '@shared/engine/state-machine';

describe('Máquina de estados por prioridad', () => {
  it('mantiene el orden estricto meeting > a2a > desk > review > idle', () => {
    expect(STATE_PRIORITY.meeting).toBeGreaterThan(STATE_PRIORITY.a2a);
    expect(STATE_PRIORITY.a2a).toBeGreaterThan(STATE_PRIORITY.desk);
    expect(STATE_PRIORITY.desk).toBeGreaterThan(STATE_PRIORITY.review);
    expect(STATE_PRIORITY.review).toBeGreaterThan(STATE_PRIORITY.idle);
  });

  it('permite preempción solo hacia mayor prioridad salvo forceRelease', () => {
    expect(canTransitionState('idle', 'desk')).toBe(true);
    expect(canTransitionState('desk', 'a2a')).toBe(true);
    expect(canTransitionState('a2a', 'meeting')).toBe(true);

    expect(canTransitionState('meeting', 'desk')).toBe(false);
    expect(canTransitionState('a2a', 'review')).toBe(false);
    expect(canTransitionState('meeting', 'idle', { forceRelease: true })).toBe(true);
  });

  it('selecciona siempre el estado de mayor prioridad ante múltiples demandas', () => {
    expect(
      resolveHighestPriorityState([
        { state: 'idle' },
        { state: 'review' },
        { state: 'desk' },
      ]),
    ).toBe('desk');

    expect(
      resolveHighestPriorityState([
        { state: 'desk' },
        { state: 'meeting' },
        { state: 'a2a' },
      ]),
    ).toBe('meeting');

    expect(resolveHighestPriorityState([])).toBe('idle');
  });

  it('mantiene agentes idle sentados en su propia silla con 0 tokens y monitor apagado', () => {
    const dest = resolveAgentDestination('developer', 'idle');
    expect(dest.zoneId).toBe('dept_engineering');
    expect(dest.isSeated).toBe(true);
    expect(dest.facingYaw).toBe(Math.PI);
    expect(dest.consumesTokens).toBe(false);
    expect(dest.monitorActive).toBe(false);
  });

  it('bloquea acceso al CEO Office en NavMesh para agentes no autorizados', () => {
    expect(canAgentAccessZone('developer', 'ceo_office')).toBe(false);
    expect(canAgentAccessZone('ai_ceo', 'ceo_office')).toBe(true);

    // Si el Developer inicia A2A con el AI CEO, se redirige a meeting_room_a
    const dest = resolveAgentDestination('developer', 'a2a', {
      targetAgentId: 'ai_ceo',
    });
    expect(dest.zoneId).toBe('meeting_room_a');
  });

  it('deriva correctamente todas las animaciones (idle, walk, sit_type, talk, celebrate, error)', () => {
    expect(
      deriveAgentAnimation({
        activityState: 'desk',
        isMoving: true,
        runnerStatus: 'error',
      }),
    ).toBe('error');

    expect(
      deriveAgentAnimation({
        activityState: 'idle',
        isMoving: false,
        runnerStatus: 'done',
        justCompleted: true,
      }),
    ).toBe('celebrate');

    expect(
      deriveAgentAnimation({
        activityState: 'desk',
        isMoving: true,
        runnerStatus: 'working',
      }),
    ).toBe('walk');

    expect(
      deriveAgentAnimation({
        activityState: 'desk',
        isMoving: false,
        runnerStatus: 'working',
      }),
    ).toBe('sit_type');

    expect(
      deriveAgentAnimation({
        activityState: 'a2a',
        isMoving: false,
        runnerStatus: 'working',
      }),
    ).toBe('talk');

    expect(
      deriveAgentAnimation({
        activityState: 'idle',
        isMoving: false,
        runnerStatus: 'idle',
      }),
    ).toBe('idle');
  });
});
