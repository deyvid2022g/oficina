'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Billboard, RoundedBox, Text } from '@react-three/drei';
import * as THREE from 'three';
import {
  AGENT_PROFILES,
  type AgentProfile,
  type AgentRole,
  type AgentRuntimeState,
  type Vec3,
} from '@shared/index';
import { computeOfficePath } from '@/lib/navmesh';
import {
  computeLimbTargets,
  computeSeatOffsets,
  dampAngle,
  dampValue,
  getMinifigAppearance,
  type GlassesStyle,
  type HeadgearStyle,
} from '@/lib/animation-math';
import {
  getContactShadowTexture,
  getMinifigFaceTexture,
  getSharedClawGeometry,
  getSharedTorsoGeometry,
  type FaceExpression,
} from './lego-textures';
import { A2ADialogueBubble } from './A2ADialogueBubble';

const LEGO_ABS_ROUGHNESS = 0.22;
const LEGO_ABS_METALNESS = 0.05;
const CONFETTI_COLORS = ['#D01012', '#F2CD37', '#0055BF', '#237841', '#FE8A18', '#A855F7'];

// Pre-allocated module-scope scratch vectors (zero GC allocations inside useFrame)
const _targetVec = new THREE.Vector3();
const _diffVec = new THREE.Vector3();

/**
 * Role-specific sculpted LEGO headgear (hairstyles, caps, headsets, beret, CEO/Founder crown).
 */
export function MinifigHeadgear({
  style,
  hairColor,
  accentColor,
}: {
  style: HeadgearStyle;
  hairColor: string;
  accentColor: string;
}) {
  if (style === 'ceo_crown' || style === 'founder_crown') {
    const isFounder = style === 'founder_crown';
    return (
      <group position={[0, 0.17, 0]}>
        {/* Sculpted executive hair base */}
        <mesh position={[0, -0.02, -0.02]} castShadow>
          <cylinderGeometry args={[0.23, 0.235, 0.14, 18]} />
          <meshStandardMaterial color={hairColor} roughness={0.32} />
        </mesh>
        <mesh position={[0, 0.04, 0.04]} castShadow>
          <boxGeometry args={[0.38, 0.1, 0.28]} />
          <meshStandardMaterial color={hairColor} roughness={0.32} />
        </mesh>
        {/* Metallic Gold Crown Emblem */}
        <mesh position={[0, 0.13, 0]} castShadow>
          <cylinderGeometry args={[0.14, 0.16, 0.1, 6]} />
          <meshStandardMaterial
            color={isFounder ? '#FACC15' : '#F59E0B'}
            roughness={0.18}
            metalness={0.82}
          />
        </mesh>
        {[0, 1, 2, 3, 4].map((i) => {
          const a = (i / 5) * Math.PI * 2;
          return (
            <mesh
              key={i}
              position={[Math.cos(a) * 0.11, 0.2, Math.sin(a) * 0.11]}
            >
              <coneGeometry args={[0.036, 0.08, 6]} />
              <meshStandardMaterial
                color="#FDE047"
                roughness={0.16}
                metalness={0.85}
              />
            </mesh>
          );
        })}
      </group>
    );
  }

  if (style === 'headset') {
    return (
      <group>
        {/* Short developer hair */}
        <mesh position={[0, 0.16, -0.02]} castShadow>
          <cylinderGeometry args={[0.23, 0.235, 0.13, 16]} />
          <meshStandardMaterial color={hairColor} roughness={0.38} />
        </mesh>
        {/* Over-ear studio headset band */}
        <mesh position={[0, 0.12, 0]} rotation={[0, Math.PI / 2, 0]} castShadow>
          <torusGeometry args={[0.25, 0.028, 8, 18, Math.PI]} />
          <meshStandardMaterial color="#0F172A" roughness={0.3} metalness={0.4} />
        </mesh>
        {/* Ear cups */}
        {[-0.245, 0.245].map((ex, i) => (
          <group key={i} position={[ex, 0.02, 0]}>
            <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.085, 0.085, 0.055, 14]} />
              <meshStandardMaterial color="#1E293B" roughness={0.32} metalness={0.45} />
            </mesh>
            <mesh
              position={[ex > 0 ? 0.03 : -0.03, 0, 0]}
              rotation={[0, 0, Math.PI / 2]}
            >
              <cylinderGeometry args={[0.05, 0.05, 0.015, 12]} />
              <meshStandardMaterial
                color={accentColor}
                emissive={accentColor}
                emissiveIntensity={0.4}
              />
            </mesh>
          </group>
        ))}
        {/* Mic boom */}
        <mesh position={[0.2, -0.05, 0.14]} rotation={[0.4, -0.5, 0]}>
          <cylinderGeometry args={[0.012, 0.012, 0.22, 8]} />
          <meshStandardMaterial color="#334155" roughness={0.4} />
        </mesh>
      </group>
    );
  }

  if (style === 'beret') {
    return (
      <group position={[0, 0.18, 0]}>
        <mesh position={[0.04, 0.03, -0.01]} rotation={[0.1, 0, -0.22]} castShadow>
          <cylinderGeometry args={[0.27, 0.21, 0.12, 18]} />
          <meshStandardMaterial color={hairColor} roughness={0.62} />
        </mesh>
        <mesh position={[0.07, 0.11, -0.02]}>
          <cylinderGeometry args={[0.025, 0.025, 0.06, 8]} />
          <meshStandardMaterial color={hairColor} roughness={0.62} />
        </mesh>
      </group>
    );
  }

  if (style === 'hoodie_cap' || style === 'visor_cap') {
    return (
      <group position={[0, 0.17, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.232, 0.238, 0.15, 18]} />
          <meshStandardMaterial color={hairColor} roughness={0.42} />
        </mesh>
        {/* Cap brim */}
        <mesh position={[0, -0.04, 0.18]} rotation={[0.14, 0, 0]} castShadow>
          <boxGeometry args={[0.34, 0.04, 0.24]} />
          <meshStandardMaterial
            color={style === 'visor_cap' ? accentColor : hairColor}
            roughness={LEGO_ABS_ROUGHNESS}
          />
        </mesh>
        {/* Top cap button */}
        <mesh position={[0, 0.09, 0]}>
          <sphereGeometry args={[0.04, 8, 8]} />
          <meshStandardMaterial color={accentColor} roughness={LEGO_ABS_ROUGHNESS} />
        </mesh>
      </group>
    );
  }

  if (style === 'bob_hair') {
    return (
      <group>
        <mesh position={[0, 0.16, -0.01]} castShadow>
          <cylinderGeometry args={[0.24, 0.245, 0.14, 18]} />
          <meshStandardMaterial color={hairColor} roughness={0.36} />
        </mesh>
        {/* Back hair curtain + side bobs */}
        <mesh position={[0, -0.01, -0.14]} castShadow>
          <boxGeometry args={[0.47, 0.34, 0.2]} />
          <meshStandardMaterial color={hairColor} roughness={0.36} />
        </mesh>
        {[-0.22, 0.22].map((sx, i) => (
          <mesh key={i} position={[sx, -0.01, -0.01]} castShadow>
            <boxGeometry args={[0.08, 0.32, 0.22]} />
            <meshStandardMaterial color={hairColor} roughness={0.36} />
          </mesh>
        ))}
      </group>
    );
  }

  if (style === 'bun_hair') {
    return (
      <group>
        <mesh position={[0, 0.16, -0.01]} castShadow>
          <cylinderGeometry args={[0.238, 0.242, 0.14, 18]} />
          <meshStandardMaterial color={hairColor} roughness={0.36} />
        </mesh>
        <mesh position={[0, 0.27, -0.09]} castShadow>
          <sphereGeometry args={[0.125, 14, 12]} />
          <meshStandardMaterial color={hairColor} roughness={0.36} />
        </mesh>
      </group>
    );
  }

  if (style === 'spiky_hair') {
    return (
      <group position={[0, 0.16, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.23, 0.236, 0.12, 16]} />
          <meshStandardMaterial color={hairColor} roughness={0.38} />
        </mesh>
        {(
          [
            [-0.1, 0.11, 0.04, -0.25],
            [0.0, 0.13, 0.06, 0.0],
            [0.1, 0.11, 0.04, 0.25],
            [-0.06, 0.1, -0.08, -0.15],
            [0.07, 0.1, -0.08, 0.15],
          ] as ReadonlyArray<readonly [number, number, number, number]>
        ).map(([sx, sy, sz, rz], idx) => (
          <mesh key={idx} position={[sx, sy, sz]} rotation={[0.15, 0, rz]} castShadow>
            <coneGeometry args={[0.065, 0.14, 6]} />
            <meshStandardMaterial color={hairColor} roughness={0.38} />
          </mesh>
        ))}
      </group>
    );
  }

  // Default: sleek parted LEGO hair
  return (
    <group position={[0, 0.16, -0.01]}>
      <mesh castShadow>
        <cylinderGeometry args={[0.235, 0.24, 0.13, 18]} />
        <meshStandardMaterial color={hairColor} roughness={0.34} />
      </mesh>
      <mesh position={[0.03, 0.05, 0.07]} rotation={[0.1, 0, -0.12]} castShadow>
        <boxGeometry args={[0.36, 0.09, 0.22]} />
        <meshStandardMaterial color={hairColor} roughness={0.34} />
      </mesh>
    </group>
  );
}

/**
 * Optional LEGO glasses or AppSec visor mounted cleanly in front of the eyes.
 */
export function MinifigGlasses({
  style,
  accentColor,
}: {
  style: GlassesStyle;
  accentColor: string;
}) {
  if (style === 'none') return null;

  if (style === 'visor') {
    return (
      <mesh position={[0, 0.03, 0.215]}>
        <boxGeometry args={[0.34, 0.1, 0.05]} />
        <meshPhysicalMaterial
          color={accentColor}
          emissive={accentColor}
          emissiveIntensity={0.35}
          transparent
          opacity={0.72}
          roughness={0.1}
          metalness={0.3}
        />
      </mesh>
    );
  }

  const isRound = style === 'round';
  return (
    <group position={[0, 0.025, 0.222]}>
      {[-0.085, 0.085].map((gx, i) => (
        <mesh key={i} position={[gx, 0, 0]}>
          {isRound ? (
            <torusGeometry args={[0.058, 0.011, 6, 16]} />
          ) : (
            <boxGeometry args={[0.12, 0.08, 0.018]} />
          )}
          <meshStandardMaterial
            color="#0F172A"
            roughness={0.25}
            metalness={0.6}
            wireframe={!isRound}
          />
        </mesh>
      ))}
      {/* Bridge */}
      <mesh position={[0, 0.006, 0]}>
        <boxGeometry args={[0.055, 0.016, 0.016]} />
        <meshStandardMaterial color="#0F172A" roughness={0.25} metalness={0.6} />
      </mesh>
    </group>
  );
}

export function LegoMinifig({
  agentId,
  profile: profileProp,
  runtime,
  activeSpeech,
  speechVariant,
  speechYOffset = 0,
  isSelected,
  onSelect,
}: {
  agentId: AgentRole;
  profile?: AgentProfile;
  runtime: AgentRuntimeState;
  activeSpeech: string | null;
  speechVariant: 'a2a' | 'meeting';
  speechYOffset?: number;
  isSelected: boolean;
  onSelect: (id: AgentRole) => void;
}) {
  const profile =
    profileProp ??
    AGENT_PROFILES[agentId as keyof typeof AGENT_PROFILES] ??
    AGENT_PROFILES.developer;

  const [hovered, setHovered] = useState(false);

  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const confettiRef = useRef<THREE.Group>(null);
  const nameplateRef = useRef<THREE.Group>(null);

  const currentPosRef = useRef<THREE.Vector3>(
    new THREE.Vector3(runtime.position.x, runtime.position.y, runtime.position.z),
  );
  const currentYawRef = useRef<number>(runtime.facingYaw);
  const seatBlendRef = useRef<number>(runtime.isSeated ? 1 : 0);
  const walkPhaseRef = useRef<number>(0);
  const pathRef = useRef<Vec3[]>([]);
  const waypointIndexRef = useRef(0);

  // Deterministic personal phase offset so 12 idle agents never bob in robotic unison
  const phaseOffset = useMemo(() => {
    let h = 0;
    for (let i = 0; i < agentId.length; i += 1) {
      h = (h * 37 + agentId.charCodeAt(i)) % 1000;
    }
    return (h / 1000) * Math.PI * 2;
  }, [agentId]);

  const appearance = useMemo(() => getMinifigAppearance(agentId), [agentId]);
  const torsoGeo = useMemo(() => getSharedTorsoGeometry(), []);
  const clawGeo = useMemo(() => getSharedClawGeometry(), []);
  const shadowTex = useMemo(() => getContactShadowTexture(), []);

  // Choose expressive LEGO face texture based on current animation/activity
  const faceExpression: FaceExpression =
    runtime.animation === 'error'
      ? 'error'
      : runtime.animation === 'celebrate'
        ? 'happy'
        : runtime.animation === 'talk' || Boolean(activeSpeech)
          ? 'talking'
          : runtime.animation === 'sit_type'
            ? 'focused'
            : 'neutral';

  const faceTexture = useMemo(
    () => getMinifigFaceTexture(profile.legoColors.head, faceExpression),
    [profile.legoColors.head, faceExpression],
  );

  // Recompute NavMesh path ONLY when target coordinates actually change (prevents per-tick A* churn!)
  const targetX = Number(runtime.targetPosition.x.toFixed(2));
  const targetY = Number(runtime.targetPosition.y.toFixed(2));
  const targetZ = Number(runtime.targetPosition.z.toFixed(2));

  useEffect(() => {
    const start: Vec3 = {
      x: currentPosRef.current.x,
      y: currentPosRef.current.y,
      z: currentPosRef.current.z,
    };
    const nextPath = computeOfficePath(agentId, start, {
      x: targetX,
      y: targetY,
      z: targetZ,
    });
    pathRef.current = nextPath;
    waypointIndexRef.current = 0;
  }, [agentId, targetX, targetY, targetZ]);

  const confettiPieces = useMemo(
    () =>
      CONFETTI_COLORS.map((color, i) => ({
        color,
        angle: (i / CONFETTI_COLORS.length) * Math.PI * 2,
        radius: 0.48 + (i % 2) * 0.14,
        heightOffset: (i % 3) * 0.16,
      })),
    [],
  );

  useFrame((state, delta) => {
    const root = rootRef.current;
    const body = bodyRef.current;
    const torso = torsoRef.current;
    const lArm = leftArmRef.current;
    const rArm = rightArmRef.current;
    const lLeg = leftLegRef.current;
    const rLeg = rightLegRef.current;
    const head = headRef.current;
    if (!root || !body || !torso || !lArm || !rArm || !lLeg || !rLeg || !head) return;

    const dt = Math.min(delta, 0.08);
    const t = state.clock.elapsedTime;
    let movingAlongNavMesh = false;

    // 1. Move smoothly along NavMesh waypoints (zero GC allocations)
    const waypoints = pathRef.current;
    if (waypoints.length > 0 && waypointIndexRef.current < waypoints.length) {
      const wp = waypoints[waypointIndexRef.current]!;
      _targetVec.set(wp.x, wp.y, wp.z);
      _diffVec.subVectors(_targetVec, currentPosRef.current);
      const dist = _diffVec.length();
      const walkSpeed = 3.8;

      if (dist > 0.06) {
        movingAlongNavMesh = true;
        const step = Math.min(dist, walkSpeed * dt);
        _diffVec.multiplyScalar(step / dist);
        currentPosRef.current.add(_diffVec);

        // Advance stride phase proportionally to actual ground distance traveled (zero foot slide!)
        walkPhaseRef.current += step * 5.6;

        // Shortest-arc damped yaw rotation (fixes 360-degree flip bug!)
        const desiredYaw = Math.atan2(_diffVec.x, _diffVec.z);
        currentYawRef.current = dampAngle(currentYawRef.current, desiredYaw, 11, dt);
      } else {
        currentPosRef.current.copy(_targetVec);
        waypointIndexRef.current += 1;
      }
    }

    // 2. Smoothly face target orientation when arrived; ONLY sit if physically at the chair!
    const distToFinalTarget = Math.hypot(
      targetX - currentPosRef.current.x,
      targetZ - currentPosRef.current.z,
    );
    const isSeatedTarget =
      !movingAlongNavMesh && runtime.isSeated && distToFinalTarget < 0.45;
    if (!movingAlongNavMesh) {
      currentYawRef.current = dampAngle(
        currentYawRef.current,
        runtime.facingYaw,
        9.5,
        dt,
      );
    }

    // 3. Smooth seat/stand transition blend (no abrupt vertical snapping!)
    seatBlendRef.current = dampValue(
      seatBlendRef.current,
      isSeatedTarget ? 1 : 0,
      10,
      dt,
    );
    const { rootOffsetY, legOffsetZ } = computeSeatOffsets(seatBlendRef.current);

    // 4. Compute articulated pose targets & exponentially damp every joint
    const anim = movingAlongNavMesh ? 'walk' : runtime.animation;
    const pose = computeLimbTargets(
      anim,
      isSeatedTarget,
      walkPhaseRef.current,
      t,
      phaseOffset,
    );

    const jointLambda = anim === 'walk' ? 16 : 12;
    lArm.rotation.x = dampValue(lArm.rotation.x, pose.leftArmX, jointLambda, dt);
    rArm.rotation.x = dampValue(rArm.rotation.x, pose.rightArmX, jointLambda, dt);
    lArm.rotation.z = dampValue(lArm.rotation.z, pose.leftArmZ, jointLambda, dt);
    rArm.rotation.z = dampValue(rArm.rotation.z, pose.rightArmZ, jointLambda, dt);
    lLeg.rotation.x = dampValue(lLeg.rotation.x, pose.leftLegX, jointLambda, dt);
    rLeg.rotation.x = dampValue(rLeg.rotation.x, pose.rightLegX, jointLambda, dt);
    lLeg.position.z = dampValue(lLeg.position.z, legOffsetZ, 12, dt);
    rLeg.position.z = dampValue(rLeg.position.z, legOffsetZ, 12, dt);

    torso.rotation.x = dampValue(torso.rotation.x, pose.torsoPitchX, 10, dt);
    torso.rotation.y = dampValue(torso.rotation.y, pose.torsoTwistY, 10, dt);
    head.rotation.y = dampValue(head.rotation.y, pose.headYawY, 11, dt);
    head.rotation.x = dampValue(head.rotation.x, pose.headPitchX, 11, dt);

    root.position.set(
      currentPosRef.current.x,
      currentPosRef.current.y,
      currentPosRef.current.z,
    );
    body.position.y = rootOffsetY + pose.bobY;
    body.rotation.y = currentYawRef.current;

    // Grounded contact shadow subtly shrinks when jumping/celebrating
    if (shadowRef.current) {
      const s = Math.max(0.62, 1 - pose.bobY * 1.4);
      shadowRef.current.scale.set(s, s, 1);
    }

    // Swirl celebration LEGO confetti studs
    if (confettiRef.current) {
      confettiRef.current.rotation.y = t * 2.6;
      confettiRef.current.position.y = 1.92 + Math.sin(t * 5.2) * 0.14;
    }

    // Keep floating 3D nameplate compact at close-up zoom while staying readable in wide overview
    if (nameplateRef.current) {
      const camDist = state.camera.position.distanceTo(root.position);
      const scale = THREE.MathUtils.clamp(camDist / 24, 0.34, 0.94);
      nameplateRef.current.scale.setScalar(scale);
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onSelect(agentId);
  };

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHovered(true);
    if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
  };

  const handlePointerOut = () => {
    setHovered(false);
    if (typeof document !== 'undefined') document.body.style.cursor = 'auto';
  };

  const nameplateWidth = Math.max(1.26, profile.displayName.length * 0.088 + 0.38);

  return (
    <group
      ref={rootRef}
      onClick={handleClick}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* Grounded Soft Radial Contact Shadow Disc (y = 0.012, never clips into floor) */}
      <mesh
        ref={shadowRef}
        position={[0, 0.012, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={1}
      >
        <circleGeometry args={[0.46, 20]} />
        <meshBasicMaterial
          map={shadowTex ?? undefined}
          color="#080D1A"
          transparent
          opacity={shadowTex ? 0.65 : 0.25}
          depthWrite={false}
        />
      </mesh>

      {/* Selection / Hover / Error Floor Ring (y = 0.018 above floor pads) */}
      {(isSelected || hovered || runtime.animation === 'error') && (
        <mesh
          position={[0, 0.018, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={2}
        >
          <ringGeometry args={[0.42, 0.54, 28]} />
          <meshStandardMaterial
            color={
              runtime.animation === 'error'
                ? '#EF4444'
                : isSelected
                  ? '#38BDF8'
                  : '#FCD34D'
            }
            emissive={
              runtime.animation === 'error'
                ? '#EF4444'
                : isSelected
                  ? '#38BDF8'
                  : '#F59E0B'
            }
            emissiveIntensity={isSelected ? 1.5 : 0.9}
            transparent
            opacity={isSelected ? 0.95 : 0.72}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-2}
          />
        </mesh>
      )}

      {/* Articulated LEGO Body (y-bob & yaw driven smoothly inside useFrame) */}
      <group ref={bodyRef}>
        {/* Pelvis / Hip Connector Brick (eliminates waist-to-leg gap when sitting/walking!) */}
        <mesh position={[0, 0.51, 0]} castShadow>
          <boxGeometry args={[0.44, 0.11, 0.23]} />
          <meshStandardMaterial
            color={profile.legoColors.legs}
            roughness={LEGO_ABS_ROUGHNESS}
            metalness={LEGO_ABS_METALNESS}
          />
        </mesh>

        {/* Left Sculpted LEGO Leg with Foot Toe (hip pivot at y=0.50, sole at y=0.00!) */}
        <group ref={leftLegRef} position={[-0.125, 0.5, 0]}>
          {/* Thigh + shin block */}
          <mesh position={[0, -0.22, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.195, 0.44, 0.2]} />
            <meshStandardMaterial
              color={profile.legoColors.legs}
              roughness={LEGO_ABS_ROUGHNESS}
              metalness={LEGO_ABS_METALNESS}
            />
          </mesh>
          {/* Classic LEGO Foot Toe */}
          <mesh position={[0, -0.455, 0.03]} castShadow receiveShadow>
            <boxGeometry args={[0.195, 0.09, 0.26]} />
            <meshStandardMaterial
              color={profile.legoColors.legs}
              roughness={LEGO_ABS_ROUGHNESS}
              metalness={LEGO_ABS_METALNESS}
            />
          </mesh>
        </group>

        {/* Right Sculpted LEGO Leg with Foot Toe */}
        <group ref={rightLegRef} position={[0.125, 0.5, 0]}>
          <mesh position={[0, -0.22, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.195, 0.44, 0.2]} />
            <meshStandardMaterial
              color={profile.legoColors.legs}
              roughness={LEGO_ABS_ROUGHNESS}
              metalness={LEGO_ABS_METALNESS}
            />
          </mesh>
          <mesh position={[0, -0.455, 0.03]} castShadow receiveShadow>
            <boxGeometry args={[0.195, 0.09, 0.26]} />
            <meshStandardMaterial
              color={profile.legoColors.legs}
              roughness={LEGO_ABS_ROUGHNESS}
              metalness={LEGO_ABS_METALNESS}
            />
          </mesh>
        </group>

        {/* Upper Body Pivot (Torso + Arms + Head lean & twist naturally together!) */}
        <group ref={torsoRef} position={[0, 0.55, 0]}>
          {/* Iconic Tapered Beveled LEGO Torso */}
          <mesh geometry={torsoGeo} castShadow receiveShadow>
            <meshStandardMaterial
              color={profile.legoColors.torso}
              roughness={LEGO_ABS_ROUGHNESS}
              metalness={LEGO_ABS_METALNESS}
            />
          </mesh>

          {/* Role-specific Chest Detail (Tie / Lanyard / Hoodie / Jacket / Badge) */}
          {appearance.chest === 'tie' && (
            <>
              <mesh position={[0, 0.37, 0.132]}>
                <boxGeometry args={[0.16, 0.07, 0.015]} />
                <meshStandardMaterial color="#F8FAFC" roughness={0.35} />
              </mesh>
              <mesh position={[0, 0.21, 0.136]}>
                <boxGeometry args={[0.075, 0.28, 0.016]} />
                <meshStandardMaterial
                  color={profile.legoColors.accent}
                  roughness={0.25}
                  metalness={0.2}
                />
              </mesh>
            </>
          )}
          {appearance.chest === 'lanyard' && (
            <>
              <mesh position={[0, 0.29, 0.132]}>
                <boxGeometry args={[0.03, 0.22, 0.014]} />
                <meshStandardMaterial color={profile.legoColors.accent} roughness={0.35} />
              </mesh>
              <mesh position={[0, 0.15, 0.136]}>
                <boxGeometry args={[0.14, 0.1, 0.018]} />
                <meshStandardMaterial color="#F8FAFC" roughness={0.3} />
              </mesh>
            </>
          )}
          {appearance.chest === 'hoodie' && (
            <>
              <mesh position={[0, 0.12, 0.132]}>
                <boxGeometry args={[0.26, 0.12, 0.018]} />
                <meshStandardMaterial color="#1E293B" roughness={0.55} />
              </mesh>
              {[-0.06, 0.06].map((dx, i) => (
                <mesh key={i} position={[dx, 0.32, 0.134]}>
                  <boxGeometry args={[0.018, 0.16, 0.014]} />
                  <meshStandardMaterial color="#F8FAFC" roughness={0.4} />
                </mesh>
              ))}
            </>
          )}
          {appearance.chest === 'jacket' && (
            <>
              <mesh position={[0, 0.22, 0.132]}>
                <boxGeometry args={[0.12, 0.38, 0.014]} />
                <meshStandardMaterial color="#F8FAFC" roughness={0.4} />
              </mesh>
              <mesh position={[0.1, 0.3, 0.136]}>
                <boxGeometry args={[0.08, 0.05, 0.014]} />
                <meshStandardMaterial color={profile.legoColors.accent} roughness={0.3} />
              </mesh>
            </>
          )}
          {appearance.chest === 'badge' && (
            <mesh position={[0.08, 0.3, 0.134]}>
              <boxGeometry args={[0.13, 0.09, 0.018]} />
              <meshStandardMaterial
                color={profile.legoColors.accent}
                roughness={0.22}
                metalness={0.35}
              />
            </mesh>
          )}

          {/* Left Articulated LEGO Arm + C-Claw Hand */}
          <group ref={leftArmRef} position={[-0.275, 0.39, 0]}>
            {/* Shoulder cap */}
            <mesh castShadow>
              <sphereGeometry args={[0.072, 10, 10]} />
              <meshStandardMaterial
                color={profile.legoColors.torso}
                roughness={LEGO_ABS_ROUGHNESS}
              />
            </mesh>
            {/* Upper/Lower Sleeve */}
            <mesh position={[-0.02, -0.15, 0.02]} rotation={[0.12, 0, 0.08]} castShadow>
              <cylinderGeometry args={[0.062, 0.056, 0.3, 12]} />
              <meshStandardMaterial
                color={profile.legoColors.torso}
                roughness={LEGO_ABS_ROUGHNESS}
              />
            </mesh>
            {/* Wrist pin */}
            <mesh position={[-0.03, -0.31, 0.045]}>
              <cylinderGeometry args={[0.036, 0.036, 0.06, 10]} />
              <meshStandardMaterial
                color={profile.legoColors.head}
                roughness={LEGO_ABS_ROUGHNESS}
              />
            </mesh>
            {/* Iconic C-Shaped LEGO Claw Hand */}
            <mesh
              geometry={clawGeo}
              position={[-0.03, -0.365, 0.06]}
              rotation={[Math.PI / 2, 0, Math.PI * 0.78]}
              castShadow
            >
              <meshStandardMaterial
                color={profile.legoColors.head}
                roughness={LEGO_ABS_ROUGHNESS}
              />
            </mesh>
          </group>

          {/* Right Articulated LEGO Arm + C-Claw Hand */}
          <group ref={rightArmRef} position={[0.275, 0.39, 0]}>
            <mesh castShadow>
              <sphereGeometry args={[0.072, 10, 10]} />
              <meshStandardMaterial
                color={profile.legoColors.torso}
                roughness={LEGO_ABS_ROUGHNESS}
              />
            </mesh>
            <mesh position={[0.02, -0.15, 0.02]} rotation={[0.12, 0, -0.08]} castShadow>
              <cylinderGeometry args={[0.062, 0.056, 0.3, 12]} />
              <meshStandardMaterial
                color={profile.legoColors.torso}
                roughness={LEGO_ABS_ROUGHNESS}
              />
            </mesh>
            <mesh position={[0.03, -0.31, 0.045]}>
              <cylinderGeometry args={[0.036, 0.036, 0.06, 10]} />
              <meshStandardMaterial
                color={profile.legoColors.head}
                roughness={LEGO_ABS_ROUGHNESS}
              />
            </mesh>
            <mesh
              geometry={clawGeo}
              position={[0.03, -0.365, 0.06]}
              rotation={[Math.PI / 2, 0, Math.PI * 0.78]}
              castShadow
            >
              <meshStandardMaterial
                color={profile.legoColors.head}
                roughness={LEGO_ABS_ROUGHNESS}
              />
            </mesh>
          </group>

          {/* Neck Collar */}
          <mesh position={[0, 0.48, 0]}>
            <cylinderGeometry args={[0.095, 0.1, 0.09, 14]} />
            <meshStandardMaterial
              color={profile.legoColors.head}
              roughness={LEGO_ABS_ROUGHNESS}
            />
          </mesh>

          {/* Articulated Sculpted LEGO Head + Expressive Canvas Face + Role Headgear */}
          <group ref={headRef} position={[0, 0.68, 0]}>
            {/* Cylindrical LEGO Head with Face Texture rotated onto +Z front */}
            <mesh rotation={[0, Math.PI, 0]} castShadow>
              <cylinderGeometry args={[0.215, 0.215, 0.34, 22]} />
              <meshStandardMaterial
                color={faceTexture ? '#FFFFFF' : profile.legoColors.head}
                map={faceTexture ?? undefined}
                roughness={LEGO_ABS_ROUGHNESS}
                metalness={LEGO_ABS_METALNESS}
              />
            </mesh>
            {/* Rounded LEGO Head Top & Chin Caps */}
            <mesh position={[0, 0.17, 0]}>
              <cylinderGeometry args={[0.17, 0.215, 0.035, 22]} />
              <meshStandardMaterial
                color={profile.legoColors.head}
                roughness={LEGO_ABS_ROUGHNESS}
              />
            </mesh>
            <mesh position={[0, -0.17, 0]}>
              <cylinderGeometry args={[0.215, 0.17, 0.035, 22]} />
              <meshStandardMaterial
                color={profile.legoColors.head}
                roughness={LEGO_ABS_ROUGHNESS}
              />
            </mesh>
            {/* Top LEGO Stud */}
            <mesh position={[0, 0.215, 0]}>
              <cylinderGeometry args={[0.095, 0.095, 0.07, 14]} />
              <meshStandardMaterial
                color={profile.legoColors.head}
                roughness={LEGO_ABS_ROUGHNESS}
              />
            </mesh>

            <MinifigGlasses
              style={appearance.glasses}
              accentColor={profile.legoColors.accent}
            />
            <MinifigHeadgear
              style={appearance.headgear}
              hairColor={appearance.hairColor}
              accentColor={profile.legoColors.accent}
            />
          </group>
        </group>
      </group>

      {/* Celebratory swirling LEGO studs when task completes */}
      {runtime.animation === 'celebrate' && (
        <group ref={confettiRef} position={[0, 1.92, 0]}>
          {confettiPieces.map((c, idx) => (
            <mesh
              key={idx}
              position={[
                Math.cos(c.angle) * c.radius,
                c.heightOffset,
                Math.sin(c.angle) * c.radius,
              ]}
              rotation={[idx * 0.7, idx * 0.5, 0.4]}
            >
              <cylinderGeometry args={[0.06, 0.06, 0.055, 10]} />
              <meshStandardMaterial
                color={c.color}
                emissive={c.color}
                emissiveIntensity={0.45}
                roughness={0.2}
              />
            </mesh>
          ))}
        </group>
      )}

      {/* Clean Architectural Floating Nameplate (distance-clamped scale) */}
      <Billboard position={[0, hovered || isSelected ? 2.06 : 1.98, 0]} follow>
        <group ref={nameplateRef}>
          <RoundedBox
            args={[nameplateWidth * 0.9, 0.25, 0.03]}
            radius={0.065}
            smoothness={2}
          >
            <meshBasicMaterial
              color={isSelected ? '#0C4A6E' : hovered ? '#1E293B' : '#0B1220'}
              transparent
              opacity={0.9}
            />
          </RoundedBox>
          {/* Role color bar on left edge */}
          <mesh position={[(-nameplateWidth * 0.9) / 2 + 0.07, 0, 0.02]}>
            <planeGeometry args={[0.045, 0.15]} />
            <meshBasicMaterial
              color={
                runtime.animation === 'error'
                  ? '#EF4444'
                  : runtime.activityState === 'idle'
                    ? '#64748B'
                    : '#34D399'
              }
            />
          </mesh>
          <Text
            position={[0.04, 0, 0.022]}
            fontSize={0.11}
            color={isSelected ? '#E0F2FE' : '#F8FAFC'}
            anchorX="center"
            anchorY="middle"
          >
            {profile.displayName}
          </Text>
        </group>
      </Billboard>

      {/* Crisp A2A / Meeting Speech Bubble */}
      {activeSpeech && (
        <A2ADialogueBubble
          text={activeSpeech}
          speakerLabel={
            speechVariant === 'meeting'
              ? `${profile.displayName} · Junta`
              : `${profile.displayName} · A2A`
          }
          variant={speechVariant}
          yOffset={speechYOffset}
        />
      )}
    </group>
  );
}
