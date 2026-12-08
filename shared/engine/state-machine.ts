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
    case 'desk':
    case 'review':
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
  const desk = profiles[targetAgentId]?.deskPosition ?? ZONE_ANCHORS.reception;
  return {
    x: Number((desk.x + 1.35).toFixed(2)),
    y: desk.y,
    z: Number((desk.z + 0.72).toFixed(2)),
  };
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
    const anchor = ZONE_ANCHORS[room];
    const seatIdx = context.meetingSeatIndex ?? 0;
    const angle = (seatIdx % 4) * (Math.PI / 2);
    const dx = Math.cos(angle) * 2.05;
    const dz = Math.sin(angle) * 2.05;
    return {
      zoneId: room,
      position: {
        x: Number((anchor.x + dx).toFixed(2)),
        y: anchor.y,
        z: Number((anchor.z + dz).toFixed(2)),
      },
      isSeated: true,
      // Face inward toward the center of the round meeting table
      facingYaw: Math.atan2(-dx, -dz),
      monitorActive: false,
      consumesTokens: true,
    };
  }

  if (
    (activityState === 'a2a' || activityState === 'review') &&
    context.targetAgentId
  ) {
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
      const basePos = getDeskVisitorPosition(context.targetAgentId, profiles);
      const queueOffset = Math.max(0, context.queueIndex ?? 0) * 1.1;
      return {
        zoneId: targetProfile.homeZoneId,
        position: {
          x: Number((basePos.x + queueOffset).toFixed(2)),
          y: basePos.y,
          z: basePos.z,
        },
        isSeated: false,
        // Face -X toward the colleague seated in their chair
        facingYaw: -Math.PI / 2,
        monitorActive: false,
        consumesTokens: true,
      };
    }

    // Target is in a restricted zone (e.g., CEO Office): meet in Meeting Room A instead.
    return {
      zoneId: 'meeting_room_a',
      position: { ...ZONE_ANCHORS.meeting_room_a },
      isSeated: false,
      facingYaw: 0,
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
