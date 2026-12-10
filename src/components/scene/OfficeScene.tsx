'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Billboard, OrbitControls, RoundedBox, Text } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  DEPARTMENTS,
  ZONE_ANCHORS,
  type AgentRole,
} from '@shared/index';
import { useOfficeStore } from '@/store/office-store';
import {
  LegoBrick,
  LegoCafeteria,
  LegoDesk,
  LegoFloorPlate,
  LegoGlassWall,
  LegoPerimeterWall,
  LegoPlant,
  LegoRoundTable,
  LegoSofa,
  LegoWallScreen,
} from './LegoPrimitives';
import { LegoMinifig } from './LegoMinifig';
import { FounderController } from './FounderController';
import { CeoDirectivePanel } from '../hud/CeoDirectivePanel';
import { detectSoftwareWebGL } from './lego-textures';
import { computeBubbleVerticalOffsets } from '@/lib/animation-math';

type CameraPresetId =
  | 'overview'
  | 'ceo'
  | 'engineering'
  | 'marketing'
  | 'security'
  | 'docs';

interface CameraPreset {
  id: CameraPresetId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS: readonly CameraPreset[] = [
  {
    id: 'overview',
    label: 'Vista General',
    position: [22, 19.5, 22],
    target: [0, 0.4, 0],
  },
  {
    id: 'ceo',
    label: 'CEO & Juntas',
    position: [0, 10.5, 2.2],
    target: [0, 0.7, -8.8],
  },
  {
    id: 'engineering',
    label: 'Ingeniería',
    position: [-3.8, 9.5, 14.8],
    target: [-10.2, 0.6, 7.2],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    position: [-3.2, 9.8, 6.8],
    target: [-10.2, 0.6, -0.6],
  },
  {
    id: 'security',
    label: 'Seguridad',
    position: [3.2, 9.8, 6.8],
    target: [10.4, 0.6, -0.8],
  },
  {
    id: 'docs',
    label: 'Docs & Ops',
    position: [3.8, 9.5, 14.8],
    target: [10.0, 0.6, 6.8],
  },
];

const _presetPos = new THREE.Vector3();
const _presetTarget = new THREE.Vector3();

/**
 * Generates a studio PBR IBL map using Three.js RoomEnvironment so glossy LEGO ABS
 * plastic, brushed aluminum, and glass catch realistic highlights on every device.
 */
function StudioEnvironment() {
  const { gl, scene } = useThree();

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.72;
    roomEnv.dispose();
    pmrem.dispose();

    return () => {
      if (scene.environment === envRT.texture) {
        scene.environment = null;
      }
      envRT.dispose();
    };
  }, [gl, scene]);

  return null;
}

/**
 * Paces software-WebGL (SwiftShader / llvmpipe) frames via fenceSync + 80ms breathing room
 * so headless browsers & CPU renderers animate smoothly without ever starving input or screenshots.
 */
function SoftwareGlPacer({ enabled }: { enabled: boolean }) {
  const { gl, invalidate } = useThree();

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let timerId = 0;

    const scheduleAfterDraw = () => {
      if (!alive) return;
      const ctx = gl.getContext() as WebGL2RenderingContext | null;
      if (ctx && typeof ctx.fenceSync === 'function') {
        const sync = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0);
        ctx.flush();
        const poll = () => {
          if (!alive) {
            if (sync) ctx.deleteSync(sync);
            return;
          }
          const status = sync ? ctx.getSyncParameter(sync, ctx.SYNC_STATUS) : ctx.SIGNALED;
          if (status === ctx.UNSIGNALED) {
            timerId = window.setTimeout(poll, 6);
          } else {
            if (sync) ctx.deleteSync(sync);
            timerId = window.setTimeout(() => {
              if (!alive) return;
              invalidate();
              scheduleAfterDraw();
            }, 85);
          }
        };
        timerId = window.setTimeout(poll, 6);
      } else {
        timerId = window.setTimeout(() => {
          if (!alive) return;
          invalidate();
          scheduleAfterDraw();
        }, 90);
      }
    };

    invalidate();
    scheduleAfterDraw();

    return () => {
      alive = false;
      window.clearTimeout(timerId);
    };
  }, [enabled, gl, invalidate]);

  return null;
}

/**
 * Smoothly damped OrbitControls with 1-click department camera presets that yield immediately on user drag.
 */
function CameraRig({
  enabled,
  isSoftwareGl,
  activePreset,
  presetTrigger,
}: {
  enabled: boolean;
  isSoftwareGl: boolean;
  activePreset: CameraPreset;
  presetTrigger: number;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const transitioningRef = useRef(false);

  useEffect(() => {
    if (!enabled || presetTrigger === 0) return;
    transitioningRef.current = true;
  }, [enabled, activePreset, presetTrigger]);

  useFrame((_, delta) => {
    if (!enabled || !transitioningRef.current || !controlsRef.current) return;
    const dt = Math.min(delta, 0.08);
    const k = 1 - Math.exp(-6.5 * dt);

    _presetPos.set(...activePreset.position);
    _presetTarget.set(...activePreset.target);

    camera.position.lerp(_presetPos, k);
    controlsRef.current.target.lerp(_presetTarget, k);
    controlsRef.current.update();

    if (
      camera.position.distanceTo(_presetPos) < 0.08 &&
      controlsRef.current.target.distanceTo(_presetTarget) < 0.08
    ) {
      camera.position.copy(_presetPos);
      controlsRef.current.target.copy(_presetTarget);
      controlsRef.current.update();
      transitioningRef.current = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={enabled}
      enableDamping={!isSoftwareGl}
      dampingFactor={0.07}
      target={[0, 0.4, 0]}
      minDistance={9}
      maxDistance={46}
      minPolarAngle={0.28}
      maxPolarAngle={Math.PI / 2.15}
      onStart={() => {
        transitioningRef.current = false;
      }}
    />
  );
}

/**
 * Refined architectural room signage plaque.
 */
function ZoneLabel({
  position,
  text,
  accent,
}: {
  position: [number, number, number];
  text: string;
  accent?: string;
}) {
  const width = Math.max(2.0, text.length * 0.135 + 0.54);
  return (
    <Billboard position={position} follow>
      <RoundedBox args={[width, 0.38, 0.03]} radius={0.08} smoothness={2}>
        <meshBasicMaterial color="#0B1220" transparent opacity={0.86} />
      </RoundedBox>
      {accent && (
        <mesh position={[0, -0.17, 0.02]}>
          <planeGeometry args={[width - 0.24, 0.04]} />
          <meshBasicMaterial color={accent} />
        </mesh>
      )}
      <Text
        position={[0, 0.02, 0.022]}
        fontSize={0.155}
        color="#F8FAFC"
        anchorX="center"
        anchorY="middle"
      >
        {text}
      </Text>
    </Billboard>
  );
}

export function OfficeScene() {
  const profiles = useOfficeStore((s) => s.profiles);
  const agents = useOfficeStore((s) => s.agents);
  const activeA2AMessages = useOfficeStore((s) => s.activeA2AMessages);
  const meetings = useOfficeStore((s) => s.meetings);
  const cameraMode = useOfficeStore((s) => s.cameraMode);
  const nearbyAgentId = useOfficeStore((s) => s.nearbyAgentId);
  const selectedAgentId = useOfficeStore((s) => s.selectedAgentId);
  const selectAgent = useOfficeStore((s) => s.selectAgent);

  const [presetId, setPresetId] = useState<CameraPresetId>('overview');
  const [presetTrigger, setPresetTrigger] = useState(0);
  const [contextLost, setContextLost] = useState(false);

  const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);
  const activePreset = useMemo(
    () => CAMERA_PRESETS.find((p) => p.id === presetId) ?? CAMERA_PRESETS[0]!,
    [presetId],
  );

  const profileList = Object.values(profiles);

  // Map latest speech per agent (from active meetings or A2A dialogues)
  const speechMap = new Map<
    AgentRole,
    { text: string; variant: 'a2a' | 'meeting' }
  >();

  for (const msg of activeA2AMessages) {
    speechMap.set(msg.fromAgentId, { text: msg.text, variant: 'a2a' });
  }

  for (const meeting of meetings) {
    if (meeting.status !== 'completed' && meeting.turns.length > 0) {
      const latestTurn = meeting.turns[meeting.turns.length - 1]!;
      speechMap.set(latestTurn.speakerId, {
        text: latestTurn.text,
        variant: 'meeting',
      });
    }
  }

  // Stagger vertical height whenever two active speakers are within 3.8m so bubbles never collide
  const bubbleYOffsets = computeBubbleVerticalOffsets(
    Array.from(speechMap.keys()).map((agentId) => {
      const rt = agents[agentId];
      return {
        id: agentId,
        x: rt?.targetPosition.x ?? 0,
        z: rt?.targetPosition.z ?? 0,
      };
    }),
  );

  return (
    <div
      className="relative h-full w-full bg-[#152033]"
      data-testid="office-3d-viewport"
    >
      {contextLost ? (
        <div className="flex h-full items-center justify-center bg-[#152033] text-sm text-slate-300">
          Restaurando contexto gráfico 3D...
        </div>
      ) : (
        <Canvas
          frameloop={isSoftwareGl ? 'demand' : 'always'}
          dpr={isSoftwareGl ? 1 : [1, 2]}
          shadows={!isSoftwareGl}
          camera={{ position: [22, 19.5, 22], fov: 35, near: 0.2, far: 160 }}
          gl={{
            antialias: !isSoftwareGl,
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.08,
            outputColorSpace: THREE.SRGBColorSpace,
          }}
          onCreated={({ gl }) => {
            if (!isSoftwareGl) {
              gl.shadowMap.type = THREE.PCFSoftShadowMap;
            }
            const dom = gl.domElement;
            dom.addEventListener('webglcontextlost', (e) => {
              e.preventDefault();
              setContextLost(true);
            });
            dom.addEventListener('webglcontextrestored', () => {
              setContextLost(false);
            });
          }}
        >
          {/* Studio PBR Environment Reflection & Software WebGL Frame Pacer */}
          <StudioEnvironment />
          <SoftwareGlPacer enabled={isSoftwareGl} />

          {/* Architectural Slate Backdrop + Matched Horizon Fog */}
          <color attach="background" args={['#152033']} />
          <fog attach="fog" args={['#152033', 52, 118]} />

          {/* Warm/Cool 3-Point Studio Lighting Rig (1 crisp shadow caster) */}
          <hemisphereLight args={['#E0F2FE', '#334155', 0.95]} />
          <directionalLight
            position={[18, 28, 16]}
            intensity={1.75}
            color="#FFF7E6"
            castShadow={!isSoftwareGl}
            shadow-mapSize-width={2048}
            shadow-mapSize-height={2048}
            shadow-camera-left={-20}
            shadow-camera-right={20}
            shadow-camera-top={20}
            shadow-camera-bottom={-20}
            shadow-camera-near={4}
            shadow-camera-far={70}
            shadow-bias={-0.0004}
            shadow-normalBias={0.025}
          />
          {/* Cool Architectural Rim Light (separates dark LEGO silhouettes) */}
          <directionalLight
            position={[-16, 14, -14]}
            intensity={0.55}
            color="#93C5FD"
          />
          {/* Subtle Warm Atrium Accent */}
          <pointLight
            position={[0, 6.5, -6]}
            intensity={0.55}
            distance={24}
            decay={2}
            color="#FEF3C7"
          />

          <CameraRig
            enabled={cameraMode === 'orbit'}
            isSoftwareGl={isSoftwareGl}
            activePreset={activePreset}
            presetTrigger={presetTrigger}
          />

          {/* Founder Avatar & 1st / 2nd / 3rd Person Camera Controller */}
          <FounderController />

          {/* ==================== 1-FLOOR LEGO ARCHITECTURE DIORAMA ==================== */}
          <group>
            {/* Collector Architectural Display Plinth */}
            <mesh position={[0, -0.72, 0]} receiveShadow>
              <boxGeometry args={[32.8, 0.44, 25.8]} />
              <meshStandardMaterial
                color="#0B1220"
                roughness={0.45}
                metalness={0.25}
              />
            </mesh>
            {/* Subtle Brass Collector Edge Trim along South Front */}
            <mesh position={[0, -0.52, 12.92]}>
              <boxGeometry args={[32.8, 0.05, 0.06]} />
              <meshStandardMaterial
                color="#F59E0B"
                roughness={0.25}
                metalness={0.78}
              />
            </mesh>

            {/* Main Floor Baseplate (top flush at y = -0.02 so pads finish cleanly at y = 0.00) */}
            <LegoFloorPlate
              position={[0, -0.26, 0]}
              size={[32, 0.48, 25]}
              color="#CBD5E1"
            />
            {/* Central Atrium Hallway Runner (top flush at y = 0.00) */}
            <LegoFloorPlate
              position={[0, -0.01, 2.2]}
              size={[4.6, 0.02, 15.6]}
              color="#B8C5D6"
              isMatteTile
            />

            {/* Outer Architectural Cutaway Walls with Backlit Windows & Instanced Studs */}
            <LegoPerimeterWall
              position={[0, 0, -12.3]}
              length={32}
              height={3.0}
              windows={0}
            />
            <LegoPerimeterWall
              position={[-15.8, 0, 0]}
              length={25}
              height={3.0}
              rotated
              windows={3}
            />
            <LegoPerimeterWall
              position={[15.8, 0, 0]}
              length={25}
              height={3.0}
              rotated
              windows={3}
            />

            {/* ==================== GLASS PARTITION WALLS (DIVIDED ROOMS) ==================== */}
            {/* North Suites front glass wall with 3 wide doorways (x=-10.2, x=0, x=10.2) */}
            <LegoGlassWall position={[-13.4, 0, -5.65]} length={3.4} accentColor="#1E293B" />
            <LegoGlassWall position={[-5.1, 0, -5.65]} length={7.0} accentColor="#1E293B" />
            <LegoGlassWall position={[5.1, 0, -5.65]} length={7.0} accentColor="#1E293B" />
            <LegoGlassWall position={[13.4, 0, -5.65]} length={3.4} accentColor="#1E293B" />
            {/* Side glass walls between Meeting A | CEO Office | Meeting B */}
            <LegoGlassWall position={[-5.0, 0, -8.9]} length={6.4} rotated accentColor="#B91C1C" />
            <LegoGlassWall position={[5.0, 0, -8.9]} length={6.4} rotated accentColor="#B91C1C" />
            {/* Half-height glass dividers between Marketing/Engineering & Security/Docs */}
            <LegoGlassWall position={[-10.7, 0, 3.2]} length={8.6} height={1.45} accentColor="#475569" />
            <LegoGlassWall position={[10.7, 0, 3.2]} length={8.6} height={1.45} accentColor="#475569" />

            {/* ==================== DEPARTMENT FLOOR PADS (TOP FLUSH AT Y = 0.00!) ==================== */}
            {/* Executive / CEO Office (North-Center) */}
            <LegoFloorPlate
              position={[0, -0.01, -8.9]}
              size={[9.4, 0.02, 6.0]}
              color="#991B1B"
              trimColor="#F2CD37"
            />
            {/* Meeting Room A (North-West) & B (North-East) */}
            <LegoFloorPlate
              position={[-10.2, -0.01, -8.9]}
              size={[9.8, 0.02, 6.0]}
              color="#1E40AF"
              trimColor="#60A5FA"
            />
            <LegoFloorPlate
              position={[10.2, -0.01, -8.9]}
              size={[9.8, 0.02, 6.0]}
              color="#166534"
              trimColor="#4ADE80"
            />
            {/* Marketing & Design (West-Center) */}
            <LegoFloorPlate
              position={[-10.4, -0.01, -0.6]}
              size={[9.2, 0.02, 7.0]}
              color={DEPARTMENTS.marketing.legoColorHex}
              trimColor={DEPARTMENTS.marketing.accentColorHex}
            />
            {/* Engineering & QA (South-West) */}
            <LegoFloorPlate
              position={[-10.2, -0.01, 7.2]}
              size={[9.6, 0.02, 7.2]}
              color={DEPARTMENTS.engineering.legoColorHex}
              trimColor={DEPARTMENTS.engineering.accentColorHex}
            />
            {/* Security (East-Center) */}
            <LegoFloorPlate
              position={[10.4, -0.01, -0.6]}
              size={[9.0, 0.02, 7.0]}
              color={DEPARTMENTS.security.legoColorHex}
              trimColor={DEPARTMENTS.security.accentColorHex}
            />
            {/* Docs & Ops (South-East) */}
            <LegoFloorPlate
              position={[10.2, -0.01, 7.2]}
              size={[9.4, 0.02, 7.2]}
              color={DEPARTMENTS.docs_ops.legoColorHex}
              trimColor={DEPARTMENTS.docs_ops.accentColorHex}
            />

            {/* ==================== ROOM FURNITURE & DECOR ==================== */}
            {/* Meeting Rooms Round Tables + Procedural Wall Screens */}
            <LegoRoundTable position={[-10.2, 0, -8.6]} color="#2563EB" />
            <LegoWallScreen
              position={[-10.2, 1.85, -12.0]}
              accentColor="#60A5FA"
              kind="meeting_a"
            />
            {cameraMode === 'orbit' && (
              <ZoneLabel position={[-10.2, 3.35, -12.0]} text="Sala de Juntas A" accent="#3B82F6" />
            )}

            <LegoRoundTable position={[10.2, 0, -8.6]} color="#16A34A" />
            <LegoWallScreen
              position={[10.2, 1.85, -12.0]}
              accentColor="#4ADE80"
              kind="meeting_b"
            />
            {cameraMode === 'orbit' && (
              <ZoneLabel position={[10.2, 3.35, -12.0]} text="Sala de Juntas B" accent="#22C55E" />
            )}

            {/* CEO Executive Suite Wall Screen + Label */}
            <LegoWallScreen
              position={[0, 1.85, -12.0]}
              accentColor="#F59E0B"
              kind="ceo_kpi"
            />
            {cameraMode === 'orbit' && (
              <ZoneLabel position={[0, 3.35, -12.0]} text="Oficina del CEO" accent="#D01012" />
            )}

            {/* Security Wall Monitor */}
            <LegoWallScreen
              position={[15.48, 1.85, -1.0]}
              accentColor="#FE8A18"
              rotated
              kind="security"
            />

            {/* Architectural Reception Desk (South-Center) */}
            <group position={[0, 0, 9.6]}>
              <LegoBrick
                position={[0, 0.5, 0]}
                size={[4.8, 1.0, 1.06]}
                color="#0055BF"
              />
              {/* Clean White Reception Countertop */}
              <mesh position={[0, 1.04, 0]} castShadow receiveShadow>
                <boxGeometry args={[4.95, 0.08, 1.18]} />
                <meshStandardMaterial color="#F8FAFC" roughness={0.22} />
              </mesh>
              {/* Gold Front Brand Accent Strip */}
              <mesh position={[0, 0.56, 0.54]}>
                <boxGeometry args={[3.4, 0.12, 0.03]} />
                <meshStandardMaterial
                  color="#F2CD37"
                  roughness={0.22}
                  metalness={0.45}
                />
              </mesh>
              {/* Reception Monitor */}
              <mesh position={[0, 1.28, -0.1]} castShadow>
                <boxGeometry args={[0.74, 0.42, 0.05]} />
                <meshStandardMaterial color="#0F172A" roughness={0.3} />
              </mesh>
            </group>
            {cameraMode === 'orbit' && (
              <ZoneLabel position={[0, 1.95, 9.6]} text="Recepción" accent="#0055BF" />
            )}

            {/* Cafeteria & Cozy Lounge (Central Atrium) */}
            <LegoCafeteria
              position={[ZONE_ANCHORS.cafeteria.x, 0, ZONE_ANCHORS.cafeteria.z]}
            />
            {cameraMode === 'orbit' && (
              <ZoneLabel position={[0, 2.35, -2.6]} text="Cafetería" accent="#FE8A18" />
            )}

            <LegoSofa position={[0, 0, 3.8]} color="#15803D" />
            {cameraMode === 'orbit' && (
              <ZoneLabel position={[0, 1.65, 3.8]} text="Lounge" accent="#22C55E" />
            )}

            {/* Decorative LEGO Potted Plants */}
            <LegoPlant position={[-4.2, 0, -6.3]} />
            <LegoPlant position={[4.2, 0, -6.3]} />
            <LegoPlant position={[-3.4, 0, 9.8]} />
            <LegoPlant position={[3.4, 0, 9.8]} />
            <LegoPlant position={[-14.6, 0, -11.2]} />
            <LegoPlant position={[14.6, 0, -11.2]} />
            <LegoPlant position={[-14.6, 0, 10.8]} />
            <LegoPlant position={[14.6, 0, 10.8]} />

            {/* Clean Department Room Plaques positioned neatly near outer walls (Orbit mode only) */}
            {cameraMode === 'orbit' && (
              <>
                <ZoneLabel
                  position={[-14.8, 3.25, -0.6]}
                  text="Marketing y Diseño"
                  accent={DEPARTMENTS.marketing.legoColorHex}
                />
                <ZoneLabel
                  position={[-14.8, 3.25, 7.2]}
                  text="Programación y QA"
                  accent={DEPARTMENTS.engineering.legoColorHex}
                />
                <ZoneLabel
                  position={[14.8, 3.25, -2.6]}
                  text="Seguridad"
                  accent={DEPARTMENTS.security.accentColorHex}
                />
                <ZoneLabel
                  position={[14.8, 3.25, 5.2]}
                  text="Documentación y Ops"
                  accent={DEPARTMENTS.docs_ops.legoColorHex}
                />
              </>
            )}

            {/* All Agent Desks */}
            {profileList.map((profile) => {
              const runtime = agents[profile.id];
              if (!runtime) return null;
              return (
                <LegoDesk
                  key={profile.id}
                  position={[profile.deskPosition.x, 0, profile.deskPosition.z]}
                  accentColor={profile.legoColors.torso}
                  monitorActive={runtime.monitorActive}
                  onClick={() => selectAgent(profile.id)}
                />
              );
            })}
          </group>

          {/* ==================== MINIFIGURAS LEGO ARTICULADAS ==================== */}
          {profileList.map((profile) => {
            const runtime = agents[profile.id];
            if (!runtime) return null;
            const speech = speechMap.get(profile.id);
            return (
              <LegoMinifig
                key={profile.id}
                agentId={profile.id}
                profile={profile}
                runtime={runtime}
                activeSpeech={speech?.text ?? null}
                speechVariant={speech?.variant ?? 'a2a'}
                speechYOffset={bubbleYOffsets[profile.id] ?? 0}
                isSelected={selectedAgentId === profile.id}
                onSelect={selectAgent}
              />
            );
          })}
        </Canvas>
      )}

      {/* Compact Camera Zone Presets (Orbit Mode, Top-Left, Zero Viewport Occlusion, No backdrop-blur) */}
      {cameraMode === 'orbit' && (
        <div
          className="absolute left-3.5 top-3.5 z-20 flex flex-wrap items-center gap-1 rounded-xl border border-slate-700/70 bg-slate-950/90 p-1 shadow-lg"
          role="toolbar"
          aria-label="Vistas rápidas de cámara"
        >
          {CAMERA_PRESETS.map((preset) => {
            const isActive = presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setPresetId(preset.id);
                  setPresetTrigger((n) => n + 1);
                }}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  isActive
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      )}

      {/* POV Controls Hint & Proximity Talk Prompt (No backdrop-blur over WebGL) */}
      {cameraMode !== 'orbit' && (
        <div className="pointer-events-none absolute right-3.5 top-3.5 z-20 rounded-xl border border-sky-500/40 bg-slate-950/95 px-3.5 py-2 text-[11px] text-slate-200 shadow-lg">
          <p className="font-semibold text-sky-300">
            Modo{' '}
            {cameraMode === 'first_person'
              ? '1ª Persona'
              : cameraMode === 'second_person'
                ? '2ª Persona'
                : '3ª Persona'}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-400">
            WASD moverse · Shift correr · Arrastra para girar · E hablar
          </p>
        </div>
      )}

      {cameraMode !== 'orbit' && nearbyAgentId && profiles[nearbyAgentId] && (
        <button
          type="button"
          onClick={() => selectAgent(nearbyAgentId)}
          className="fixed bottom-20 left-1/2 z-30 -translate-x-1/2 rounded-xl border border-amber-400 bg-slate-950/95 px-4 py-2 text-xs font-bold text-amber-300 shadow-2xl transition-colors hover:bg-amber-400 hover:text-slate-950"
        >
          Presiona [E] o haz clic para hablar con {profiles[nearbyAgentId]!.displayName}
        </button>
      )}

      {/* Collapsible CEO Command Dock */}
      <CeoDirectivePanel />
    </div>
  );
}
