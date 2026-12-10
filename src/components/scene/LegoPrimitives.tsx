'use client';

import { useEffect, useMemo, useRef } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import {
  getContactShadowTexture,
  getLegoBaseplateTextures,
  getMonitorScreenTexture,
  getSharedStudGeometry,
  getWallScreenTexture,
  type WallScreenKind,
} from './lego-textures';

const LEGO_ROUGHNESS = 0.24;
const LEGO_METALNESS = 0.05;
const METAL_ROUGHNESS = 0.28;
const METAL_METALNESS = 0.78;
const MATTE_FABRIC_ROUGHNESS = 0.78;

const _dummy = new THREE.Object3D();

/**
 * Instanced 3D LEGO studs (1 draw call per stud strip instead of N separate meshes).
 */
export function LegoStuds({
  rows,
  cols,
  spacing = 0.72,
  y = 0,
  color,
}: {
  rows: number;
  cols: number;
  spacing?: number;
  y?: number;
  color: string;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const studGeo = useMemo(() => getSharedStudGeometry(), []);
  const count = Math.max(1, rows * cols);

  useEffect(() => {
    const inst = meshRef.current;
    if (!inst) return;
    const offsetX = ((cols - 1) * spacing) / 2;
    const offsetZ = ((rows - 1) * spacing) / 2;
    let idx = 0;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        _dummy.position.set(c * spacing - offsetX, y + 0.055, r * spacing - offsetZ);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        inst.setMatrixAt(idx, _dummy.matrix);
        idx += 1;
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
  }, [rows, cols, spacing, y]);

  return (
    <instancedMesh
      ref={meshRef}
      args={[studGeo, undefined, count]}
      castShadow
      receiveShadow
    >
      <meshStandardMaterial
        color={color}
        roughness={LEGO_ROUGHNESS}
        metalness={LEGO_METALNESS}
      />
    </instancedMesh>
  );
}

/**
 * Textured LEGO baseplate or department floor pad.
 * Uses procedural LEGO stud/tile albedo + bumpMap for rich tactile detail at 1 draw call.
 */
export function LegoFloorPlate({
  position,
  size,
  color,
  isMatteTile = false,
  trimColor,
}: {
  position: [number, number, number];
  size: [number, number, number];
  color: string;
  isMatteTile?: boolean;
  trimColor?: string;
}) {
  const [w, h, d] = size;
  const textures = useMemo(
    () => getLegoBaseplateTextures(color, w * 0.65, d * 0.65, isMatteTile),
    [color, w, d, isMatteTile],
  );

  return (
    <group position={position}>
      <mesh receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial
          color={textures.map ? '#FFFFFF' : color}
          map={textures.map ?? undefined}
          bumpMap={textures.bumpMap ?? undefined}
          bumpScale={isMatteTile ? 0.008 : 0.025}
          roughness={isMatteTile ? 0.36 : 0.28}
          metalness={0.04}
        />
      </mesh>
      {trimColor && (
        <mesh position={[0, h / 2 + 0.003, d / 2 - 0.06]} receiveShadow>
          <boxGeometry args={[w, 0.006, 0.12]} />
          <meshStandardMaterial
            color={trimColor}
            roughness={LEGO_ROUGHNESS}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      )}
    </group>
  );
}

export function LegoBrick({
  position,
  size,
  color,
  studs = false,
}: {
  position: [number, number, number];
  size: [number, number, number];
  color: string;
  studs?: boolean;
}) {
  const [w, h, d] = size;
  const cols = Math.max(1, Math.min(36, Math.floor(w / 0.82)));
  const rows = Math.max(1, Math.min(28, Math.floor(d / 0.82)));

  return (
    <group position={position}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial
          color={color}
          roughness={LEGO_ROUGHNESS}
          metalness={LEGO_METALNESS}
        />
      </mesh>
      {studs && (
        <LegoStuds rows={rows} cols={cols} spacing={0.82} y={h / 2} color={color} />
      )}
    </group>
  );
}

/**
 * Architectural perimeter cutaway wall with baseboard trim, acoustic panel inset,
 * top LEGO stud cap, and optional backlit architectural daylight windows.
 */
export function LegoPerimeterWall({
  position,
  length,
  height = 3.0,
  rotated = false,
  windows = 0,
}: {
  position: [number, number, number];
  length: number;
  height?: number;
  rotated?: boolean;
  windows?: number;
}) {
  const cols = Math.max(2, Math.min(36, Math.floor(length / 0.85)));
  const windowPositions = useMemo(() => {
    if (windows <= 0) return [];
    const span = length - 4.0;
    return Array.from({ length: windows }, (_, i) => {
      if (windows === 1) return 0;
      return -span / 2 + (i / (windows - 1)) * span;
    });
  }, [length, windows]);

  return (
    <group
      position={position}
      rotation={[0, rotated ? Math.PI / 2 : 0, 0]}
    >
      {/* Main architectural matte-white LEGO wall */}
      <mesh position={[0, height / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[length, height, 0.42]} />
        <meshStandardMaterial color="#EEF2F7" roughness={0.42} metalness={0.03} />
      </mesh>
      {/* Dark architectural baseboard */}
      <mesh position={[0, 0.14, 0.22]} receiveShadow>
        <boxGeometry args={[length - 0.04, 0.28, 0.04]} />
        <meshStandardMaterial color="#1E293B" roughness={0.4} metalness={0.2} />
      </mesh>
      {/* Top LEGO capping beam + instanced studs */}
      <mesh position={[0, height + 0.06, 0]} castShadow receiveShadow>
        <boxGeometry args={[length, 0.12, 0.46]} />
        <meshStandardMaterial color="#CBD5E1" roughness={LEGO_ROUGHNESS} />
      </mesh>
      <LegoStuds rows={1} cols={cols} spacing={0.85} y={height + 0.12} color="#CBD5E1" />

      {/* Backlit daylight window bays */}
      {windowPositions.map((wx, idx) => (
        <group key={idx} position={[wx, 1.65, 0.215]}>
          {/* Aluminum window frame */}
          <mesh>
            <boxGeometry args={[2.5, 1.55, 0.05]} />
            <meshStandardMaterial
              color="#334155"
              roughness={METAL_ROUGHNESS}
              metalness={METAL_METALNESS}
            />
          </mesh>
          {/* Soft sunlit sky glass pane */}
          <mesh position={[0, 0, 0.028]}>
            <planeGeometry args={[2.28, 1.34]} />
            <meshStandardMaterial
              color="#BAE6FD"
              emissive="#7DD3FC"
              emissiveIntensity={0.35}
              roughness={0.12}
              metalness={0.1}
            />
          </mesh>
          {/* Vertical mullion bar */}
          <mesh position={[0, 0, 0.036]}>
            <boxGeometry args={[0.06, 1.38, 0.03]} />
            <meshStandardMaterial
              color="#334155"
              roughness={METAL_ROUGHNESS}
              metalness={METAL_METALNESS}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Multi-part frosted glass office partition with metallic mullions, LEGO curb, and stud rail.
 */
export function LegoGlassWall({
  position,
  length,
  height = 2.6,
  rotated = false,
  accentColor = '#334155',
}: {
  position: [number, number, number];
  length: number;
  height?: number;
  rotated?: boolean;
  accentColor?: string;
}) {
  const glassH = Math.max(0.6, height - 0.56);
  const mullionCount = Math.max(0, Math.floor(length / 2.4) - 1);
  const mullionXs = useMemo(() => {
    const arr: number[] = [];
    for (let i = 1; i <= mullionCount; i += 1) {
      arr.push(-length / 2 + (i * length) / (mullionCount + 1));
    }
    return arr;
  }, [length, mullionCount]);
  const studCols = Math.max(2, Math.floor(length / 0.85));

  return (
    <group
      position={position}
      rotation={[0, rotated ? Math.PI / 2 : 0, 0]}
    >
      {/* Solid LEGO Curb Base grounded at y = 0 */}
      <mesh position={[0, 0.2, 0]} castShadow receiveShadow>
        <boxGeometry args={[length, 0.4, 0.24]} />
        <meshStandardMaterial color={accentColor} roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* Subtle metallic trim strip above curb */}
      <mesh position={[0, 0.42, 0]}>
        <boxGeometry args={[length, 0.04, 0.26]} />
        <meshStandardMaterial
          color="#94A3B8"
          roughness={METAL_ROUGHNESS}
          metalness={METAL_METALNESS}
        />
      </mesh>
      {/* Translucent Architectural Glass Pane (depthWrite false to prevent flickering) */}
      <mesh position={[0, 0.44 + glassH / 2, 0]} renderOrder={2}>
        <boxGeometry args={[length - 0.14, glassH, 0.06]} />
        <meshPhysicalMaterial
          color="#CFFAFE"
          transparent
          opacity={0.22}
          roughness={0.08}
          metalness={0.08}
          reflectivity={0.7}
          depthWrite={false}
        />
      </mesh>
      {/* Privacy frosted mid-band stripe */}
      <mesh position={[0, 0.44 + glassH * 0.45, 0]} renderOrder={3}>
        <boxGeometry args={[length - 0.16, 0.22, 0.066]} />
        <meshStandardMaterial
          color="#E2E8F0"
          transparent
          opacity={0.28}
          roughness={0.5}
          depthWrite={false}
        />
      </mesh>
      {/* Interior Vertical Mullions */}
      {mullionXs.map((mx, idx) => (
        <mesh key={idx} position={[mx, 0.44 + glassH / 2, 0]} castShadow>
          <boxGeometry args={[0.07, glassH, 0.14]} />
          <meshStandardMaterial
            color="#475569"
            roughness={METAL_ROUGHNESS}
            metalness={METAL_METALNESS}
          />
        </mesh>
      ))}
      {/* Top Rail + LEGO Studs */}
      <mesh position={[0, height - 0.06, 0]} castShadow>
        <boxGeometry args={[length, 0.12, 0.24]} />
        <meshStandardMaterial color={accentColor} roughness={LEGO_ROUGHNESS} />
      </mesh>
      <LegoStuds
        rows={1}
        cols={studCols}
        spacing={0.85}
        y={height}
        color={accentColor}
      />
      {/* End Posts */}
      {[-length / 2 + 0.09, length / 2 - 0.09].map((px, i) => (
        <mesh key={i} position={[px, height / 2, 0]} castShadow>
          <boxGeometry args={[0.18, height, 0.26]} />
          <meshStandardMaterial color={accentColor} roughness={LEGO_ROUGHNESS} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Multi-part sculpted LEGO botanical plant in terracotta pot with lip collar & leaf tiers.
 */
export function LegoPlant({
  position,
}: {
  position: [number, number, number];
}) {
  const shadowTex = useMemo(() => getContactShadowTexture(), []);

  return (
    <group position={position}>
      {/* Contact shadow */}
      <mesh
        position={[0, 0.01, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={1}
      >
        <circleGeometry args={[0.52, 20]} />
        <meshBasicMaterial
          map={shadowTex ?? undefined}
          color="#0B1120"
          transparent
          opacity={shadowTex ? 0.55 : 0.22}
          depthWrite={false}
        />
      </mesh>
      {/* Terracotta LEGO Pot grounded at y=0 */}
      <mesh position={[0, 0.26, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.31, 0.24, 0.52, 16]} />
        <meshStandardMaterial color="#C2410C" roughness={0.62} />
      </mesh>
      {/* Pot Rim Collar */}
      <mesh position={[0, 0.52, 0]} castShadow>
        <cylinderGeometry args={[0.36, 0.34, 0.1, 16]} />
        <meshStandardMaterial color="#EA580C" roughness={0.48} />
      </mesh>
      {/* Rich Soil */}
      <mesh position={[0, 0.56, 0]}>
        <cylinderGeometry args={[0.3, 0.3, 0.04, 14]} />
        <meshStandardMaterial color="#3F1D0B" roughness={0.92} />
      </mesh>
      {/* Central woody stem */}
      <mesh position={[0, 0.88, 0]} castShadow>
        <cylinderGeometry args={[0.055, 0.075, 0.65, 10]} />
        <meshStandardMaterial color="#5C3A21" roughness={0.8} />
      </mesh>
      {/* Layered angled LEGO botanical fronds */}
      {[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((angle, i) => (
        <group key={i} position={[0, 0.78, 0]} rotation={[0, angle, 0]}>
          <mesh position={[0.22, 0.06, 0]} rotation={[0, 0, -0.35]} castShadow>
            <boxGeometry args={[0.42, 0.08, 0.24]} />
            <meshStandardMaterial color="#15803D" roughness={LEGO_ROUGHNESS} />
          </mesh>
        </group>
      ))}
      {[Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4].map(
        (angle, i) => (
          <group key={i} position={[0, 1.06, 0]} rotation={[0, angle, 0]}>
            <mesh position={[0.16, 0.08, 0]} rotation={[0, 0, -0.42]} castShadow>
              <boxGeometry args={[0.32, 0.08, 0.2]} />
              <meshStandardMaterial color="#22C55E" roughness={LEGO_ROUGHNESS} />
            </mesh>
          </group>
        ),
      )}
      {/* Top bright shoot */}
      <mesh position={[0, 1.32, 0]} castShadow>
        <cylinderGeometry args={[0.11, 0.15, 0.18, 12]} />
        <meshStandardMaterial color="#4ADE80" roughness={LEGO_ROUGHNESS} />
      </mesh>
      <mesh position={[0, 1.44, 0]}>
        <cylinderGeometry args={[0.06, 0.06, 0.07, 10]} />
        <meshStandardMaterial color="#FACC15" roughness={LEGO_ROUGHNESS} />
      </mesh>
    </group>
  );
}

/**
 * Cozy Lounge Sofa with grounded timber legs, tufted cushions, throw pillows, and area rug.
 */
export function LegoSofa({
  position,
  color = '#15803D',
}: {
  position: [number, number, number];
  color?: string;
}) {
  return (
    <group position={position}>
      {/* Soft Lounge Area Rug */}
      <mesh position={[0, 0.012, 0.35]} receiveShadow>
        <boxGeometry args={[4.4, 0.024, 2.4]} />
        <meshStandardMaterial
          color="#334155"
          roughness={0.92}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>
      <mesh position={[0, 0.025, 0.35]} receiveShadow>
        <boxGeometry args={[4.05, 0.008, 2.05]} />
        <meshStandardMaterial
          color="#475569"
          roughness={0.9}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </mesh>
      {/* 4 Grounded Timber Sofa Legs */}
      {(
        [
          [-1.5, 0.08, -0.38],
          [1.5, 0.08, -0.38],
          [-1.5, 0.08, 0.38],
          [1.5, 0.08, 0.38],
        ] as const
      ).map(([lx, ly, lz], i) => (
        <mesh key={i} position={[lx, ly, lz]} castShadow>
          <cylinderGeometry args={[0.06, 0.045, 0.16, 10]} />
          <meshStandardMaterial color="#78350F" roughness={0.65} />
        </mesh>
      ))}
      {/* Frame Plinth */}
      <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
        <boxGeometry args={[3.4, 0.14, 1.05]} />
        <meshStandardMaterial color="#1E293B" roughness={0.5} />
      </mesh>
      {/* 3 Segmented Seat Cushions */}
      {[-1.0, 0, 1.0].map((cx, i) => (
        <mesh key={i} position={[cx, 0.39, 0.04]} castShadow receiveShadow>
          <boxGeometry args={[0.96, 0.22, 0.92]} />
          <meshStandardMaterial color={color} roughness={MATTE_FABRIC_ROUGHNESS} />
        </mesh>
      ))}
      {/* Backrest */}
      <mesh position={[0, 0.72, -0.4]} rotation={[-0.08, 0, 0]} castShadow>
        <boxGeometry args={[3.4, 0.62, 0.24]} />
        <meshStandardMaterial color={color} roughness={MATTE_FABRIC_ROUGHNESS} />
      </mesh>
      {/* Armrests */}
      {[-1.6, 1.6].map((ax, i) => (
        <mesh key={i} position={[ax, 0.56, 0]} castShadow>
          <boxGeometry args={[0.24, 0.56, 1.06]} />
          <meshStandardMaterial color={color} roughness={MATTE_FABRIC_ROUGHNESS} />
        </mesh>
      ))}
      {/* Accent Throw Pillows */}
      {[-1.08, 1.08].map((cx, i) => (
        <mesh
          key={i}
          position={[cx, 0.62, -0.18]}
          rotation={[0.22, i === 0 ? 0.18 : -0.18, 0]}
          castShadow
        >
          <boxGeometry args={[0.52, 0.36, 0.16]} />
          <meshStandardMaterial color="#F2CD37" roughness={0.72} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Architectural Wall Screen with crisp procedural dashboard CanvasTexture.
 */
export function LegoWallScreen({
  position,
  accentColor = '#38BDF8',
  rotated = false,
  kind = 'ceo_kpi',
}: {
  position: [number, number, number];
  accentColor?: string;
  rotated?: boolean;
  kind?: WallScreenKind;
}) {
  const screenTex = useMemo(
    () => getWallScreenTexture(kind, accentColor),
    [kind, accentColor],
  );

  return (
    <group position={position} rotation={[0, rotated ? Math.PI / 2 : 0, 0]}>
      {/* Wall mount bracket */}
      <mesh position={[0, 0, -0.05]}>
        <boxGeometry args={[1.4, 0.5, 0.08]} />
        <meshStandardMaterial
          color="#1E293B"
          roughness={METAL_ROUGHNESS}
          metalness={METAL_METALNESS}
        />
      </mesh>
      {/* Slim dark anodized display chassis */}
      <mesh castShadow>
        <boxGeometry args={[2.7, 1.4, 0.09]} />
        <meshStandardMaterial color="#0F172A" roughness={0.35} metalness={0.45} />
      </mesh>
      {/* Screen surface with rich procedural UI */}
      <mesh position={[0, 0, 0.05]}>
        <planeGeometry args={[2.52, 1.24]} />
        <meshStandardMaterial
          color="#FFFFFF"
          map={screenTex ?? undefined}
          emissive="#FFFFFF"
          emissiveMap={screenTex ?? undefined}
          emissiveIntensity={0.62}
          roughness={0.18}
        />
      </mesh>
      {/* Subtle top accent bar */}
      <mesh position={[0, 0.72, 0.02]}>
        <boxGeometry args={[2.7, 0.05, 0.1]} />
        <meshStandardMaterial
          color={accentColor}
          emissive={accentColor}
          emissiveIntensity={0.5}
          roughness={0.25}
        />
      </mesh>
    </group>
  );
}

/**
 * Reusable Grounded Rolling Office Chair (5-star base on y=0, gas lift, seat cushion top at y=0.32).
 * Exact seat height aligns seamlessly with seated LEGO minifigure thighs (hipY=0.42, bottom=0.32).
 */
function RollingOfficeChair({
  position,
  accentColor,
  rotationY = 0,
}: {
  position: [number, number, number];
  accentColor: string;
  rotationY?: number;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* 5-star rolling caster base flush on y=0 */}
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return (
          <group key={i} rotation={[0, a, 0]}>
            <mesh position={[0, 0.055, 0.16]} castShadow>
              <boxGeometry args={[0.05, 0.035, 0.32]} />
              <meshStandardMaterial
                color="#1E293B"
                roughness={METAL_ROUGHNESS}
                metalness={0.5}
              />
            </mesh>
            {/* Wheel caster touching y=0 */}
            <mesh position={[0, 0.025, 0.29]}>
              <cylinderGeometry args={[0.026, 0.026, 0.035, 8]} />
              <meshStandardMaterial color="#0F172A" roughness={0.55} />
            </mesh>
          </group>
        );
      })}
      {/* Pneumatic chrome stem */}
      <mesh position={[0, 0.17, 0]} castShadow>
        <cylinderGeometry args={[0.042, 0.048, 0.22, 12]} />
        <meshStandardMaterial
          color="#94A3B8"
          roughness={0.2}
          metalness={0.85}
        />
      </mesh>
      {/* Seat Cushion (top at y = 0.32 exact!) */}
      <mesh position={[0, 0.28, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.56, 0.08, 0.52]} />
        <meshStandardMaterial color={accentColor} roughness={0.55} />
      </mesh>
      {/* Backrest Support Spine */}
      <mesh position={[0, 0.44, 0.24]} castShadow>
        <boxGeometry args={[0.12, 0.3, 0.05]} />
        <meshStandardMaterial
          color="#334155"
          roughness={METAL_ROUGHNESS}
          metalness={0.6}
        />
      </mesh>
      {/* Ergonomic Backrest */}
      <mesh position={[0, 0.64, 0.24]} rotation={[0.06, 0, 0]} castShadow>
        <boxGeometry args={[0.54, 0.52, 0.08]} />
        <meshStandardMaterial color={accentColor} roughness={0.55} />
      </mesh>
      {/* Subtle Armrests */}
      {[-0.29, 0.29].map((ax, idx) => (
        <group key={idx} position={[ax, 0, 0]}>
          <mesh position={[0, 0.39, 0.02]}>
            <boxGeometry args={[0.045, 0.16, 0.045]} />
            <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.5} />
          </mesh>
          <mesh position={[0, 0.47, 0.02]}>
            <boxGeometry args={[0.065, 0.035, 0.32]} />
            <meshStandardMaterial color="#1E293B" roughness={0.45} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Multi-part LEGO Workstation Desk with procedural monitor UI, drawer pedestal, lamp, mug,
 * desk mat, keyboard + mouse, and grounded rolling chair.
 */
export function LegoDesk({
  position,
  accentColor,
  monitorActive,
  onClick,
}: {
  position: [number, number, number];
  accentColor: string;
  monitorActive: boolean;
  onClick: () => void;
}) {
  const screenTex = useMemo(
    () => getMonitorScreenTexture(monitorActive, accentColor),
    [monitorActive, accentColor],
  );

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onClick();
  };

  return (
    <group position={position} onClick={handleClick}>
      {/* Desk Tabletop (y = 0.68..0.78) */}
      <mesh position={[0, 0.73, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.98, 0.1, 1.06]} />
        <meshStandardMaterial color="#F8FAFC" roughness={0.28} metalness={0.04} />
      </mesh>
      {/* Colored LEGO Edge Trim */}
      <mesh position={[0, 0.73, 0.535]} castShadow>
        <boxGeometry args={[1.98, 0.09, 0.035]} />
        <meshStandardMaterial
          color={accentColor}
          roughness={LEGO_ROUGHNESS}
          metalness={LEGO_METALNESS}
        />
      </mesh>
      {/* Under-desk Metal Frame Legs grounded flush at y=0 */}
      {(
        [
          [-0.88, 0.34, -0.44],
          [0.88, 0.34, -0.44],
          [-0.88, 0.34, 0.44],
          [0.88, 0.34, 0.44],
        ] as const
      ).map(([lx, ly, lz], idx) => (
        <mesh key={idx} position={[lx, ly, lz]} castShadow>
          <boxGeometry args={[0.08, 0.68, 0.08]} />
          <meshStandardMaterial
            color="#334155"
            roughness={METAL_ROUGHNESS}
            metalness={METAL_METALNESS}
          />
        </mesh>
      ))}
      {/* Right Side Drawer Pedestal */}
      <mesh position={[0.64, 0.34, -0.02]} castShadow receiveShadow>
        <boxGeometry args={[0.42, 0.64, 0.86]} />
        <meshStandardMaterial color="#E2E8F0" roughness={0.35} />
      </mesh>
      {/* Drawer handles */}
      {[0.2, 0.44].map((dy, i) => (
        <mesh key={i} position={[0.64, dy, 0.42]}>
          <boxGeometry args={[0.16, 0.025, 0.025]} />
          <meshStandardMaterial color="#475569" roughness={0.3} metalness={0.7} />
        </mesh>
      ))}

      {/* Desk Mat */}
      <mesh position={[-0.08, 0.785, 0.16]} receiveShadow>
        <boxGeometry args={[0.92, 0.01, 0.42]} />
        <meshStandardMaterial color="#1E293B" roughness={0.85} />
      </mesh>
      {/* Mechanical Keyboard */}
      <mesh position={[-0.14, 0.8, 0.18]} castShadow>
        <boxGeometry args={[0.54, 0.028, 0.19]} />
        <meshStandardMaterial color="#334155" roughness={0.35} />
      </mesh>
      {/* Mouse */}
      <mesh position={[0.24, 0.798, 0.2]} castShadow>
        <boxGeometry args={[0.08, 0.026, 0.13]} />
        <meshStandardMaterial color="#475569" roughness={0.3} />
      </mesh>

      {/* LEGO Coffee Mug with Handle */}
      <group position={[0.68, 0.78, 0.22]}>
        <mesh position={[0, 0.07, 0]} castShadow>
          <cylinderGeometry args={[0.068, 0.062, 0.14, 12]} />
          <meshStandardMaterial color="#F2CD37" roughness={LEGO_ROUGHNESS} />
        </mesh>
        <mesh position={[0.072, 0.072, 0]} rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[0.036, 0.012, 6, 12, Math.PI]} />
          <meshStandardMaterial color="#F2CD37" roughness={LEGO_ROUGHNESS} />
        </mesh>
      </group>

      {/* Miniature Architectural Desk Lamp */}
      <group position={[-0.76, 0.78, -0.22]}>
        <mesh position={[0, 0.02, 0]}>
          <cylinderGeometry args={[0.09, 0.1, 0.04, 12]} />
          <meshStandardMaterial color="#1E293B" roughness={0.35} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0.22, 0]} rotation={[0.12, 0, -0.18]}>
          <cylinderGeometry args={[0.018, 0.018, 0.42, 8]} />
          <meshStandardMaterial color="#64748B" roughness={0.25} metalness={0.8} />
        </mesh>
        <mesh position={[0.06, 0.42, 0.04]} rotation={[0.35, 0, -0.3]}>
          <coneGeometry args={[0.09, 0.12, 12]} />
          <meshStandardMaterial color={accentColor} roughness={LEGO_ROUGHNESS} />
        </mesh>
      </group>

      {/* Ultrawide Monitor Stand + Base */}
      <mesh position={[-0.04, 0.79, -0.28]}>
        <boxGeometry args={[0.36, 0.025, 0.22]} />
        <meshStandardMaterial color="#334155" roughness={0.3} metalness={0.7} />
      </mesh>
      <mesh position={[-0.04, 0.96, -0.3]} castShadow>
        <boxGeometry args={[0.1, 0.34, 0.08]} />
        <meshStandardMaterial color="#1E293B" roughness={0.3} metalness={0.7} />
      </mesh>
      {/* Monitor Chassis */}
      <mesh position={[-0.04, 1.24, -0.26]} castShadow>
        <boxGeometry args={[1.08, 0.58, 0.055]} />
        <meshStandardMaterial color="#0F172A" roughness={0.32} metalness={0.4} />
      </mesh>
      {/* Monitor Screen with Live Procedural UI */}
      <mesh position={[-0.04, 1.24, -0.228]}>
        <planeGeometry args={[1.0, 0.5]} />
        <meshStandardMaterial
          color="#FFFFFF"
          map={screenTex ?? undefined}
          emissive={monitorActive ? '#FFFFFF' : '#000000'}
          emissiveMap={monitorActive ? (screenTex ?? undefined) : undefined}
          emissiveIntensity={monitorActive ? 0.85 : 0}
          roughness={0.18}
        />
      </mesh>
      {/* Tiny status LED dot under screen */}
      <mesh position={[0.42, 0.965, -0.23]}>
        <boxGeometry args={[0.05, 0.015, 0.01]} />
        <meshBasicMaterial color={monitorActive ? '#34D399' : '#64748B'} />
      </mesh>

      {/* Grounded Rolling Office Chair at z = +0.78 facing -Z */}
      <RollingOfficeChair position={[0, 0, 0.78]} accentColor={accentColor} />
    </group>
  );
}

/**
 * Conference Round Table with grounded pedestal, central speakerphone hub, tabletop notebooks,
 * and 4 grounded LEGO conference chairs facing inward.
 */
export function LegoRoundTable({
  position,
  color,
}: {
  position: [number, number, number];
  color: string;
}) {
  return (
    <group position={position}>
      {/* Tabletop (y=0.68..0.80) */}
      <mesh position={[0, 0.74, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[1.55, 1.52, 0.12, 28]} />
        <meshStandardMaterial color="#F8FAFC" roughness={0.28} metalness={0.04} />
      </mesh>
      {/* Colored Edge Trim Ring */}
      <mesh position={[0, 0.74, 0]}>
        <cylinderGeometry args={[1.57, 1.57, 0.06, 28, 1, true]} />
        <meshStandardMaterial color={color} roughness={LEGO_ROUGHNESS} side={THREE.DoubleSide} />
      </mesh>
      {/* Center Conference Speakerphone Hub */}
      <mesh position={[0, 0.82, 0]} castShadow>
        <cylinderGeometry args={[0.38, 0.42, 0.045, 20]} />
        <meshStandardMaterial color="#1E293B" roughness={0.35} metalness={0.5} />
      </mesh>
      <mesh position={[0, 0.848, 0]}>
        <cylinderGeometry args={[0.16, 0.16, 0.015, 16]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={0.45}
          roughness={0.2}
        />
      </mesh>
      {/* Grounded Tapered Pedestal Base (y = 0..0.68) */}
      <mesh position={[0, 0.34, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.28, 0.46, 0.68, 20]} />
        <meshStandardMaterial color="#334155" roughness={0.32} metalness={0.55} />
      </mesh>
      <mesh position={[0, 0.025, 0]} receiveShadow>
        <cylinderGeometry args={[0.72, 0.76, 0.05, 24]} />
        <meshStandardMaterial color="#1E293B" roughness={0.4} metalness={0.6} />
      </mesh>

      {/* 4 Grounded Conference Chairs + Tabletop Laptops facing inward */}
      {[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((angle, idx) => {
        const cx = Math.cos(angle) * 2.05;
        const cz = Math.sin(angle) * 2.05;
        // Backrest faces outward along +angle, seat faces inward toward table center
        const chairRotY = Math.atan2(cx, cz);
        const lx = Math.cos(angle) * 1.05;
        const lz = Math.sin(angle) * 1.05;
        return (
          <group key={idx}>
            <RollingOfficeChair
              position={[cx, 0, cz]}
              accentColor={color}
              rotationY={chairRotY}
            />
            {/* Miniature closed tablet/notebook on the table for each seat */}
            <mesh
              position={[lx, 0.815, lz]}
              rotation={[0, chairRotY, 0]}
              castShadow
            >
              <boxGeometry args={[0.38, 0.025, 0.26]} />
              <meshStandardMaterial color="#334155" roughness={0.35} metalness={0.4} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/**
 * Detailed LEGO Cafeteria with brick bar counter, espresso machine, glass pastry display,
 * colorful pastries, bistro coffee table, and bar stools.
 */
export function LegoCafeteria({
  position,
}: {
  position: [number, number, number];
}) {
  return (
    <group position={position}>
      {/* Main LEGO Brick Counter */}
      <LegoBrick
        position={[0, 0.46, -0.8]}
        size={[4.4, 0.92, 1.04]}
        color="#EA580C"
        studs={false}
      />
      {/* White Marble-like Countertop Overhang */}
      <mesh position={[0, 0.95, -0.78]} castShadow receiveShadow>
        <boxGeometry args={[4.52, 0.07, 1.16]} />
        <meshStandardMaterial color="#F8FAFC" roughness={0.22} metalness={0.05} />
      </mesh>
      {/* Front LEGO accent stripe */}
      <mesh position={[0, 0.54, -0.27]}>
        <boxGeometry args={[4.42, 0.14, 0.04]} />
        <meshStandardMaterial color="#F2CD37" roughness={LEGO_ROUGHNESS} />
      </mesh>

      {/* Commercial Espresso Machine */}
      <group position={[-1.15, 0.985, -0.82]}>
        <mesh position={[0, 0.28, 0]} castShadow>
          <boxGeometry args={[0.82, 0.56, 0.52]} />
          <meshStandardMaterial color="#DC2626" roughness={0.22} metalness={0.18} />
        </mesh>
        {/* Brushed chrome drip tray & brew head */}
        <mesh position={[0, 0.04, 0.12]}>
          <boxGeometry args={[0.74, 0.08, 0.36]} />
          <meshStandardMaterial color="#CBD5E1" roughness={0.2} metalness={0.85} />
        </mesh>
        <mesh position={[0, 0.36, 0.28]}>
          <boxGeometry args={[0.56, 0.14, 0.1]} />
          <meshStandardMaterial color="#94A3B8" roughness={0.2} metalness={0.85} />
        </mesh>
        {/* Two espresso cups */}
        {[-0.14, 0.14].map((mx, i) => (
          <mesh key={i} position={[mx, 0.13, 0.22]} castShadow>
            <cylinderGeometry args={[0.045, 0.04, 0.09, 10]} />
            <meshStandardMaterial color="#FFFFFF" roughness={0.2} />
          </mesh>
        ))}
      </group>

      {/* Glass Pastry Display Case with colorful LEGO pastries */}
      <group position={[1.05, 0.985, -0.8]}>
        <mesh position={[0, 0.03, 0]}>
          <boxGeometry args={[0.96, 0.06, 0.54]} />
          <meshStandardMaterial color="#1E293B" roughness={0.4} />
        </mesh>
        {/* Colorful pastries inside */}
        {[
          [-0.24, '#F59E0B'],
          [0, '#EC4899'],
          [0.24, '#D97706'],
        ].map(([px, col], idx) => (
          <mesh key={idx} position={[px as number, 0.12, 0]} castShadow>
            <cylinderGeometry args={[0.09, 0.1, 0.11, 10]} />
            <meshStandardMaterial color={col as string} roughness={0.45} />
          </mesh>
        ))}
        {/* Glass cover */}
        <mesh position={[0, 0.24, 0]} renderOrder={2}>
          <boxGeometry args={[0.94, 0.4, 0.52]} />
          <meshPhysicalMaterial
            color="#E0F2FE"
            transparent
            opacity={0.3}
            roughness={0.08}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* Bistro Coffee Table grounded at y=0 */}
      <group position={[0, 0, 1.38]}>
        <mesh position={[0, 0.58, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.82, 0.8, 0.09, 22]} />
          <meshStandardMaterial color="#F2CD37" roughness={LEGO_ROUGHNESS} />
        </mesh>
        <mesh position={[0, 0.29, 0]} castShadow>
          <cylinderGeometry args={[0.14, 0.22, 0.56, 14]} />
          <meshStandardMaterial color="#334155" roughness={0.3} metalness={0.65} />
        </mesh>
        <mesh position={[0, 0.02, 0]}>
          <cylinderGeometry args={[0.42, 0.45, 0.04, 16]} />
          <meshStandardMaterial color="#1E293B" roughness={0.35} metalness={0.6} />
        </mesh>
        {/* Two coffee mugs on table */}
        <mesh position={[-0.26, 0.69, 0.1]} castShadow>
          <cylinderGeometry args={[0.06, 0.055, 0.13, 10]} />
          <meshStandardMaterial color="#FFFFFF" roughness={0.22} />
        </mesh>
        <mesh position={[0.24, 0.69, -0.14]} castShadow>
          <cylinderGeometry args={[0.06, 0.055, 0.13, 10]} />
          <meshStandardMaterial color="#38BDF8" roughness={0.22} />
        </mesh>
      </group>
    </group>
  );
}
