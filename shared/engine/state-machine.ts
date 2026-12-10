import { AGENT_PROFILES, AGENT_ROLES, ZONE_ANCHORS } from '../config/org-chart';
import type {
  AgentActivityState,
  AgentAnimation,
  AgentProfile,
  AgentRole,
  RunnerStatus,
  Vec3,
  ZoneId,
} from '../types/domain';

export const STATE_PRIORITY: Record<AgentActivityState, number> = {
  meeting: 5,
  a2a: 4,
  desk: 3,
  review: 2,
  idle: 1,
};

export interface StateRequest {
  state: AgentActivityState;
  reason?: string;
}

export interface TransitionOptions {
  /** Allow stepping down to a lower-priority state (e.g., current task finished). */
  forceRelease?: boolean;
}

export function getStatePriority(state: AgentActivityState): number {
  return STATE_PRIORITY[state];
}

export function canTransitionState(
  current: AgentActivityState,
  next: AgentActivityState,
  options: TransitionOptions = {},
): boolean {
  if (current === next) {
    return true;
  }
  if (options.forceRelease) {
    return true;
  }
  return STATE_PRIORITY[next] > STATE_PRIORITY[current];
}

/**
 * Selects the highest-priority activity state from a list of active demands.
 * Falls back to 'idle' when there are no active demands.
 */
export function resolveHighestPriorityState(
  requests: readonly StateRequest[],
): AgentActivityState {
  if (requests.length === 0) {
    return 'idle';
  }
  let best: AgentActivityState = 'idle';
  for (const req of requests) {
    if (STATE_PRIORITY[req.state] > STATE_PRIORITY[best]) {
      best = req.state;
    }
  }
  return best;
}

export function canAgentAccessZone(
  agentId: AgentRole,
  zoneId: ZoneId,
  profiles: Record<string, AgentProfile> = AGENT_PROFILES,
): boolean {
  if (zoneId === 'ceo_office') {
    return profiles[agentId]?.canEnterCeoOffice ?? false;
  }
  return true;
}

export interface AnimationContext {
  activityState: AgentActivityState;
  isMoving: boolean;
  runnerStatus: RunnerStatus;
  justCompleted?: boolean;
  /** When false during review/a2a (standing beside a desk), never play seated typing animation. */
  isSeated?: boolean;
}

export function deriveAgentAnimation(ctx: AnimationContext): AgentAnimation {
  if (ctx.runnerStatus === 'error') {
    return 'error';
  }
  if (ctx.justCompleted) {
    return 'celebrate';
  }
  if (ctx.isMoving) {
    return 'walk';
  }
  switch (ctx.activityState) {
    case 'meeting':
    case 'a2a':
      return 'talk';
    case 'review':
      return ctx.isSeated === false ? 'talk' : 'sit_type';
    case 'desk':
      return 'sit_type';
    case 'idle':
    default:
      return 'idle';
  }
}

export interface DestinationContext {
  meetingRoomId?: 'meeting_room_a' | 'meeting_room_b';
  meetingSeatIndex?: number;
  targetAgentId?: AgentRole | null;
  /** When true in A2A, this agent is the receiver and stays seated at their desk. */
  stayAtOwnDesk?: boolean;
  /** When set in A2A, route this agent to a shared meeting room (e.g. CEO meeting a non-exec visitor). */
  forceMeetingRoom?: 'meeting_room_a' | 'meeting_room_b';
  /** 0-based position in the visitor queue when multiple agents want to talk to the same colleague. */
  queueIndex?: number;
  profiles?: Record<string, AgentProfile>;
}

export interface ResolvedDestination {
  zoneId: ZoneId;
  position: Vec3;
  isSeated: boolean;
  facingYaw: number;
  monitorActive: boolean;
  consumesTokens: boolean;
}

/** Exact chair seat coordinate in front of the agent's desk (facing -Z toward monitor). */
export function getAgentChairPosition(
  agentId: AgentRole,
  profiles: Record<string, AgentProfile> = AGENT_PROFILES,
): Vec3 {
  const desk = profiles[agentId]?.deskPosition ?? ZONE_ANCHORS.reception;
  return {
    x: Number(desk.x.toFixed(2)),
    y: desk.y,
    z: Number((desk.z + 0.78).toFixed(2)),
  };
}

/** Clear standing spot next to a colleague's desk for A2A handoff (no clipping/overlap). */
export function getDeskVisitorPosition(
  targetAgentId: AgentRole,
  profiles: Record<string, AgentProfile> = AGENT_PROFILES,
): Vec3 {
  return getDeskVisitorSlot(targetAgentId, 0, profiles).position;
}

/**
 * Returns one of 6 well-spaced, room-safe standing visitor spots around a colleague's desk
 * so multiple simultaneous visitors NEVER stack on top of each other or clip into walls.
 */
export function getDeskVisitorSlot(
  targetAgentId: AgentRole,
  slotIndex: number,
  profiles: Record<string, AgentProfile> = AGENT_PROFILES,
): { position: Vec3; facingYaw: number } {
  const desk = profiles[targetAgentId]?.deskPosition ?? ZONE_ANCHORS.reception;
  const chairZ = desk.z + 0.78;
  const safeIdx = Math.max(0, Math.floor(slotIndex)) % 6;

  // Arc offsets around the front/sides of the desk (spaced >= 1.5m apart, never inside tabletop)
  const offsets: ReadonlyArray<readonly [number, number]> = [
    [1.35, 0.72],
    [-1.35, 0.72],
    [0.95, 2.02],
    [-0.95, 2.02],
    [2.15, 1.85],
    [-2.15, 1.85],
  ];
  const [ox, oz] = offsets[safeIdx]!;

  let x = desk.x + ox;
  let z = desk.z + oz;

  // Keep cleanly inside office perimeter walls
  x = Math.max(-14.1, Math.min(14.1, x));
  z = Math.max(-10.6, Math.min(10.6, z));

  // Keep north-side desks (Marketing/Security) north of the z=3.2 glass divider
  if (desk.z < 2.8 && Math.abs(desk.x) >= 6.0 && z > 2.45) {
    z = 2.45;
  }

  const pos: Vec3 = {
    x: Number(x.toFixed(2)),
    y: desk.y,
    z: Number(z.toFixed(2)),
  };
  const facingYaw = Math.atan2(desk.x - pos.x, chairZ - pos.z);
  return { position: pos, facingYaw };
}

export function getCafeteriaSlotPosition(agentId: AgentRole): Vec3 {
  const idx = Math.max(0, AGENT_ROLES.indexOf(agentId));
  const col = idx % 4;
  const row = Math.floor(idx / 4);
  const cafe = ZONE_ANCHORS.cafeteria;
  return {
    x: Number((cafe.x - 2.7 + col * 1.8).toFixed(2)),
    y: cafe.y,
    z: Number((cafe.z + 1.2 + row * 1.45).toFixed(2)),
  };
}

/**
 * Returns an unobstructed chair or outer perimeter spot around a round meeting table
 * (never the blocked center of the table!).
 */
export function getMeetingRoomSeatPosition(
  room: 'meeting_room_a' | 'meeting_room_b',
  slotIndex: number,
): { position: Vec3; isSeated: boolean; facingYaw: number } {
  const anchor = ZONE_ANCHORS[room];
  const safeSlot = Math.max(0, Math.floor(slotIndex));
  if (safeSlot < 4) {
    const angle = safeSlot * (Math.PI / 2);
    const dx = Math.cos(angle) * 2.05;
    const dz = Math.sin(angle) * 2.05;
    return {
      position: {
        x: Number((anchor.x + dx).toFixed(2)),
        y: anchor.y,
        z: Number((anchor.z + dz).toFixed(2)),
      },
      isSeated: true,
      facingYaw: Math.atan2(-dx, -dz),
    };
  }
  // Overflow slots (5+ simultaneous visitors) stand neatly on the outer diagonal ring
  const overflowAngle = Math.PI / 4 + ((safeSlot - 4) % 4) * (Math.PI / 2);
  const dx = Math.cos(overflowAngle) * 2.65;
  const dz = Math.sin(overflowAngle) * 2.65;
  return {
    position: {
      x: Number((anchor.x + dx).toFixed(2)),
      y: anchor.y,
      z: Number((anchor.z + dz).toFixed(2)),
    },
    isSeated: false,
    facingYaw: Math.atan2(-dx, -dz),
  };
}

export function resolveAgentDestination(
  agentId: AgentRole,
  activityState: AgentActivityState,
  context: DestinationContext = {},
): ResolvedDestination {
  const profiles: Record<string, AgentProfile> =
    context.profiles ?? AGENT_PROFILES;
  const profile = profiles[agentId] ?? AGENT_PROFILES.developer;

  if (activityState === 'idle') {
    // Each idle agent rests seated in their own chair with monitor off (0 tokens).
    return {
      zoneId: profile.homeZoneId,
      position: getAgentChairPosition(agentId, profiles),
      isSeated: true,
      facingYaw: Math.PI,
      monitorActive: false,
      consumesTokens: false,
    };
  }

  if (activityState === 'meeting') {
    const room = context.meetingRoomId ?? 'meeting_room_a';
    const seat = getMeetingRoomSeatPosition(room, context.meetingSeatIndex ?? 0);
    return {
      zoneId: room,
      position: seat.position,
      isSeated: seat.isSeated,
      facingYaw: seat.facingYaw,
      monitorActive: false,
      consumesTokens: true,
    };
  }

  if (
    (activityState === 'a2a' || activityState === 'review') &&
    context.targetAgentId
  ) {
    if (context.forceMeetingRoom) {
      const seat = getMeetingRoomSeatPosition(
        context.forceMeetingRoom,
        context.queueIndex ?? 0,
      );
      return {
        zoneId: context.forceMeetingRoom,
        position: seat.position,
        isSeated: seat.isSeated,
        facingYaw: seat.facingYaw,
        monitorActive: false,
        consumesTokens: true,
      };
    }

    if (context.stayAtOwnDesk) {
      return {
        zoneId: profile.homeZoneId,
        position: getAgentChairPosition(agentId, profiles),
        isSeated: true,
        // Turn slightly toward the visitor standing on +X side
        facingYaw: Math.PI * 0.72,
        monitorActive: true,
        consumesTokens: true,
      };
    }

    const targetProfile =
      profiles[context.targetAgentId] ?? AGENT_PROFILES.developer;
    if (canAgentAccessZone(agentId, targetProfile.homeZoneId, profiles)) {
      const slot = getDeskVisitorSlot(
        context.targetAgentId,
        context.queueIndex ?? 0,
        profiles,
      );
      return {
        zoneId: targetProfile.homeZoneId,
        position: slot.position,
        isSeated: false,
        facingYaw: slot.facingYaw,
        monitorActive: false,
        consumesTokens: true,
      };
    }

    // Target is in a restricted zone (e.g., CEO Office): use distinct chairs around Meeting Room A table!
    const seat = getMeetingRoomSeatPosition('meeting_room_a', context.queueIndex ?? 0);
    return {
      zoneId: 'meeting_room_a',
      position: seat.position,
      isSeated: seat.isSeated,
      facingYaw: seat.facingYaw,
      monitorActive: false,
      consumesTokens: true,
    };
  }

  // Default: 'desk' — seated in own chair facing glowing monitor
  return {
    zoneId: profile.homeZoneId,
    position: getAgentChairPosition(agentId, profiles),
    isSeated: true,
    facingYaw: Math.PI,
    monitorActive: true,
    consumesTokens: true,
  };
}
