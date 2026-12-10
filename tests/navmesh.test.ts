import { describe, expect, it } from 'vitest';
import { ZONE_ANCHORS } from '@shared/config/org-chart';
import {
  computeOfficePath,
  isPointInsideCeoOffice,
  segmentIntersectsObstacle,
} from '@/lib/navmesh';

describe('NavMesh 3D de 1 Nivel Dividido con evasión de muebles y mamparas', () => {
  it('calcula una ruta válida evitando atravesar escritorios, sofás y mamparas', () => {
    const start = { x: -8.2, y: 0, z: 6.18 }; // Developer chair
    const end = { x: 11.75, y: 0, z: -0.28 }; // Security Auditor visitor spot
    const path = computeOfficePath('developer', start, end);

    expect(path.length).toBeGreaterThan(1);
    const last = path[path.length - 1]!;
    expect(last.y).toBeCloseTo(0, 1);

    for (let i = 0; i < path.length - 2; i += 1) {
      const intersects = segmentIntersectsObstacle(
        path[i]!,
        path[i + 1]!,
        0,
        false,
        0.1,
      );
      expect(intersects).toBe(false);
    }
  });

  it('enruta correctamente desde Ingeniería hasta Sala de Juntas A pasando por la puerta', () => {
    const path = computeOfficePath(
      'developer',
      ZONE_ANCHORS.dept_engineering,
      { x: -10.2, y: 0, z: -6.5 },
    );
    expect(path.length).toBeGreaterThanOrEqual(2);
    expect(path[path.length - 1]!.y).toBe(0);
  });

  it('bloquea la entrada a la Oficina del CEO y nunca deja al agente dentro de la mesa de Sala de Juntas A', () => {
    const path = computeOfficePath(
      'developer',
      ZONE_ANCHORS.dept_engineering,
      ZONE_ANCHORS.ceo_office,
    );
    const last = path[path.length - 1]!;
    expect(isPointInsideCeoOffice(last)).toBe(false);
    const distFromTableCenter = Math.hypot(
      last.x - ZONE_ANCHORS.meeting_room_a.x,
      last.z - ZONE_ANCHORS.meeting_room_a.z,
    );
    expect(distFromTableCenter).toBeGreaterThanOrEqual(1.9);
  });

  it('permite acceso a la Oficina del CEO para el AI CEO', () => {
    const path = computeOfficePath(
      'ai_ceo',
      ZONE_ANCHORS.lounge,
      ZONE_ANCHORS.ceo_office,
    );
    const last = path[path.length - 1]!;
    expect(isPointInsideCeoOffice(last)).toBe(true);
  });
});
