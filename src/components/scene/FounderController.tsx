'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Billboard, RoundedBox, Text } from '@react-three/drei';
import * as THREE from 'three';
import { type AgentRole } from '@shared/index';
import { useOfficeStore } from '@/store/office-store';
import { isPointBlocked } from '@/lib/navmesh';
import { dampAngle, dampValue } from '@/lib/animation-math';
import {
  getContactShadowTexture,
  getMinifigFaceTexture,
  getSharedClawGeometry,
  getSharedTorsoGeometry,
} from './lego-textures';
import { MinifigHeadgear } from './LegoMinifig';

const LEGO_ABS_ROUGHNESS = 0.22;

// Module-scope scratch vectors (zero GC allocations per frame)
const _desiredCam = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();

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

  const posRef = useRef(new THREE.Vector3(0, 0, 1.6));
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
  const bodyRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);

  const torsoGeo = useMemo(() => getSharedTorsoGeometry(), []);
  const clawGeo = useMemo(() => getSharedClawGeometry(), []);
  const shadowTex = useMemo(() => getContactShadowTexture(), []);
  const faceTex = useMemo(() => getMinifigFaceTexture('#F2CD37', 'neutral'), []);

  // Reset isometric camera & release pointer lock when returning to 'orbit' mode
  useEffect(() => {
    if (prevModeRef.current !== 'orbit' && cameraMode === 'orbit') {
      if (document.pointerLockElement) {
        document.exitPointerLock();
      }
      camera.position.set(22, 19.5, 22);
      camera.lookAt(0, 0.4, 0);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = 35;
        camera.updateProjectionMatrix();
      }
      setNearbyAgentId(null);
    } else if (prevModeRef.current === 'orbit' && cameraMode !== 'orbit') {
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = 56;
        camera.updateProjectionMatrix();
      }
    }
    prevModeRef.current = cameraMode;
  }, [camera, cameraMode, setNearbyAgentId]);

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

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.06);
    const t = state.clock.elapsedTime;
    const keys = keysRef.current;

    currentYawRef.current = dampValue(
      currentYawRef.current,
      targetYawRef.current,
      18,
      dt,
    );
    currentPitchRef.current = dampValue(
      currentPitchRef.current,
      targetPitchRef.current,
      18,
      dt,
    );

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

      const sinY = Math.sin(currentYawRef.current);
      const cosY = Math.cos(currentYawRef.current);
      let wishX = sinY * forwardInput - cosY * strafeInput;
      let wishZ = cosY * forwardInput + sinY * strafeInput;
      const wishLen = Math.hypot(wishX, wishZ);
      if (wishLen > 0.001) {
        wishX /= wishLen;
        wishZ /= wishLen;
      }

      const accel = wishLen > 0 ? 14 : 11;
      velRef.current.x = dampValue(velRef.current.x, wishX * maxSpeed, accel, dt);
      velRef.current.z = dampValue(velRef.current.z, wishZ * maxSpeed, accel, dt);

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

        if (!tryMove(posRef.current.x + stepX, posRef.current.z + stepZ)) {
          if (!tryMove(posRef.current.x + stepX, posRef.current.z)) {
            velRef.current.x *= 0.2;
          }
          if (!tryMove(posRef.current.x, posRef.current.z + stepZ)) {
            velRef.current.z *= 0.2;
          }
        }

        const desiredBodyYaw = Math.atan2(velRef.current.x, velRef.current.z);
        bodyYawRef.current = dampAngle(bodyYawRef.current, desiredBodyYaw, 12, dt);
      } else {
        bodyYawRef.current = dampAngle(
          bodyYawRef.current,
          currentYawRef.current,
          6,
          dt,
        );
      }

      if (speedRatio > 0.08) {
        walkCycleRef.current += dt * (8.5 + speedRatio * 3.5);
      }

      if (camera instanceof THREE.PerspectiveCamera) {
        const desiredFov = isSprinting && speedRatio > 0.5 ? 62 : 56;
        if (Math.abs(camera.fov - desiredFov) > 0.05) {
          camera.fov = dampValue(camera.fov, desiredFov, 8, dt);
          camera.updateProjectionMatrix();
        }
      }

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
          ? Math.sin(walkCycleRef.current * 2) * 0.04 * Math.min(speedRatio, 1.2)
          : 0;

      if (cameraMode === 'first_person') {
        _desiredCam.set(px, py + 1.44 + bobY, pz);
        _lookTarget.set(
          px + lookDirX * 6,
          py + 1.44 + bobY + lookDirY * 6,
          pz + lookDirZ * 6,
        );
      } else if (cameraMode === 'second_person') {
        const dist = 3.4;
        _desiredCam.set(
          px + sinY * dist * cosP,
          py + 1.48 + Math.max(0.2, sinP * 2.2),
          pz + cosY * dist * cosP,
        );
        _lookTarget.set(px, py + 1.12, pz);
      } else {
        const dist = 4.2;
        _desiredCam.set(
          px - sinY * dist * cosP,
          py + 1.92 + Math.max(0.25, sinP * 2.5),
          pz - cosY * dist * cosP,
        );
        _lookTarget.set(
          px + sinY * 2.4,
          py + 1.2 - sinP * 1.1,
          pz + cosY * 2.4,
        );
      }

      const camSmooth = 1 - Math.exp(-14 * dt);
      camera.position.lerp(_desiredCam, camSmooth);
      camera.lookAt(_lookTarget);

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

    const root = rootRef.current;
    const body = bodyRef.current;
    if (root && body) {
      const hop =
        speedRatio > 0.1
          ? Math.abs(Math.sin(walkCycleRef.current)) * 0.055 * Math.min(speedRatio, 1.3)
          : Math.max(0, Math.sin(t * 2.1)) * 0.008;
      root.position.set(posRef.current.x, posRef.current.y, posRef.current.z);
      body.position.y = hop;
      body.rotation.y = bodyYawRef.current;
    }

    if (
      leftArmRef.current &&
      rightArmRef.current &&
      leftLegRef.current &&
      rightLegRef.current
    ) {
      if (speedRatio > 0.1) {
        const amp = Math.min(0.82, 0.54 * speedRatio);
        const swing = Math.sin(walkCycleRef.current) * amp;
        leftArmRef.current.rotation.x = dampValue(leftArmRef.current.rotation.x, swing, 16, dt);
        rightArmRef.current.rotation.x = dampValue(rightArmRef.current.rotation.x, -swing, 16, dt);
        leftLegRef.current.rotation.x = dampValue(leftLegRef.current.rotation.x, -swing * 0.85, 16, dt);
        rightLegRef.current.rotation.x = dampValue(rightLegRef.current.rotation.x, swing * 0.85, 16, dt);
      } else {
        leftArmRef.current.rotation.x = dampValue(leftArmRef.current.rotation.x, Math.sin(t * 2.1) * 0.04, 10, dt);
        rightArmRef.current.rotation.x = dampValue(rightArmRef.current.rotation.x, -Math.sin(t * 2.1) * 0.04, 10, dt);
        leftLegRef.current.rotation.x = dampValue(leftLegRef.current.rotation.x, 0, 12, dt);
        rightLegRef.current.rotation.x = dampValue(rightLegRef.current.rotation.x, 0, 12, dt);
      }
    }
  });

  const showAvatar =
    cameraMode === 'second_person' || cameraMode === 'third_person';

  return (
    <group ref={rootRef} visible={showAvatar}>
      {/* Contact Shadow */}
      <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
        <circleGeometry args={[0.48, 20]} />
        <meshBasicMaterial
          map={shadowTex ?? undefined}
          color="#080D1A"
          transparent
          opacity={shadowTex ? 0.65 : 0.25}
          depthWrite={false}
        />
      </mesh>

      {/* Gold Founder Floor Ring */}
      <mesh position={[0, 0.018, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
        <ringGeometry args={[0.42, 0.54, 28]} />
        <meshStandardMaterial
          color="#F2CD37"
          emissive="#F59E0B"
          emissiveIntensity={1.2}
          transparent
          opacity={0.9}
          depthWrite={false}
        />
      </mesh>

      <group ref={bodyRef}>
        {/* Pelvis Brick */}
        <mesh position={[0, 0.51, 0]} castShadow>
          <boxGeometry args={[0.44, 0.11, 0.23]} />
          <meshStandardMaterial color="#0F172A" roughness={LEGO_ABS_ROUGHNESS} />
        </mesh>

        {/* Sculpted Legs */}
        <group ref={leftLegRef} position={[-0.125, 0.5, 0]}>
          <mesh position={[0, -0.22, 0]} castShadow>
            <boxGeometry args={[0.195, 0.44, 0.2]} />
            <meshStandardMaterial color="#0F172A" roughness={LEGO_ABS_ROUGHNESS} />
          </mesh>
          <mesh position={[0, -0.455, 0.03]} castShadow>
            <boxGeometry args={[0.195, 0.09, 0.26]} />
            <meshStandardMaterial color="#0F172A" roughness={LEGO_ABS_ROUGHNESS} />
          </mesh>
        </group>
        <group ref={rightLegRef} position={[0.125, 0.5, 0]}>
          <mesh position={[0, -0.22, 0]} castShadow>
            <boxGeometry args={[0.195, 0.44, 0.2]} />
            <meshStandardMaterial color="#0F172A" roughness={LEGO_ABS_ROUGHNESS} />
          </mesh>
          <mesh position={[0, -0.455, 0.03]} castShadow>
            <boxGeometry args={[0.195, 0.09, 0.26]} />
            <meshStandardMaterial color="#0F172A" roughness={LEGO_ABS_ROUGHNESS} />
          </mesh>
        </group>

        {/* Tapered Executive Torso + Crisp Shirt Collar + Gold Tie */}
        <group position={[0, 0.55, 0]}>
          <mesh geometry={torsoGeo} castShadow>
            <meshStandardMaterial color="#111827" roughness={LEGO_ABS_ROUGHNESS} />
          </mesh>
          <mesh position={[0, 0.37, 0.132]}>
            <boxGeometry args={[0.16, 0.07, 0.015]} />
            <meshStandardMaterial color="#F8FAFC" roughness={0.35} />
          </mesh>
          <mesh position={[0, 0.21, 0.136]}>
            <boxGeometry args={[0.075, 0.28, 0.016]} />
            <meshStandardMaterial color="#F2CD37" roughness={0.22} metalness={0.35} />
          </mesh>

          {/* Left Arm + Claw */}
          <group ref={leftArmRef} position={[-0.275, 0.39, 0]}>
            <mesh castShadow>
              <sphereGeometry args={[0.072, 10, 10]} />
              <meshStandardMaterial color="#111827" roughness={LEGO_ABS_ROUGHNESS} />
            </mesh>
            <mesh position={[-0.02, -0.15, 0.02]} rotation={[0.12, 0, 0.08]} castShadow>
              <cylinderGeometry args={[0.062, 0.056, 0.3, 12]} />
              <meshStandardMaterial color="#111827" roughness={LEGO_ABS_ROUGHNESS} />
            </mesh>
            <mesh
              geometry={clawGeo}
              position={[-0.03, -0.365, 0.06]}
              rotation={[Math.PI / 2, 0, Math.PI * 0.78]}
              castShadow
            >
              <meshStandardMaterial color="#F2CD37" roughness={LEGO_ABS_ROUGHNESS} />
            </mesh>
          </group>

          {/* Right Arm + Claw */}
          <group ref={rightArmRef} position={[0.275, 0.39, 0]}>
            <mesh castShadow>
              <sphereGeometry args={[0.072, 10, 10]} />
              <meshStandardMaterial color="#111827" roughness={LEGO_ABS_ROUGHNESS} />
            </mesh>
            <mesh position={[0.02, -0.15, 0.02]} rotation={[0.12, 0, -0.08]} castShadow>
              <cylinderGeometry args={[0.062, 0.056, 0.3, 12]} />
              <meshStandardMaterial color="#111827" roughness={LEGO_ABS_ROUGHNESS} />
            </mesh>
            <mesh
              geometry={clawGeo}
              position={[0.03, -0.365, 0.06]}
              rotation={[Math.PI / 2, 0, Math.PI * 0.78]}
              castShadow
            >
              <meshStandardMaterial color="#F2CD37" roughness={LEGO_ABS_ROUGHNESS} />
            </mesh>
          </group>

          {/* Neck + Head + Founder Crown */}
          <mesh position={[0, 0.48, 0]}>
            <cylinderGeometry args={[0.095, 0.1, 0.09, 14]} />
            <meshStandardMaterial color="#F2CD37" roughness={LEGO_ABS_ROUGHNESS} />
          </mesh>
          <group position={[0, 0.68, 0]}>
            <mesh rotation={[0, Math.PI, 0]} castShadow>
              <cylinderGeometry args={[0.215, 0.215, 0.34, 22]} />
              <meshStandardMaterial
                color={faceTex ? '#FFFFFF' : '#F2CD37'}
                map={faceTex ?? undefined}
                roughness={LEGO_ABS_ROUGHNESS}
              />
            </mesh>
            <MinifigHeadgear
              style="founder_crown"
              hairColor="#0F172A"
              accentColor="#FACC15"
            />
          </group>
        </group>
      </group>

      {showAvatar && (
        <Billboard position={[0, 1.98, 0]} follow>
          <RoundedBox args={[1.55, 0.25, 0.03]} radius={0.07} smoothness={2}>
            <meshBasicMaterial color="#0B1220" transparent opacity={0.92} />
          </RoundedBox>
          <Text
            position={[0, 0, 0.025]}
            fontSize={0.115}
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
