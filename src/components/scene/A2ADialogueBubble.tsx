'use client';

import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard, RoundedBox, Text } from '@react-three/drei';
import * as THREE from 'three';
import { dampValue } from '@/lib/animation-math';

const _bubbleWorldPos = new THREE.Vector3();

/**
 * Lightweight, zero-churn 3D Speech Bubble with smooth pop-in scale animation,
 * camera-distance clamping, and vertical tier staggering so nearby bubbles never overlap.
 */
export function A2ADialogueBubble({
  text,
  speakerLabel,
  variant = 'a2a',
  yOffset = 0,
}: {
  text: string;
  speakerLabel: string;
  variant?: 'a2a' | 'meeting';
  yOffset?: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const scaleRef = useRef(0.01);

  useEffect(() => {
    scaleRef.current = 0.01;
  }, [text]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.08);
    scaleRef.current = dampValue(scaleRef.current, 1, 14, dt);
    if (groupRef.current) {
      groupRef.current.getWorldPosition(_bubbleWorldPos);
      const camDist = state.camera.position.distanceTo(_bubbleWorldPos);
      const distScale = THREE.MathUtils.clamp(camDist / 23, 0.56, 1.0);
      const s = scaleRef.current * distScale;
      groupRef.current.scale.set(s, s, s);
      groupRef.current.position.y =
        2.68 + yOffset + Math.sin(state.clock.elapsedTime * 3.0) * 0.03;
    }
  });

  const clipped = text.length > 94 ? `${text.slice(0, 94)}...` : text;
  const bgColor = variant === 'meeting' ? '#064E3B' : '#0B1220';
  const borderColor = variant === 'meeting' ? '#10B981' : '#334155';
  const accentColor = variant === 'meeting' ? '#34D399' : '#F59E0B';

  return (
    <group ref={groupRef} position={[0, 2.68 + yOffset, 0]}>
      <Billboard follow>
        {/* Crisp Border Backplate */}
        <RoundedBox args={[3.42, 1.08, 0.03]} position={[0, 0, -0.02]} radius={0.12} smoothness={3}>
          <meshBasicMaterial color={borderColor} transparent opacity={0.92} />
        </RoundedBox>
        {/* Main Card */}
        <RoundedBox args={[3.32, 1.0, 0.05]} radius={0.1} smoothness={3}>
          <meshBasicMaterial color={bgColor} transparent opacity={0.96} />
        </RoundedBox>
        {/* Top Accent Strip */}
        <mesh position={[0, 0.46, 0.03]}>
          <planeGeometry args={[3.04, 0.045]} />
          <meshBasicMaterial color={accentColor} />
        </mesh>
        {/* Downward Speech Pointer Caret */}
        <mesh position={[0, -0.54, 0.01]} rotation={[0, 0, Math.PI / 4]}>
          <planeGeometry args={[0.18, 0.18]} />
          <meshBasicMaterial color={bgColor} transparent opacity={0.96} />
        </mesh>
        <Text
          position={[0, 0.3, 0.035]}
          fontSize={0.135}
          color={accentColor}
          anchorX="center"
          anchorY="middle"
          maxWidth={3.05}
        >
          {speakerLabel}
        </Text>
        <Text
          position={[0, -0.09, 0.035]}
          fontSize={0.125}
          color="#F8FAFC"
          anchorX="center"
          anchorY="middle"
          maxWidth={3.0}
          lineHeight={1.24}
        >
          {clipped}
        </Text>
      </Billboard>
    </group>
  );
}
