import type { AgentAnimation, AgentRole } from '@shared/index';

export interface LimbTargetPose {
  leftArmX: number;
  rightArmX: number;
  leftArmZ: number;
  rightArmZ: number;
  leftLegX: number;
  rightLegX: number;
  torsoPitchX: number;
  torsoTwistY: number;
  headYawY: number;
  headPitchX: number;
  bobY: number;
}

export type HeadgearStyle =
  | 'ceo_crown'
  | 'slick_hair'
  | 'bob_hair'
  | 'hoodie_cap'
  | 'headset'
  | 'beret'
  | 'visor_cap'
  | 'spiky_hair'
  | 'bun_hair'
  | 'founder_crown';

export type GlassesStyle = 'none' | 'round' | 'tech' | 'visor';
export type ChestStyle = 'tie' | 'lanyard' | 'hoodie' | 'badge' | 'jacket';

export interface MinifigAppearance {
  headgear: HeadgearStyle;
  hairColor: string;
  glasses: GlassesStyle;
  chest: ChestStyle;
}

/**
 * Shortest signed angular difference from `current` to `target` in [-PI, PI].
 * Prevents the classic 360-degree spin bug when crossing the +/-PI seam.
 */
export function wrapAngleDelta(current: number, target: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

/**
 * Frame-rate independent exponential damping for scalar values.
 */
export function dampValue(
  current: number,
  target: number,
  lambda: number,
  dt: number,
): number {
  if (dt <= 0) return current;
  const factor = 1 - Math.exp(-lambda * dt);
  return current + (target - current) * factor;
}

/**
 * Frame-rate independent shortest-arc angular damping.
 */
export function dampAngle(
  current: number,
  target: number,
  lambda: number,
  dt: number,
): number {
  if (dt <= 0) return current;
  const delta = wrapAngleDelta(current, target);
  const factor = 1 - Math.exp(-lambda * dt);
  return current + delta * factor;
}

/**
 * Computes grounded seat offset and leg forward shift from a smooth [0..1] seatBlend factor.
 * Standing hip pivot is at y = 0.50; chair seat surface is at y = 0.42.
 * Lowering root by 0.08 brings hips cleanly onto the cushion without floating or clipping.
 */
export function computeSeatOffsets(seatBlend: number): {
  rootOffsetY: number;
  legOffsetZ: number;
} {
  const b = Math.max(0, Math.min(1, seatBlend));
  return {
    rootOffsetY: b === 0 ? 0 : -0.08 * b,
    legOffsetZ: b === 0 ? 0 : 0.05 * b,
  };
}

/**
 * Computes articulated target angles for a LEGO minifigure across all animation states.
 * All angles are designed to be smoothly damped toward inside useFrame so state changes never snap.
 */
export function computeLimbTargets(
  anim: AgentAnimation,
  isSeated: boolean,
  walkPhase: number,
  time: number,
  phaseOffset = 0,
): LimbTargetPose {
  const t = time + phaseOffset;
  const seatedLegX = isSeated ? -Math.PI / 2 : 0;

  if (anim === 'walk') {
    const swing = Math.sin(walkPhase) * 0.68;
    const strideBounce = Math.abs(Math.sin(walkPhase)) * 0.048;
    return {
      leftArmX: swing,
      rightArmX: -swing,
      leftArmZ: 0.09,
      rightArmZ: -0.09,
      leftLegX: -swing * 0.82,
      rightLegX: swing * 0.82,
      torsoPitchX: 0.07,
      torsoTwistY: Math.sin(walkPhase) * 0.08,
      headYawY: Math.sin(walkPhase * 0.5) * 0.07,
      headPitchX: -0.02,
      bobY: strideBounce,
    };
  }

  if (anim === 'sit_type') {
    if (!isSeated) {
      // Standing inspection/review beside a colleague's desk — feet firmly planted, never sitting in mid-air!
      return {
        leftArmX: -0.68 + Math.sin(t * 4.4) * 0.14,
        rightArmX: -0.62 + Math.cos(t * 4.8) * 0.14,
        leftArmZ: 0.12,
        rightArmZ: -0.12,
        leftLegX: 0,
        rightLegX: 0,
        torsoPitchX: 0.05,
        torsoTwistY: Math.sin(t * 2.2) * 0.05,
        headYawY: Math.sin(t * 2.4) * 0.12,
        headPitchX: 0.06,
        bobY: Math.abs(Math.sin(t * 2.4)) * 0.01,
      };
    }
    const typeL = Math.sin(t * 14) * 0.13;
    const typeR = Math.sin(t * 14 + Math.PI * 0.85) * 0.13;
    return {
      leftArmX: -1.18 + typeL,
      rightArmX: -1.18 + typeR,
      leftArmZ: -0.1,
      rightArmZ: 0.1,
      leftLegX: seatedLegX,
      rightLegX: seatedLegX,
      torsoPitchX: 0.09 + Math.sin(t * 2.4) * 0.015,
      torsoTwistY: Math.sin(t * 1.6) * 0.03,
      headYawY: Math.sin(t * 1.8) * 0.09,
      headPitchX: 0.1 + Math.sin(t * 3.1) * 0.025,
      bobY: 0,
    };
  }

  if (anim === 'talk') {
    return {
      leftArmX: -0.82 + Math.sin(t * 5.8) * 0.28,
      rightArmX: -0.72 + Math.cos(t * 6.4) * 0.32,
      leftArmZ: 0.16 + Math.sin(t * 3.2) * 0.06,
      rightArmZ: -0.16 - Math.cos(t * 3.5) * 0.06,
      leftLegX: seatedLegX,
      rightLegX: seatedLegX,
      torsoPitchX: 0.03,
      torsoTwistY: Math.sin(t * 2.9) * 0.07,
      headYawY: Math.sin(t * 3.6) * 0.16,
      headPitchX: Math.sin(t * 5.2) * 0.07,
      bobY: isSeated ? 0 : Math.abs(Math.sin(t * 2.9)) * 0.014,
    };
  }

  if (anim === 'celebrate') {
    const hop = isSeated ? 0 : Math.abs(Math.sin(t * 7.2)) * 0.22;
    return {
      leftArmX: -2.75 + Math.sin(t * 11) * 0.2,
      rightArmX: -2.75 - Math.sin(t * 11) * 0.2,
      leftArmZ: 0.24,
      rightArmZ: -0.24,
      leftLegX: isSeated ? -Math.PI / 2 : Math.sin(t * 7.2) * 0.15,
      rightLegX: isSeated ? -Math.PI / 2 : -Math.sin(t * 7.2) * 0.15,
      torsoPitchX: -0.06,
      torsoTwistY: Math.sin(t * 5.5) * 0.14,
      headYawY: Math.sin(t * 4.5) * 0.12,
      headPitchX: -0.12,
      bobY: hop,
    };
  }

  if (anim === 'error') {
    return {
      leftArmX: -1.95 + Math.sin(t * 9) * 0.08,
      rightArmX: -1.95 - Math.sin(t * 9) * 0.08,
      leftArmZ: -0.12,
      rightArmZ: 0.12,
      leftLegX: seatedLegX,
      rightLegX: seatedLegX,
      torsoPitchX: 0.12,
      torsoTwistY: Math.sin(t * 14) * 0.05,
      headYawY: Math.sin(t * 16) * 0.26,
      headPitchX: 0.08,
      bobY: 0,
    };
  }

  // Gentle living idle breathing & micro-glances
  const breathe = Math.sin(t * 2.1);
  return {
    leftArmX: isSeated ? -0.52 + breathe * 0.03 : 0.04 + breathe * 0.04,
    rightArmX: isSeated ? -0.52 - breathe * 0.03 : 0.04 - breathe * 0.04,
    leftArmZ: 0.08,
    rightArmZ: -0.08,
    leftLegX: seatedLegX,
    rightLegX: seatedLegX,
    torsoPitchX: breathe * 0.016,
    torsoTwistY: Math.sin(t * 0.9) * 0.025,
    headYawY: Math.sin(t * 1.15) * 0.11,
    headPitchX: Math.sin(t * 0.8) * 0.03,
    bobY: isSeated ? 0 : Math.max(0, breathe) * 0.008,
  };
}

const ROLE_APPEARANCES: Record<string, MinifigAppearance> = {
  ai_ceo: {
    headgear: 'ceo_crown',
    hairColor: '#1E293B',
    glasses: 'none',
    chest: 'tie',
  },
  product_manager: {
    headgear: 'bob_hair',
    hairColor: '#5C3317',
    glasses: 'round',
    chest: 'lanyard',
  },
  tech_lead: {
    headgear: 'slick_hair',
    hairColor: '#334155',
    glasses: 'tech',
    chest: 'jacket',
  },
  developer: {
    headgear: 'headset',
    hairColor: '#27272A',
    glasses: 'none',
    chest: 'hoodie',
  },
  code_reviewer: {
    headgear: 'spiky_hair',
    hairColor: '#7C2D12',
    glasses: 'round',
    chest: 'badge',
  },
  qa_engineer: {
    headgear: 'hoodie_cap',
    hairColor: '#0F766E',
    glasses: 'tech',
    chest: 'lanyard',
  },
  security_auditor: {
    headgear: 'visor_cap',
    hairColor: '#0F172A',
    glasses: 'visor',
    chest: 'badge',
  },
  content_strategist: {
    headgear: 'bun_hair',
    hairColor: '#92400E',
    glasses: 'none',
    chest: 'jacket',
  },
  designer: {
    headgear: 'beret',
    hairColor: '#BE185D',
    glasses: 'round',
    chest: 'jacket',
  },
  copywriter: {
    headgear: 'bob_hair',
    hairColor: '#7E22CE',
    glasses: 'none',
    chest: 'lanyard',
  },
  doc_engineer: {
    headgear: 'slick_hair',
    hairColor: '#1E3A2F',
    glasses: 'round',
    chest: 'badge',
  },
  release_manager: {
    headgear: 'hoodie_cap',
    hairColor: '#1E293B',
    glasses: 'none',
    chest: 'jacket',
  },
  founder: {
    headgear: 'founder_crown',
    hairColor: '#0F172A',
    glasses: 'none',
    chest: 'tie',
  },
};

const FALLBACK_STYLES: readonly MinifigAppearance[] = [
  { headgear: 'slick_hair', hairColor: '#3F2718', glasses: 'none', chest: 'lanyard' },
  { headgear: 'bob_hair', hairColor: '#1E293B', glasses: 'round', chest: 'jacket' },
  { headgear: 'spiky_hair', hairColor: '#78350F', glasses: 'tech', chest: 'hoodie' },
  { headgear: 'beret', hairColor: '#0F4C81', glasses: 'none', chest: 'badge' },
];

export function getMinifigAppearance(agentId: AgentRole | 'founder'): MinifigAppearance {
  const exact = ROLE_APPEARANCES[agentId];
  if (exact) return exact;
  let hash = 0;
  for (let i = 0; i < agentId.length; i += 1) {
    hash = (hash * 31 + agentId.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_STYLES[hash % FALLBACK_STYLES.length]!;
}

export interface SpeakerBubbleAnchor {
  id: string;
  x: number;
  z: number;
}

/**
 * Assigns non-overlapping vertical offsets to simultaneous 3D speech bubbles
 * whenever two active speakers stand within `minHorizontalDist` meters of each other.
 */
export function computeBubbleVerticalOffsets(
  speakers: readonly SpeakerBubbleAnchor[],
  minHorizontalDist = 3.8,
  tierHeight = 1.18,
): Record<string, number> {
  const offsets: Record<string, number> = {};
  const placed: Array<SpeakerBubbleAnchor & { tier: number }> = [];

  for (const speaker of speakers) {
    const usedTiers = new Set<number>();
    for (const prev of placed) {
      if (Math.hypot(speaker.x - prev.x, speaker.z - prev.z) < minHorizontalDist) {
        usedTiers.add(prev.tier);
      }
    }
    let tier = 0;
    while (usedTiers.has(tier)) {
      tier += 1;
    }
    placed.push({ ...speaker, tier });
    offsets[speaker.id] = Number((tier * tierHeight).toFixed(3));
  }

  return offsets;
}
