'use client';

import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Billboard, RoundedBox, Text } from '@react-three/drei';
import * as THREE from 'three';
import { type AgentRole } from '@shared/index';
import { useOfficeStore } from '@/store/office-store';
import { isPointBlocked } from '@/lib/navmesh';

const LEGO_ROUGHNESS = 0.3;

function isTypingInFormField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select';
}

export function FounderController() {
  const { camera, gl } = useThree();
  const cameraMode = useOfficeStore((s) => s.cameraMode);
  const agents = useOfficeStore((s) => s.agents);
  const nearbyAgentId = useOfficeStore((s) => s.nearbyAgentId);
  const setNearbyAgentId = useOfficeStore((s) => s.setNearbyAgentId);
  const selectAgent = useOfficeStore((s) => s.selectAgent);

  // Founder starts in the central lobby facing into the office (-Z)
  const posRef = useRef(new THREE.Vector3(0, 0, 7.2));
  const velRef = useRef(new THREE.Vector3(0, 0, 0));
  const targetYawRef = useRef(Math.PI);
  const currentYawRef = useRef(Math.PI);
  const targetPitchRef = useRef(0.12);
  const currentPitchRef = useRef(0.12);
  const bodyYawRef = useRef(Math.PI);
  const walkCycleRef = useRef(0);

  const keysRef = useRef<Set<string>>(new Set());
  const isDraggingRef = useRef(false);
  const lastMouseRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const prevModeRef = useRef(cameraMode);

  const rootRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);

  // Reset isometric camera & release pointer lock when returning to 'orbit' mode
  useEffect(() => {
    if (prevModeRef.current !== 'orbit' && cameraMode === 'orbit') {
      if (document.pointerLockElement) {
        document.exitPointerLock();
      }
      camera.position.set(22, 20, 22);
      camera.lookAt(0, 0.6, 0);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = 36;
        camera.updateProjectionMatrix();
      }
      setNearbyAgentId(null);
    } else if (prevModeRef.current === 'orbit' && cameraMode !== 'orbit') {
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = 58;
        camera.updateProjectionMatrix();
      }
    }
    prevModeRef.current = cameraMode;
  }, [camera, cameraMode, setNearbyAgentId]);

  // Keyboard + Mouse Look (drag OR double-click Pointer Lock)
  useEffect(() => {
    const dom = gl.domElement;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingInFormField(e.target)) return;
      const key = e.key.toLowerCase();
      keysRef.current.add(key);

      if (key === 'e' && useOfficeStore.getState().cameraMode !== 'orbit') {
        const nearest = useOfficeStore.getState().nearbyAgentId;
        if (nearest) {
          if (document.pointerLockElement) {
            document.exitPointerLock();
          }
          selectAgent(nearest);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };

    const onMouseDown = (e: MouseEvent) => {
      if (useOfficeStore.getState().cameraMode === 'orbit') return;
      if (e.button === 0 || e.button === 2) {
        isDraggingRef.current = true;
        lastMouseRef.current = { x: e.clientX, y: e.clientY };
      }
    };

    const onMouseUp = () => {
      isDraggingRef.current = false;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (useOfficeStore.getState().cameraMode === 'orbit') return;

      const isLocked = document.pointerLockElement === dom;
      if (!isLocked && !isDraggingRef.current) return;

      const dx = isLocked ? e.movementX : e.clientX - lastMouseRef.current.x;
      const dy = isLocked ? e.movementY : e.clientY - lastMouseRef.current.y;
      lastMouseRef.current = { x: e.clientX, y: e.clientY };

      const sensitivity = isLocked ? 0.0026 : 0.0052;
      targetYawRef.current -= dx * sensitivity;
      targetPitchRef.current = THREE.MathUtils.clamp(
        targetPitchRef.current + dy * sensitivity,
        -0.42,
        0.58,
      );
    };

    const onDoubleClick = () => {
      if (useOfficeStore.getState().cameraMode === 'orbit') return;
      if (document.pointerLockElement !== dom) {
        dom.requestPointerLock?.();
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (useOfficeStore.getState().cameraMode !== 'orbit') {
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    dom.addEventListener('mousedown', onMouseDown);
    dom.addEventListener('dblclick', onDoubleClick);
    dom.addEventListener('contextmenu', onContextMenu);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      dom.removeEventListener('mousedown', onMouseDown);
      dom.removeEventListener('dblclick', onDoubleClick);
      dom.removeEventListener('contextmenu', onContextMenu);
    };
  }, [gl, selectAgent]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.06);
    const keys = keysRef.current;

    // Frame-rate independent smooth damping for mouse look
    const lookSmooth = 1 - Math.exp(-18 * dt);
    currentYawRef.current +=
      (targetYawRef.current - currentYawRef.current) * lookSmooth;
    currentPitchRef.current +=
      (targetPitchRef.current - currentPitchRef.current) * lookSmooth;

    let speedRatio = 0;

    if (cameraMode !== 'orbit') {
      const isSprinting = keys.has('shift');
      const maxSpeed = isSprinting ? 7.8 : 4.8;

      let forwardInput = 0;
      let strafeInput = 0;
      if (keys.has('w') || keys.has('arrowup')) forwardInput += 1;
      if (keys.has('s') || keys.has('arrowdown')) forwardInput -= 1;
      if (keys.has('d') || keys.has('arrowright')) strafeInput += 1;
      if (keys.has('a') || keys.has('arrowleft')) strafeInput -= 1;

      // Compute camera-relative movement vector
      const sinY = Math.sin(currentYawRef.current);
      const cosY = Math.cos(currentYawRef.current);
      // Forward = (sinY, cosY), Right = (-cosY, sinY)
      let wishX = sinY * forwardInput - cosY * strafeInput;
      let wishZ = cosY * forwardInput + sinY * strafeInput;
      const wishLen = Math.hypot(wishX, wishZ);
      if (wishLen > 0.001) {
        wishX /= wishLen;
        wishZ /= wishLen;
      }

      // Smooth acceleration & friction
      const accel = wishLen > 0 ? 14 : 11;
      const velBlend = 1 - Math.exp(-accel * dt);
      velRef.current.x += (wishX * maxSpeed - velRef.current.x) * velBlend;
      velRef.current.z += (wishZ * maxSpeed - velRef.current.z) * velBlend;

      const stepX = velRef.current.x * dt;
      const stepZ = velRef.current.z * dt;
      const currentSpeed = Math.hypot(velRef.current.x, velRef.current.z);
      speedRatio = THREE.MathUtils.clamp(currentSpeed / 4.8, 0, 1.6);

      if (currentSpeed > 0.03) {
        const tryMove = (nx: number, nz: number): boolean => {
          if (!isPointBlocked(nx, nz, 0, true, 0.24)) {
            posRef.current.x = nx;
            posRef.current.z = nz;
            posRef.current.y = 0;
            return true;
          }
          return false;
        };

        // Try combined move first; if blocked, slide cleanly along X or Z independently
        if (!tryMove(posRef.current.x + stepX, posRef.current.z + stepZ)) {
          if (!tryMove(posRef.current.x + stepX, posRef.current.z)) {
            velRef.current.x *= 0.2;
          }
          if (!tryMove(posRef.current.x, posRef.current.z + stepZ)) {
            velRef.current.z *= 0.2;
          }
        }

        // Smoothly orient avatar body toward movement direction in 3rd/2nd person
        const desiredBodyYaw = Math.atan2(velRef.current.x, velRef.current.z);
        let diff = desiredBodyYaw - bodyYawRef.current;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        bodyYawRef.current += diff * (1 - Math.exp(-12 * dt));
      } else {
        // When idle, align body gently with look direction
        let diff = currentYawRef.current - bodyYawRef.current;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        bodyYawRef.current += diff * (1 - Math.exp(-6 * dt));
      }

      // Advance walk cycle for smooth head-bob & limbs
      if (speedRatio > 0.08) {
        walkCycleRef.current += dt * (8.5 + speedRatio * 3.5);
      }

      // Dynamic sprint FOV feel
      if (camera instanceof THREE.PerspectiveCamera) {
        const desiredFov = isSprinting && speedRatio > 0.5 ? 64 : 58;
        if (Math.abs(camera.fov - desiredFov) > 0.05) {
          camera.fov += (desiredFov - camera.fov) * (1 - Math.exp(-8 * dt));
          camera.updateProjectionMatrix();
        }
      }

      // Position camera smoothly with yaw + pitch
      const px = posRef.current.x;
      const py = posRef.current.y;
      const pz = posRef.current.z;
      const cosP = Math.cos(currentPitchRef.current);
      const sinP = Math.sin(currentPitchRef.current);
      const lookDirX = sinY * cosP;
      const lookDirY = -sinP;
      const lookDirZ = cosY * cosP;

      const bobY =
        speedRatio > 0.1
          ? Math.sin(walkCycleRef.current * 2) * 0.045 * Math.min(speedRatio, 1.2)
          : 0;

      const desiredCam = new THREE.Vector3();
      const lookTarget = new THREE.Vector3();

      if (cameraMode === 'first_person') {
        desiredCam.set(px, py + 1.48 + bobY, pz);
        lookTarget.set(
          px + lookDirX * 6,
          py + 1.48 + bobY + lookDirY * 6,
          pz + lookDirZ * 6,
        );
      } else if (cameraMode === 'second_person') {
        const dist = 3.5;
        desiredCam.set(
          px + sinY * dist * cosP,
          py + 1.45 + Math.max(0.2, sinP * 2.2),
          pz + cosY * dist * cosP,
        );
        lookTarget.set(px, py + 1.15, pz);
      } else {
        // third_person over-the-shoulder follow camera
        const dist = 4.3;
        desiredCam.set(
          px - sinY * dist * cosP,
          py + 1.9 + Math.max(0.25, sinP * 2.6),
          pz - cosY * dist * cosP,
        );
        lookTarget.set(
          px + sinY * 2.4,
          py + 1.25 - sinP * 1.1,
          pz + cosY * 2.4,
        );
      }

      const camSmooth = 1 - Math.exp(-14 * dt);
      camera.position.lerp(desiredCam, camSmooth);
      camera.lookAt(lookTarget);

      // Proximity detection to talk to nearest LEGO agent
      let closestId: AgentRole | null = null;
      let closestDist = 2.8;
      for (const agent of Object.values(agents)) {
        const dist = Math.hypot(
          agent.position.x - px,
          agent.position.y - py,
          agent.position.z - pz,
        );
        if (dist < closestDist) {
          closestDist = dist;
          closestId = agent.agentId;
        }
      }
      if (closestId !== nearbyAgentId) {
        setNearbyAgentId(closestId);
      }
    }

    // Update Founder LEGO avatar transform & stride animation
    const root = rootRef.current;
    if (root) {
      const hop =
        speedRatio > 0.1
          ? Math.abs(Math.sin(walkCycleRef.current)) * 0.06 * Math.min(speedRatio, 1.3)
          : 0;
      root.position.set(posRef.current.x, posRef.current.y + hop, posRef.current.z);
      root.rotation.y = bodyYawRef.current;
    }

    if (
      leftArmRef.current &&
      rightArmRef.current &&
      leftLegRef.current &&
      rightLegRef.current
    ) {
      if (speedRatio > 0.1) {
        const amp = Math.min(0.85, 0.55 * speedRatio);
        const swing = Math.sin(walkCycleRef.current) * amp;
        leftArmRef.current.rotation.x = swing;
        rightArmRef.current.rotation.x = -swing;
        leftLegRef.current.rotation.x = -swing * 0.85;
        rightLegRef.current.rotation.x = swing * 0.85;
      } else {
        const settle = 1 - Math.exp(-12 * dt);
        leftArmRef.current.rotation.x *= 1 - settle;
        rightArmRef.current.rotation.x *= 1 - settle;
        leftLegRef.current.rotation.x *= 1 - settle;
        rightLegRef.current.rotation.x *= 1 - settle;
      }
    }
  });

  const showAvatar =
    cameraMode === 'second_person' || cameraMode === 'third_person';

  return (
    <group ref={rootRef} visible={showAvatar}>
      {/* Gold Founder Ring */}
      <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.42, 0.56, 24]} />
        <meshStandardMaterial
          color="#F2CD37"
          emissive="#F59E0B"
          emissiveIntensity={1.2}
        />
      </mesh>

      {/* Legs */}
      <group ref={leftLegRef} position={[-0.14, 0.54, 0]}>
        <mesh position={[0, -0.24, 0]} castShadow>
          <boxGeometry args={[0.2, 0.48, 0.24]} />
          <meshStandardMaterial color="#0F172A" roughness={LEGO_ROUGHNESS} />
        </mesh>
      </group>
      <group ref={rightLegRef} position={[0.14, 0.54, 0]}>
        <mesh position={[0, -0.24, 0]} castShadow>
          <boxGeometry args={[0.2, 0.48, 0.24]} />
          <meshStandardMaterial color="#0F172A" roughness={LEGO_ROUGHNESS} />
        </mesh>
      </group>

      {/* Executive Black Torso + Gold Tie */}
      <mesh position={[0, 0.88, 0]} castShadow>
        <boxGeometry args={[0.52, 0.56, 0.28]} />
        <meshStandardMaterial color="#111827" roughness={LEGO_ROUGHNESS} />
      </mesh>
      <mesh position={[0, 0.88, 0.15]}>
        <boxGeometry args={[0.1, 0.34, 0.02]} />
        <meshStandardMaterial color="#F2CD37" roughness={LEGO_ROUGHNESS} />
      </mesh>

      {/* Arms */}
      <group ref={leftArmRef} position={[-0.34, 1.08, 0]}>
        <mesh position={[0, -0.18, 0]} castShadow>
          <boxGeometry args={[0.14, 0.42, 0.16]} />
          <meshStandardMaterial color="#111827" roughness={LEGO_ROUGHNESS} />
        </mesh>
        <mesh position={[0, -0.4, 0]}>
          <cylinderGeometry args={[0.07, 0.07, 0.1, 10]} />
          <meshStandardMaterial color="#F2CD37" roughness={LEGO_ROUGHNESS} />
        </mesh>
      </group>
      <group ref={rightArmRef} position={[0.34, 1.08, 0]}>
        <mesh position={[0, -0.18, 0]} castShadow>
          <boxGeometry args={[0.14, 0.42, 0.16]} />
          <meshStandardMaterial color="#111827" roughness={LEGO_ROUGHNESS} />
        </mesh>
        <mesh position={[0, -0.4, 0]}>
          <cylinderGeometry args={[0.07, 0.07, 0.1, 10]} />
          <meshStandardMaterial color="#F2CD37" roughness={LEGO_ROUGHNESS} />
        </mesh>
      </group>

      {/* LEGO Head + Gold Crown Stud */}
      <group position={[0, 1.38, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.22, 0.22, 0.36, 18]} />
          <meshStandardMaterial color="#F2CD37" roughness={LEGO_ROUGHNESS} />
        </mesh>
        <mesh position={[0, 0.22, 0]} castShadow>
          <cylinderGeometry args={[0.12, 0.12, 0.1, 12]} />
          <meshStandardMaterial color="#F59E0B" roughness={0.2} metalness={0.4} />
        </mesh>
        <mesh position={[-0.08, 0.04, 0.21]}>
          <sphereGeometry args={[0.028, 8, 8]} />
          <meshStandardMaterial color="#0F172A" />
        </mesh>
        <mesh position={[0.08, 0.04, 0.21]}>
          <sphereGeometry args={[0.028, 8, 8]} />
          <meshStandardMaterial color="#0F172A" />
        </mesh>
      </group>

      {showAvatar && (
        <Billboard position={[0, 2.02, 0]} follow>
          <RoundedBox args={[1.9, 0.34, 0.04]} radius={0.1} smoothness={2}>
            <meshBasicMaterial color="#0F172A" transparent opacity={0.9} />
          </RoundedBox>
          <Text
            position={[0, 0, 0.03]}
            fontSize={0.15}
            color="#FCD34D"
            anchorX="center"
            anchorY="middle"
          >
            TÚ (Fundador)
          </Text>
        </Billboard>
      )}
    </group>
  );
}
