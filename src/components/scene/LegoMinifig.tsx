'use client';

import { useEffect, useMemo, useRef } from 'react';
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
import { A2ADialogueBubble } from './A2ADialogueBubble';

const LEGO_ROUGHNESS = 0.3;

const CONFETTI_COLORS = ['#D01012', '#F2CD37', '#0055BF', '#237841', '#FE8A18'];

export function LegoMinifig({
  agentId,
  profile: profileProp,
  runtime,
  activeSpeech,
  speechVariant,
  isSelected,
  onSelect,
}: {
  agentId: AgentRole;
  profile?: AgentProfile;
  runtime: AgentRuntimeState;
  activeSpeech: string | null;
  speechVariant: 'a2a' | 'meeting';
  isSelected: boolean;
  onSelect: (id: AgentRole) => void;
}) {
  const profile =
    profileProp ??
    AGENT_PROFILES[agentId as keyof typeof AGENT_PROFILES] ??
    AGENT_PROFILES.developer;
  const rootRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const confettiRef = useRef<THREE.Group>(null);

  const currentPosRef = useRef<THREE.Vector3>(
    new THREE.Vector3(runtime.position.x, runtime.position.y, runtime.position.z),
  );
  const pathRef = useRef<Vec3[]>([]);
  const waypointIndexRef = useRef(0);

  // Recompute NavMesh path whenever targetPosition changes
  const targetKey = `${runtime.targetPosition.x.toFixed(2)},${runtime.targetPosition.y.toFixed(2)},${runtime.targetPosition.z.toFixed(2)}`;

  useEffect(() => {
    const start: Vec3 = {
      x: currentPosRef.current.x,
      y: currentPosRef.current.y,
      z: currentPosRef.current.z,
    };
    const nextPath = computeOfficePath(agentId, start, runtime.targetPosition);
    pathRef.current = nextPath;
    waypointIndexRef.current = 0;
  }, [agentId, targetKey, runtime.targetPosition]);

  const confettiOffsets = useMemo(
    () =>
      CONFETTI_COLORS.map((color, i) => ({
        color,
        x: Math.cos((i / CONFETTI_COLORS.length) * Math.PI * 2) * 0.55,
        z: Math.sin((i / CONFETTI_COLORS.length) * Math.PI * 2) * 0.55,
        phase: i * 1.1,
      })),
    [],
  );

  useFrame((state, delta) => {
    const root = rootRef.current;
    if (!root) return;

    const dt = Math.min(delta, 0.1);
    const t = state.clock.elapsedTime;
    let movingAlongNavMesh = false;

    // 1. Move smoothly along NavMesh waypoints
    const waypoints = pathRef.current;
    if (waypoints.length > 0 && waypointIndexRef.current < waypoints.length) {
      const wp = waypoints[waypointIndexRef.current]!;
      const targetVec = new THREE.Vector3(wp.x, wp.y, wp.z);
      const diff = targetVec.clone().sub(currentPosRef.current);
      const dist = diff.length();
      const speed = 3.6;

      if (dist > 0.08) {
        movingAlongNavMesh = true;
        const step = Math.min(dist, speed * dt);
        diff.normalize().multiplyScalar(step);
        currentPosRef.current.add(diff);

        // Smoothly rotate minifigure toward walking direction
        const desiredYaw = Math.atan2(diff.x, diff.z);
        root.rotation.y = THREE.MathUtils.lerp(root.rotation.y, desiredYaw, 0.18);
      } else {
        currentPosRef.current.copy(targetVec);
        waypointIndexRef.current += 1;
      }
    }

    root.position.copy(currentPosRef.current);

    // 2. Drive articulated animations + proper chair seating & facing rotation
    const isSeatedNow = !movingAlongNavMesh && runtime.isSeated;
    const anim = movingAlongNavMesh ? 'walk' : runtime.animation;
    const lArm = leftArmRef.current;
    const rArm = rightArmRef.current;
    const lLeg = leftLegRef.current;
    const rLeg = rightLegRef.current;
    const head = headRef.current;

    if (!lArm || !rArm || !lLeg || !rLeg || !head) return;

    // Smoothly turn toward target facing direction (monitor, meeting table center, or colleague)
    if (!movingAlongNavMesh) {
      let deltaAngle = runtime.facingYaw - root.rotation.y;
      while (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
      while (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
      root.rotation.y += deltaAngle * 0.16;
    }

    // Seat body cleanly onto chair cushion when seated
    if (isSeatedNow) {
      root.position.y -= 0.12;
      lLeg.position.z = 0.08;
      rLeg.position.z = 0.08;
    } else {
      lLeg.position.z = 0;
      rLeg.position.z = 0;
    }

    if (anim === 'walk') {
      const swing = Math.sin(t * 9) * 0.65;
      lArm.rotation.x = swing;
      rArm.rotation.x = -swing;
      lLeg.rotation.x = -swing * 0.75;
      rLeg.rotation.x = swing * 0.75;
      head.rotation.y = Math.sin(t * 4.5) * 0.08;
      root.position.y += Math.abs(Math.sin(t * 9)) * 0.05;
    } else if (anim === 'sit_type') {
      lArm.rotation.x = -1.15 + Math.sin(t * 16) * 0.15;
      rArm.rotation.x = -1.15 + Math.cos(t * 16) * 0.15;
      lLeg.rotation.x = -Math.PI / 2;
      rLeg.rotation.x = -Math.PI / 2;
      head.rotation.y = Math.sin(t * 2) * 0.06;
    } else if (anim === 'talk') {
      lArm.rotation.x = -0.75 + Math.sin(t * 7) * 0.32;
      rArm.rotation.x = -0.75 + Math.cos(t * 7.5) * 0.32;
      lLeg.rotation.x = isSeatedNow ? -Math.PI / 2 : 0;
      rLeg.rotation.x = isSeatedNow ? -Math.PI / 2 : 0;
      head.rotation.y = Math.sin(t * 5) * 0.18;
    } else if (anim === 'celebrate') {
      lArm.rotation.x = -2.85 + Math.sin(t * 12) * 0.15;
      rArm.rotation.x = -2.85 - Math.sin(t * 12) * 0.15;
      lLeg.rotation.x = isSeatedNow ? -Math.PI / 2 : 0;
      rLeg.rotation.x = isSeatedNow ? -Math.PI / 2 : 0;
      if (!isSeatedNow) {
        root.position.y += Math.abs(Math.sin(t * 8)) * 0.25;
      }
    } else if (anim === 'error') {
      lArm.rotation.x = -0.5;
      rArm.rotation.x = -0.5;
      lLeg.rotation.x = isSeatedNow ? -Math.PI / 2 : 0;
      rLeg.rotation.x = isSeatedNow ? -Math.PI / 2 : 0;
      head.rotation.y = Math.sin(t * 22) * 0.3;
    } else {
      // idle (seated calmly in own chair or standing)
      lArm.rotation.x = THREE.MathUtils.lerp(
        lArm.rotation.x,
        isSeatedNow ? -0.45 + 0.04 * Math.sin(t * 2) : 0.05 * Math.sin(t * 2),
        0.14,
      );
      rArm.rotation.x = THREE.MathUtils.lerp(
        rArm.rotation.x,
        isSeatedNow ? -0.45 - 0.04 * Math.sin(t * 2) : -0.05 * Math.sin(t * 2),
        0.14,
      );
      lLeg.rotation.x = THREE.MathUtils.lerp(
        lLeg.rotation.x,
        isSeatedNow ? -Math.PI / 2 : 0,
        0.18,
      );
      rLeg.rotation.x = THREE.MathUtils.lerp(
        rLeg.rotation.x,
        isSeatedNow ? -Math.PI / 2 : 0,
        0.18,
      );
      head.rotation.y = Math.sin(t * 1.4) * 0.1;
    }

    if (confettiRef.current) {
      confettiRef.current.rotation.y = t * 2.2;
      confettiRef.current.position.y = 1.85 + Math.sin(t * 5) * 0.15;
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onSelect(agentId);
  };

  return (
    <group ref={rootRef} onClick={handleClick}>
      {/* Selection / Error Ring */}
      {(isSelected || runtime.animation === 'error') && (
        <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.42, 0.56, 24]} />
          <meshStandardMaterial
            color={runtime.animation === 'error' ? '#EF4444' : '#38BDF8'}
            emissive={runtime.animation === 'error' ? '#EF4444' : '#38BDF8'}
            emissiveIntensity={1.6}
          />
        </mesh>
      )}

      {/* Left & Right Articulated Legs */}
      <group ref={leftLegRef} position={[-0.14, 0.54, 0]}>
        <mesh position={[0, -0.24, 0]} castShadow>
          <boxGeometry args={[0.2, 0.48, 0.24]} />
          <meshStandardMaterial
            color={profile.legoColors.legs}
            roughness={LEGO_ROUGHNESS}
          />
        </mesh>
      </group>
      <group ref={rightLegRef} position={[0.14, 0.54, 0]}>
        <mesh position={[0, -0.24, 0]} castShadow>
          <boxGeometry args={[0.2, 0.48, 0.24]} />
          <meshStandardMaterial
            color={profile.legoColors.legs}
            roughness={LEGO_ROUGHNESS}
          />
        </mesh>
      </group>

      {/* Torso (Department LEGO Color) */}
      <mesh position={[0, 0.88, 0]} castShadow>
        <boxGeometry args={[0.52, 0.56, 0.28]} />
        <meshStandardMaterial
          color={profile.legoColors.torso}
          roughness={LEGO_ROUGHNESS}
        />
      </mesh>
      {/* Department Badge Accent on Chest */}
      <mesh position={[0, 0.94, 0.15]}>
        <boxGeometry args={[0.22, 0.12, 0.02]} />
        <meshStandardMaterial
          color={profile.legoColors.accent}
          roughness={LEGO_ROUGHNESS}
        />
      </mesh>

      {/* Left & Right Articulated Arms */}
      <group ref={leftArmRef} position={[-0.34, 1.08, 0]}>
        <mesh position={[0, -0.18, 0]} castShadow>
          <boxGeometry args={[0.14, 0.42, 0.16]} />
          <meshStandardMaterial
            color={profile.legoColors.torso}
            roughness={LEGO_ROUGHNESS}
          />
        </mesh>
        <mesh position={[0, -0.4, 0]}>
          <cylinderGeometry args={[0.07, 0.07, 0.1, 10]} />
          <meshStandardMaterial
            color={profile.legoColors.head}
            roughness={LEGO_ROUGHNESS}
          />
        </mesh>
      </group>
      <group ref={rightArmRef} position={[0.34, 1.08, 0]}>
        <mesh position={[0, -0.18, 0]} castShadow>
          <boxGeometry args={[0.14, 0.42, 0.16]} />
          <meshStandardMaterial
            color={profile.legoColors.torso}
            roughness={LEGO_ROUGHNESS}
          />
        </mesh>
        <mesh position={[0, -0.4, 0]}>
          <cylinderGeometry args={[0.07, 0.07, 0.1, 10]} />
          <meshStandardMaterial
            color={profile.legoColors.head}
            roughness={LEGO_ROUGHNESS}
          />
        </mesh>
      </group>

      {/* Cylindrical LEGO Head + Top Stud */}
      <group ref={headRef} position={[0, 1.38, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.22, 0.22, 0.36, 18]} />
          <meshStandardMaterial
            color={profile.legoColors.head}
            roughness={LEGO_ROUGHNESS}
          />
        </mesh>
        {/* Top LEGO Head Stud */}
        <mesh position={[0, 0.22, 0]} castShadow>
          <cylinderGeometry args={[0.1, 0.1, 0.08, 12]} />
          <meshStandardMaterial
            color={profile.legoColors.head}
            roughness={LEGO_ROUGHNESS}
          />
        </mesh>
        {/* Eyes */}
        <mesh position={[-0.08, 0.04, 0.21]}>
          <sphereGeometry args={[0.028, 8, 8]} />
          <meshStandardMaterial color="#0F172A" />
        </mesh>
        <mesh position={[0.08, 0.04, 0.21]}>
          <sphereGeometry args={[0.028, 8, 8]} />
          <meshStandardMaterial color="#0F172A" />
        </mesh>
      </group>

      {/* Confetti particles when celebrating */}
      {runtime.animation === 'celebrate' && (
        <group ref={confettiRef} position={[0, 1.85, 0]}>
          {confettiOffsets.map((c, idx) => (
            <mesh key={idx} position={[c.x, (idx % 2) * 0.25, c.z]}>
              <boxGeometry args={[0.11, 0.11, 0.11]} />
              <meshStandardMaterial
                color={c.color}
                emissive={c.color}
                emissiveIntensity={0.6}
                roughness={0.25}
              />
            </mesh>
          ))}
        </group>
      )}

      {/* Compact, Pure-WebGL Floating Nameplate (zero React portal unmount errors) */}
      <Billboard position={[0, 2.0, 0]} follow>
        <RoundedBox
          args={[Math.max(1.5, profile.displayName.length * 0.11 + 0.5), 0.34, 0.04]}
          radius={0.1}
          smoothness={2}
        >
          <meshBasicMaterial
            color={isSelected ? '#0C4A6E' : '#0F172A'}
            transparent
            opacity={0.88}
          />
        </RoundedBox>
        <mesh
          position={[
            -(Math.max(1.5, profile.displayName.length * 0.11 + 0.5) / 2) + 0.18,
            0,
            0.03,
          ]}
        >
          <circleGeometry args={[0.055, 12]} />
          <meshBasicMaterial
            color={
              runtime.animation === 'error'
                ? '#EF4444'
                : runtime.activityState === 'idle'
                  ? '#94A3B8'
                  : '#34D399'
            }
          />
        </mesh>
        <Text
          position={[0.08, 0, 0.03]}
          fontSize={0.145}
          color={isSelected ? '#E0F2FE' : '#F8FAFC'}
          anchorX="center"
          anchorY="middle"
        >
          {profile.displayName}
        </Text>
      </Billboard>

      {/* Active A2A / Meeting Typewriter Speech Bubble */}
      {activeSpeech && (
        <A2ADialogueBubble
          text={activeSpeech}
          speakerLabel={
            speechVariant === 'meeting'
              ? `${profile.displayName} · Sala de Juntas`
              : `${profile.displayName} · A2A`
          }
          variant={speechVariant}
        />
      )}
    </group>
  );
}
