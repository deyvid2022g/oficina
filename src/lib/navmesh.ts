import {
  AGENT_PROFILE_LIST,
  ZONE_ANCHORS,
  canAgentAccessZone,
  type AgentRole,
  type FloorLevel,
  type Vec3,
} from '@shared/index';

export interface ObstacleBox {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const GRID_STEP = 0.5;
const MIN_X = -14.8;
const MAX_X = 14.8;
const MIN_Z = -11.4;
const MAX_Z = 11.4;
const AGENT_PADDING = 0.34;

function buildSingleFloorObstacles(): ObstacleBox[] {
  const obstacles: ObstacleBox[] = [];

  // 1. All 12 agent desk tabletops
  for (const profile of AGENT_PROFILE_LIST) {
    const { x, z } = profile.deskPosition;
    obstacles.push({
      id: `desk_${profile.id}`,
      minX: x - 1.0,
      maxX: x + 1.0,
      minZ: z - 0.56,
      maxZ: z + 0.56,
    });
  }

  // 2. Reception counter (South-Center)
  obstacles.push({
    id: 'reception',
    minX: -2.5,
    maxX: 2.5,
    minZ: 9.0,
    maxZ: 10.2,
  });

  // 3. Lounge sofa (Center-South)
  obstacles.push({
    id: 'lounge_sofa',
    minX: -2.0,
    maxX: 2.0,
    minZ: 3.2,
    maxZ: 4.4,
  });

  // 4. Cafeteria bar & coffee table (Center Atrium)
  obstacles.push({
    id: 'cafeteria_counter',
    minX: -2.3,
    maxX: 2.3,
    minZ: -3.2,
    maxZ: -2.0,
  });
  obstacles.push({
    id: 'cafeteria_table',
    minX: -0.95,
    maxX: 0.95,
    minZ: -1.1,
    maxZ: 0.65,
  });

  // 5. Round Meeting Tables A (North-West) & B (North-East)
  obstacles.push({
    id: 'meeting_table_a',
    minX: -11.8,
    maxX: -8.6,
    minZ: -10.2,
    maxZ: -7.0,
  });
  obstacles.push({
    id: 'meeting_table_b',
    minX: 8.6,
    maxX: 11.8,
    minZ: -10.2,
    maxZ: -7.0,
  });

  // 6. Glass partition walls separating North Suites (with wide doorways at x=-10.2, x=0, x=10.2)
  obstacles.push(
    { id: 'glass_nw_left', minX: -15.0, maxX: -11.8, minZ: -5.85, maxZ: -5.45 },
    { id: 'glass_nw_right', minX: -8.6, maxX: -1.6, minZ: -5.85, maxZ: -5.45 },
    { id: 'glass_ne_left', minX: 1.6, maxX: 8.6, minZ: -5.85, maxZ: -5.45 },
    { id: 'glass_ne_right', minX: 11.8, maxX: 15.0, minZ: -5.85, maxZ: -5.45 },
    // Vertical glass dividers between Meeting A | CEO Office | Meeting B
    { id: 'glass_div_west', minX: -5.2, maxX: -4.8, minZ: -11.8, maxZ: -5.65 },
    { id: 'glass_div_east', minX: 4.8, maxX: 5.2, minZ: -11.8, maxZ: -5.65 },
    // Low glass divider between Marketing (West-Center) and Engineering (South-West)
    { id: 'glass_west_mid', minX: -15.0, maxX: -6.4, minZ: 3.05, maxZ: 3.35 },
    // Low glass divider between Security (East-Center) and Docs/Ops (South-East)
    { id: 'glass_east_mid', minX: 6.4, maxX: 15.0, minZ: 3.05, maxZ: 3.35 },
  );

  return obstacles;
}

const SINGLE_FLOOR_OBSTACLES = buildSingleFloorObstacles();

export const FLOOR_OBSTACLES: Record<FloorLevel, ObstacleBox[]> = {
  0: SINGLE_FLOOR_OBSTACLES,
  1: SINGLE_FLOOR_OBSTACLES,
};

export function isPointInsideCeoOffice(pos: Vec3): boolean {
  return pos.z < -5.8 && Math.abs(pos.x) <= 4.9;
}

export function isPointBlocked(
  x: number,
  z: number,
  _floor: FloorLevel,
  canEnterCeo: boolean,
  padding: number = AGENT_PADDING,
): boolean {
  if (x < MIN_X || x > MAX_X || z < MIN_Z || z > MAX_Z) {
    return true;
  }
  if (!canEnterCeo && z < -5.8 && Math.abs(x) <= 4.9) {
    return true;
  }
  for (const box of SINGLE_FLOOR_OBSTACLES) {
    if (
      x >= box.minX - padding &&
      x <= box.maxX + padding &&
      z >= box.minZ - padding &&
      z <= box.maxZ + padding
    ) {
      return true;
    }
  }
  return false;
}

export function segmentIntersectsObstacle(
  a: { x: number; z: number },
  b: { x: number; z: number },
  floor: FloorLevel,
  canEnterCeo: boolean,
  padding: number = AGENT_PADDING * 0.75,
): boolean {
  const dist = Math.hypot(b.x - a.x, b.z - a.z);
  const samples = Math.max(2, Math.ceil(dist / 0.25));
  for (let i = 1; i < samples; i += 1) {
    const t = i / samples;
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    if (isPointBlocked(x, z, floor, canEnterCeo, padding)) {
      return true;
    }
  }
  return false;
}

function snapToGrid(val: number, min: number): number {
  return Math.round((val - min) / GRID_STEP);
}

function gridToWorld(idx: number, min: number): number {
  return Number((min + idx * GRID_STEP).toFixed(3));
}

function findNearestWalkableCell(
  gx: number,
  gz: number,
  cols: number,
  rows: number,
  canEnterCeo: boolean,
): [number, number] {
  const clampX = Math.max(0, Math.min(cols - 1, gx));
  const clampZ = Math.max(0, Math.min(rows - 1, gz));
  if (
    !isPointBlocked(
      gridToWorld(clampX, MIN_X),
      gridToWorld(clampZ, MIN_Z),
      0,
      canEnterCeo,
    )
  ) {
    return [clampX, clampZ];
  }

  for (let radius = 1; radius <= 12; radius += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      for (let dz = -radius; dz <= radius; dz += 1) {
        if (Math.abs(dx) !== radius && Math.abs(dz) !== radius) continue;
        const nx = clampX + dx;
        const nz = clampZ + dz;
        if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
        if (
          !isPointBlocked(
            gridToWorld(nx, MIN_X),
            gridToWorld(nz, MIN_Z),
            0,
            canEnterCeo,
          )
        ) {
          return [nx, nz];
        }
      }
    }
  }
  return [clampX, clampZ];
}

export function computeOfficePath(
  agentId: AgentRole,
  from: Vec3,
  to: Vec3,
): Vec3[] {
  const canEnterCeo = canAgentAccessZone(agentId, 'ceo_office');
  let safeTarget: Vec3 = { x: to.x, y: 0, z: to.z };

  if (isPointInsideCeoOffice(safeTarget) && !canEnterCeo) {
    // Route to walkable perimeter beside Meeting Room A table (never inside the table center!)
    safeTarget = {
      x: Number((ZONE_ANCHORS.meeting_room_a.x + 2.05).toFixed(2)),
      y: 0,
      z: ZONE_ANCHORS.meeting_room_a.z,
    };
  }

  if (Math.hypot(safeTarget.x - from.x, safeTarget.z - from.z) < 0.15) {
    return [safeTarget];
  }

  if (!segmentIntersectsObstacle(from, safeTarget, 0, canEnterCeo)) {
    return [safeTarget];
  }

  const cols = Math.floor((MAX_X - MIN_X) / GRID_STEP) + 1;
  const rows = Math.floor((MAX_Z - MIN_Z) / GRID_STEP) + 1;

  const [startX, startZ] = findNearestWalkableCell(
    snapToGrid(from.x, MIN_X),
    snapToGrid(from.z, MIN_Z),
    cols,
    rows,
    canEnterCeo,
  );
  const [goalX, goalZ] = findNearestWalkableCell(
    snapToGrid(safeTarget.x, MIN_X),
    snapToGrid(safeTarget.z, MIN_Z),
    cols,
    rows,
    canEnterCeo,
  );

  const key = (cx: number, cz: number) => cz * cols + cx;
  const startKey = key(startX, startZ);
  const goalKey = key(goalX, goalZ);

  const openSet = new Set<number>([startKey]);
  const closedSet = new Set<number>();
  const cameFrom = new Map<number, number>();
  const gScore = new Map<number, number>([[startKey, 0]]);
  const fScore = new Map<number, number>([
    [startKey, Math.hypot(goalX - startX, goalZ - startZ)],
  ]);

  const dirs: ReadonlyArray<[number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];

  let found = false;
  while (openSet.size > 0) {
    let current = -1;
    let lowestF = Infinity;
    for (const node of openSet) {
      const f = fScore.get(node) ?? Infinity;
      if (f < lowestF) {
        lowestF = f;
        current = node;
      }
    }

    if (current === goalKey) {
      found = true;
      break;
    }

    openSet.delete(current);
    closedSet.add(current);

    const cx = current % cols;
    const cz = Math.floor(current / cols);

    for (const [dx, dz, cost] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
      const nKey = key(nx, nz);
      if (closedSet.has(nKey)) continue;

      const wx = gridToWorld(nx, MIN_X);
      const wz = gridToWorld(nz, MIN_Z);
      if (isPointBlocked(wx, wz, 0, canEnterCeo)) continue;

      if (dx !== 0 && dz !== 0) {
        if (
          isPointBlocked(
            gridToWorld(cx + dx, MIN_X),
            gridToWorld(cz, MIN_Z),
            0,
            canEnterCeo,
          ) ||
          isPointBlocked(
            gridToWorld(cx, MIN_X),
            gridToWorld(cz + dz, MIN_Z),
            0,
            canEnterCeo,
          )
        ) {
          continue;
        }
      }

      const tentativeG = (gScore.get(current) ?? Infinity) + cost;
      if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
        cameFrom.set(nKey, current);
        gScore.set(nKey, tentativeG);
        fScore.set(nKey, tentativeG + Math.hypot(goalX - nx, goalZ - nz));
        openSet.add(nKey);
      }
    }
  }

  if (!found) {
    return [safeTarget];
  }

  const rawPoints: Vec3[] = [];
  let cursor: number | undefined = goalKey;
  while (cursor !== undefined) {
    const cx = cursor % cols;
    const cz = Math.floor(cursor / cols);
    rawPoints.push({
      x: gridToWorld(cx, MIN_X),
      y: 0,
      z: gridToWorld(cz, MIN_Z),
    });
    cursor = cameFrom.get(cursor);
  }
  rawPoints.reverse();

  const smoothed: Vec3[] = [rawPoints[0]!];
  let anchorIdx = 0;
  while (anchorIdx < rawPoints.length - 1) {
    let furthest = anchorIdx + 1;
    for (
      let testIdx = rawPoints.length - 1;
      testIdx > anchorIdx + 1;
      testIdx -= 1
    ) {
      if (
        !segmentIntersectsObstacle(
          rawPoints[anchorIdx]!,
          rawPoints[testIdx]!,
          0,
          canEnterCeo,
        )
      ) {
        furthest = testIdx;
        break;
      }
    }
    smoothed.push(rawPoints[furthest]!);
    anchorIdx = furthest;
  }

  const last = smoothed[smoothed.length - 1]!;
  if (
    Math.hypot(last.x - safeTarget.x, last.z - safeTarget.z) > 0.05 &&
    !isPointBlocked(safeTarget.x, safeTarget.z, 0, canEnterCeo, 0.02)
  ) {
    smoothed.push(safeTarget);
  }

  return smoothed;
}
