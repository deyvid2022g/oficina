'use client';

import type { ThreeEvent } from '@react-three/fiber';

const LEGO_ROUGHNESS = 0.3;
const LEGO_METALNESS = 0.06;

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
  const items: Array<[number, number]> = [];
  const offsetX = ((cols - 1) * spacing) / 2;
  const offsetZ = ((rows - 1) * spacing) / 2;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      items.push([c * spacing - offsetX, r * spacing - offsetZ]);
    }
  }

  return (
    <group position={[0, y, 0]}>
      {items.map(([x, z], idx) => (
        <mesh key={idx} position={[x, 0.07, z]} castShadow receiveShadow>
          <cylinderGeometry args={[0.15, 0.15, 0.14, 12]} />
          <meshStandardMaterial
            color={color}
            roughness={LEGO_ROUGHNESS}
            metalness={LEGO_METALNESS}
          />
        </mesh>
      ))}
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
  const cols = Math.max(1, Math.min(24, Math.floor(w / 0.85)));
  const rows = Math.max(1, Math.min(20, Math.floor(d / 0.85)));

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
        <LegoStuds rows={rows} cols={cols} spacing={0.85} y={h / 2} color={color} />
      )}
    </group>
  );
}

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
  const glassH = Math.max(0.6, height - 0.52);

  return (
    <group
      position={position}
      rotation={[0, rotated ? Math.PI / 2 : 0, 0]}
    >
      {/* Solid LEGO Curb Base */}
      <mesh position={[0, 0.2, 0]} castShadow receiveShadow>
        <boxGeometry args={[length, 0.4, 0.26]} />
        <meshStandardMaterial color={accentColor} roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* Frosted Translucent Glass Pane */}
      <mesh position={[0, 0.4 + glassH / 2, 0]}>
        <boxGeometry args={[length - 0.08, glassH, 0.08]} />
        <meshStandardMaterial
          color="#BAE6FD"
          transparent
          opacity={0.28}
          roughness={0.12}
          metalness={0.15}
        />
      </mesh>
      {/* Top Rail */}
      <mesh position={[0, height - 0.06, 0]} castShadow>
        <boxGeometry args={[length, 0.12, 0.24]} />
        <meshStandardMaterial color={accentColor} roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* End Posts */}
      {[-length / 2 + 0.1, length / 2 - 0.1].map((px, i) => (
        <mesh key={i} position={[px, height / 2, 0]} castShadow>
          <boxGeometry args={[0.18, height, 0.26]} />
          <meshStandardMaterial color={accentColor} roughness={LEGO_ROUGHNESS} />
        </mesh>
      ))}
    </group>
  );
}

export function LegoPlant({
  position,
}: {
  position: [number, number, number];
}) {
  return (
    <group position={position}>
      {/* Terracotta LEGO Pot */}
      <mesh position={[0, 0.28, 0]} castShadow>
        <cylinderGeometry args={[0.34, 0.26, 0.56, 12]} />
        <meshStandardMaterial color="#C2410C" roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* Soil */}
      <mesh position={[0, 0.56, 0]}>
        <cylinderGeometry args={[0.3, 0.3, 0.05, 12]} />
        <meshStandardMaterial color="#451A03" roughness={0.8} />
      </mesh>
      {/* Layered LEGO Foliage */}
      <mesh position={[0, 0.85, 0]} castShadow>
        <boxGeometry args={[0.56, 0.42, 0.56]} />
        <meshStandardMaterial color="#15803D" roughness={LEGO_ROUGHNESS} />
      </mesh>
      <mesh position={[0, 1.22, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
        <boxGeometry args={[0.42, 0.36, 0.42]} />
        <meshStandardMaterial color="#22C55E" roughness={LEGO_ROUGHNESS} />
      </mesh>
      <mesh position={[0, 1.48, 0]} castShadow>
        <cylinderGeometry args={[0.14, 0.14, 0.16, 10]} />
        <meshStandardMaterial color="#4ADE80" roughness={LEGO_ROUGHNESS} />
      </mesh>
    </group>
  );
}

export function LegoSofa({
  position,
  color = '#237841',
}: {
  position: [number, number, number];
  color?: string;
}) {
  return (
    <group position={position}>
      {/* Base Seat */}
      <mesh position={[0, 0.32, 0]} castShadow receiveShadow>
        <boxGeometry args={[3.4, 0.42, 1.05]} />
        <meshStandardMaterial color={color} roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* Backrest */}
      <mesh position={[0, 0.72, -0.4]} castShadow>
        <boxGeometry args={[3.4, 0.52, 0.25]} />
        <meshStandardMaterial color={color} roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* Armrests */}
      {[-1.6, 1.6].map((ax, i) => (
        <mesh key={i} position={[ax, 0.56, 0]} castShadow>
          <boxGeometry args={[0.24, 0.48, 1.05]} />
          <meshStandardMaterial color={color} roughness={LEGO_ROUGHNESS} />
        </mesh>
      ))}
      {/* Accent Cushions */}
      {[-0.85, 0.85].map((cx, i) => (
        <mesh key={i} position={[cx, 0.58, -0.18]} rotation={[0.2, 0, 0]} castShadow>
          <boxGeometry args={[0.55, 0.34, 0.16]} />
          <meshStandardMaterial color="#F2CD37" roughness={LEGO_ROUGHNESS} />
        </mesh>
      ))}
    </group>
  );
}

export function LegoWallScreen({
  position,
  accentColor = '#38BDF8',
  rotated = false,
}: {
  position: [number, number, number];
  accentColor?: string;
  rotated?: boolean;
}) {
  return (
    <group position={position} rotation={[0, rotated ? Math.PI / 2 : 0, 0]}>
      <mesh castShadow>
        <boxGeometry args={[2.6, 1.35, 0.1]} />
        <meshStandardMaterial color="#0F172A" roughness={LEGO_ROUGHNESS} />
      </mesh>
      <mesh position={[0, 0, 0.06]}>
        <planeGeometry args={[2.4, 1.15]} />
        <meshStandardMaterial
          color="#0F172A"
          emissive={accentColor}
          emissiveIntensity={0.45}
          roughness={0.2}
        />
      </mesh>
    </group>
  );
}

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
  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onClick();
  };

  return (
    <group position={position} onClick={handleClick}>
      {/* Desk Tabletop */}
      <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.95, 0.14, 1.05]} />
        <meshStandardMaterial
          color="#F8FAFC"
          roughness={LEGO_ROUGHNESS}
          metalness={LEGO_METALNESS}
        />
      </mesh>
      {/* Accent Strip */}
      <mesh position={[0, 0.72, 0.53]} castShadow>
        <boxGeometry args={[1.95, 0.12, 0.05]} />
        <meshStandardMaterial
          color={accentColor}
          roughness={LEGO_ROUGHNESS}
          metalness={LEGO_METALNESS}
        />
      </mesh>
      {/* Keyboard */}
      <mesh position={[0, 0.81, 0.18]} castShadow>
        <boxGeometry args={[0.56, 0.03, 0.2]} />
        <meshStandardMaterial color="#334155" roughness={0.4} />
      </mesh>
      {/* Coffee Mug */}
      <mesh position={[0.68, 0.86, 0.15]} castShadow>
        <cylinderGeometry args={[0.07, 0.07, 0.14, 10]} />
        <meshStandardMaterial color="#F2CD37" roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* Legs */}
      {(
        [
          [-0.84, 0.36, -0.4],
          [0.84, 0.36, -0.4],
          [-0.84, 0.36, 0.4],
          [0.84, 0.36, 0.4],
        ] as const
      ).map(([lx, ly, lz], idx) => (
        <mesh key={idx} position={[lx, ly, lz]} castShadow>
          <boxGeometry args={[0.12, 0.72, 0.12]} />
          <meshStandardMaterial color="#475569" roughness={LEGO_ROUGHNESS} />
        </mesh>
      ))}
      {/* Monitor Stand */}
      <mesh position={[0, 0.94, -0.26]} castShadow>
        <boxGeometry args={[0.14, 0.28, 0.14]} />
        <meshStandardMaterial color="#1E293B" roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* Monitor Frame */}
      <mesh position={[0, 1.24, -0.26]} castShadow>
        <boxGeometry args={[0.96, 0.56, 0.07]} />
        <meshStandardMaterial color="#0F172A" roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* Monitor Glowing Screen */}
      <mesh position={[0, 1.24, -0.22]}>
        <planeGeometry args={[0.84, 0.44]} />
        <meshStandardMaterial
          color={monitorActive ? '#38BDF8' : '#1E293B'}
          emissive={monitorActive ? '#0EA5E9' : '#000000'}
          emissiveIntensity={monitorActive ? 1.5 : 0}
          roughness={0.2}
        />
      </mesh>
      {/* Chair */}
      <mesh position={[0, 0.42, 0.78]} castShadow>
        <boxGeometry args={[0.58, 0.1, 0.54]} />
        <meshStandardMaterial color={accentColor} roughness={LEGO_ROUGHNESS} />
      </mesh>
      <mesh position={[0, 0.74, 1.02]} castShadow>
        <boxGeometry args={[0.58, 0.56, 0.1]} />
        <meshStandardMaterial color={accentColor} roughness={LEGO_ROUGHNESS} />
      </mesh>
    </group>
  );
}

export function LegoRoundTable({
  position,
  color,
}: {
  position: [number, number, number];
  color: string;
}) {
  return (
    <group position={position}>
      {/* Tabletop */}
      <mesh position={[0, 0.76, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[1.55, 1.55, 0.16, 24]} />
        <meshStandardMaterial color="#F8FAFC" roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* Center Accent Ring */}
      <mesh position={[0, 0.85, 0]}>
        <cylinderGeometry args={[0.45, 0.45, 0.03, 18]} />
        <meshStandardMaterial color={color} roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* Pedestal */}
      <mesh position={[0, 0.38, 0]} castShadow>
        <cylinderGeometry args={[0.32, 0.52, 0.76, 16]} />
        <meshStandardMaterial color="#334155" roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* 4 Chairs around table */}
      {[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((angle, idx) => (
        <mesh
          key={idx}
          position={[Math.cos(angle) * 2.05, 0.42, Math.sin(angle) * 2.05]}
          castShadow
        >
          <cylinderGeometry args={[0.34, 0.34, 0.45, 12]} />
          <meshStandardMaterial color={color} roughness={LEGO_ROUGHNESS} />
        </mesh>
      ))}
    </group>
  );
}

export function LegoCafeteria({
  position,
}: {
  position: [number, number, number];
}) {
  return (
    <group position={position}>
      {/* Counter */}
      <LegoBrick
        position={[0, 0.48, -0.8]}
        size={[4.4, 0.96, 1.05]}
        color="#FE8A18"
        studs
      />
      {/* Espresso Machine */}
      <mesh position={[-1.1, 1.28, -0.8]} castShadow>
        <boxGeometry args={[0.75, 0.65, 0.55]} />
        <meshStandardMaterial color="#D01012" roughness={LEGO_ROUGHNESS} />
      </mesh>
      {/* Pastry Display */}
      <mesh position={[1.0, 1.18, -0.8]}>
        <boxGeometry args={[0.9, 0.42, 0.5]} />
        <meshStandardMaterial
          color="#E0F2FE"
          transparent
          opacity={0.45}
          roughness={0.1}
        />
      </mesh>
      {/* Coffee Table */}
      <mesh position={[0, 0.55, 1.4]} castShadow>
        <cylinderGeometry args={[0.88, 0.88, 0.14, 18]} />
        <meshStandardMaterial color="#F2CD37" roughness={LEGO_ROUGHNESS} />
      </mesh>
      <mesh position={[0, 0.27, 1.4]} castShadow>
        <cylinderGeometry args={[0.2, 0.3, 0.54, 12]} />
        <meshStandardMaterial color="#334155" roughness={LEGO_ROUGHNESS} />
      </mesh>
    </group>
  );
}
