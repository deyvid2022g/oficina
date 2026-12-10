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

  it('bloquea acceso al CEO Office en NavMesh y sienta visitantes A2A en sillas distintas sin encimarlos ni meterlos en la mesa', () => {
    expect(canAgentAccessZone('developer', 'ceo_office')).toBe(false);
    expect(canAgentAccessZone('ai_ceo', 'ceo_office')).toBe(true);

    const dest0 = resolveAgentDestination('doc_engineer', 'a2a', {
      targetAgentId: 'ai_ceo',
      queueIndex: 0,
    });
    const dest1 = resolveAgentDestination('release_manager', 'a2a', {
      targetAgentId: 'ai_ceo',
      queueIndex: 1,
    });
    expect(dest0.zoneId).toBe('meeting_room_a');
    expect(dest1.zoneId).toBe('meeting_room_a');
    expect(dest0.isSeated).toBe(true);
    expect(dest1.isSeated).toBe(true);

    // Ninguno cae dentro del centro de la mesa redonda (-10.2, -8.6); radio exacto de silla = 2.05
    const dist0 = Math.hypot(dest0.position.x - -10.2, dest0.position.z - -8.6);
    const dist1 = Math.hypot(dest1.position.x - -10.2, dest1.position.z - -8.6);
    expect(dist0).toBeGreaterThanOrEqual(2.0);
    expect(dist1).toBeGreaterThanOrEqual(2.0);

    // Dos agentes simultáneos quedan separados en sillas distintas (> 2m entre sí)
    const separation = Math.hypot(
      dest0.position.x - dest1.position.x,
      dest0.position.z - dest1.position.z,
    );
    expect(separation).toBeGreaterThan(2.5);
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
