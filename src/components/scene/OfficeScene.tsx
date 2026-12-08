'use client';

import { Canvas } from '@react-three/fiber';
import { Billboard, OrbitControls, RoundedBox, Text } from '@react-three/drei';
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
  LegoGlassWall,
  LegoPlant,
  LegoRoundTable,
  LegoSofa,
  LegoWallScreen,
} from './LegoPrimitives';
import { LegoMinifig } from './LegoMinifig';
import { FounderController } from './FounderController';
import { CeoDirectivePanel } from '../hud/CeoDirectivePanel';

function ZoneLabel({
  position,
  text,
  accent,
}: {
  position: [number, number, number];
  text: string;
  accent?: string;
}) {
  const width = Math.max(2.2, text.length * 0.16 + 0.6);
  return (
    <Billboard position={position} follow>
      <RoundedBox args={[width, 0.46, 0.04]} radius={0.14} smoothness={2}>
        <meshBasicMaterial color="#0F172A" transparent opacity={0.86} />
      </RoundedBox>
      {accent && (
        <mesh position={[0, -0.21, 0.03]}>
          <planeGeometry args={[width - 0.3, 0.05]} />
          <meshBasicMaterial color={accent} />
        </mesh>
      )}
      <Text
        position={[0, 0.02, 0.03]}
        fontSize={0.19}
        color="#F8FAFC"
        anchorX="center"
        anchorY="middle"
      >
        {text.toUpperCase()}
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

  return (
    <div className="relative h-full w-full bg-slate-900">
      <Canvas
        shadows
        camera={{ position: [22, 20, 22], fov: 36, near: 0.1, far: 160 }}
      >
        {/* Bright, modern architectural studio backdrop */}
        <color attach="background" args={['#1A2639']} />
        <fog attach="fog" args={['#1A2639', 48, 110]} />

        {/* Warm, clean daylight studio lighting */}
        <hemisphereLight args={['#F8FAFC', '#64748B', 1.15]} />
        <directionalLight
          position={[16, 28, 16]}
          intensity={1.45}
          color="#FFFBEB"
          castShadow
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
          shadow-camera-left={-22}
          shadow-camera-right={22}
          shadow-camera-top={22}
          shadow-camera-bottom={-22}
        />
        <pointLight position={[0, 6, -8]} intensity={0.65} color="#FEF3C7" />
        <pointLight position={[-10, 6, 4]} intensity={0.45} color="#DBEAFE" />
        <pointLight position={[10, 6, 4]} intensity={0.45} color="#DCFCE7" />

        <OrbitControls
          makeDefault
          enabled={cameraMode === 'orbit'}
          target={[0, 0.6, 0]}
          minDistance={10}
          maxDistance={48}
          maxPolarAngle={Math.PI / 2.15}
        />

        {/* Founder Avatar & 1st / 2nd / 3rd Person Camera Controller */}
        <FounderController />

        {/* ==================== 1-FLOOR DIVIDED LEGO CAMPUS ==================== */}
        <group>
          {/* Main Floor Baseplate (32 x 25) */}
          <LegoBrick
            position={[0, -0.25, 0]}
            size={[32, 0.5, 25]}
            color="#E2E8F0"
          />
          {/* Subtle Central Hallway Runner */}
          <LegoBrick
            position={[0, 0.015, 2.2]}
            size={[4.6, 0.03, 15.6]}
            color="#CBD5E1"
          />

          {/* Outer Perimeter LEGO Walls (North, West, East cutaway) */}
          <LegoBrick
            position={[0, 1.5, -12.3]}
            size={[32, 3.0, 0.45]}
            color="#F1F5F9"
            studs
          />
          <LegoBrick
            position={[-15.8, 1.5, 0]}
            size={[0.45, 3.0, 25]}
            color="#F1F5F9"
            studs
          />
          <LegoBrick
            position={[15.8, 1.5, 0]}
            size={[0.45, 3.0, 25]}
            color="#F1F5F9"
            studs
          />

          {/* ==================== GLASS PARTITION WALLS (DIVIDED ROOMS) ==================== */}
          {/* North Suites front glass wall with 3 wide doorways (x=-10.2, x=0, x=10.2) */}
          <LegoGlassWall position={[-13.4, 0, -5.65]} length={3.4} accentColor="#1E293B" />
          <LegoGlassWall position={[-5.1, 0, -5.65]} length={7.0} accentColor="#1E293B" />
          <LegoGlassWall position={[5.1, 0, -5.65]} length={7.0} accentColor="#1E293B" />
          <LegoGlassWall position={[13.4, 0, -5.65]} length={3.4} accentColor="#1E293B" />
          {/* Side glass walls between Meeting A | CEO Office | Meeting B */}
          <LegoGlassWall position={[-5.0, 0, -8.9]} length={6.4} rotated accentColor="#D01012" />
          <LegoGlassWall position={[5.0, 0, -8.9]} length={6.4} rotated accentColor="#D01012" />
          {/* Half-height glass dividers between Marketing/Engineering & Security/Docs */}
          <LegoGlassWall position={[-10.7, 0, 3.2]} length={8.6} height={1.45} accentColor="#475569" />
          <LegoGlassWall position={[10.7, 0, 3.2]} length={8.6} height={1.45} accentColor="#475569" />

          {/* ==================== DEPARTMENT FLOOR PADS ==================== */}
          {/* Executive / CEO Office (North-Center) */}
          <LegoBrick
            position={[0, 0.03, -8.9]}
            size={[9.4, 0.06, 6.0]}
            color="#B91C1C"
          />
          {/* Meeting Room A (North-West) & B (North-East) */}
          <LegoBrick
            position={[-10.2, 0.03, -8.9]}
            size={[9.8, 0.06, 6.0]}
            color="#1D4ED8"
          />
          <LegoBrick
            position={[10.2, 0.03, -8.9]}
            size={[9.8, 0.06, 6.0]}
            color="#15803D"
          />
          {/* Marketing & Design (West-Center) */}
          <LegoBrick
            position={[-10.4, 0.03, -0.6]}
            size={[9.2, 0.06, 7.0]}
            color={DEPARTMENTS.marketing.legoColorHex}
          />
          {/* Engineering & QA (South-West) */}
          <LegoBrick
            position={[-10.2, 0.03, 7.2]}
            size={[9.6, 0.06, 7.2]}
            color={DEPARTMENTS.engineering.legoColorHex}
          />
          {/* Security (East-Center) */}
          <LegoBrick
            position={[10.4, 0.03, -0.6]}
            size={[9.0, 0.06, 7.0]}
            color={DEPARTMENTS.security.legoColorHex}
          />
          {/* Docs & Ops (South-East) */}
          <LegoBrick
            position={[10.2, 0.03, 7.2]}
            size={[9.4, 0.06, 7.2]}
            color={DEPARTMENTS.docs_ops.legoColorHex}
          />

          {/* ==================== ROOM FURNITURE & DECOR ==================== */}
          {/* Meeting Rooms Round Tables + Wall Presentation Screens */}
          <LegoRoundTable position={[-10.2, 0, -8.6]} color="#2563EB" />
          <LegoWallScreen position={[-10.2, 1.9, -12.0]} accentColor="#60A5FA" />
          <ZoneLabel position={[-10.2, 3.0, -11.5]} text="Sala de Juntas A" accent="#3B82F6" />

          <LegoRoundTable position={[10.2, 0, -8.6]} color="#16A34A" />
          <LegoWallScreen position={[10.2, 1.9, -12.0]} accentColor="#4ADE80" />
          <ZoneLabel position={[10.2, 3.0, -11.5]} text="Sala de Juntas B" accent="#22C55E" />

          {/* CEO Executive Suite Wall Screen + Label */}
          <LegoWallScreen position={[0, 1.9, -12.0]} accentColor="#F59E0B" />
          <ZoneLabel position={[0, 3.0, -11.5]} text="Oficina del CEO" accent="#D01012" />

          {/* Security Wall Monitor */}
          <LegoWallScreen position={[15.5, 1.9, -1.0]} accentColor="#FE8A18" rotated />

          {/* Reception Counter (South-Center) */}
          <LegoBrick
            position={[0, 0.55, 9.6]}
            size={[4.8, 1.1, 1.1]}
            color="#0055BF"
            studs
          />
          <ZoneLabel position={[0, 1.8, 9.6]} text="Recepción" accent="#0055BF" />

          {/* Cafeteria & Cozy Lounge (Central Atrium) */}
          <LegoCafeteria
            position={[ZONE_ANCHORS.cafeteria.x, 0, ZONE_ANCHORS.cafeteria.z]}
          />
          <ZoneLabel position={[0, 2.2, -3.0]} text="Cafetería" accent="#FE8A18" />

          <LegoSofa position={[0, 0, 3.8]} color="#15803D" />
          <ZoneLabel position={[0, 1.5, 3.8]} text="Lounge" accent="#22C55E" />

          {/* Decorative LEGO Potted Plants */}
          <LegoPlant position={[-4.2, 0, -6.3]} />
          <LegoPlant position={[4.2, 0, -6.3]} />
          <LegoPlant position={[-3.4, 0, 9.8]} />
          <LegoPlant position={[3.4, 0, 9.8]} />
          <LegoPlant position={[-14.6, 0, -11.2]} />
          <LegoPlant position={[14.6, 0, -11.2]} />
          <LegoPlant position={[-14.6, 0, 10.8]} />
          <LegoPlant position={[14.6, 0, 10.8]} />

          {/* Department Labels */}
          <ZoneLabel
            position={[-10.4, 2.7, -3.9]}
            text="Marketing y Diseño"
            accent={DEPARTMENTS.marketing.legoColorHex}
          />
          <ZoneLabel
            position={[-10.2, 2.7, 10.9]}
            text="Programación y QA"
            accent={DEPARTMENTS.engineering.legoColorHex}
          />
          <ZoneLabel
            position={[10.4, 2.7, -3.9]}
            text="Seguridad"
            accent={DEPARTMENTS.security.accentColorHex}
          />
          <ZoneLabel
            position={[10.2, 2.7, 10.9]}
            text="Documentación y Ops"
            accent={DEPARTMENTS.docs_ops.legoColorHex}
          />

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
              isSelected={selectedAgentId === profile.id}
              onSelect={selectAgent}
            />
          );
        })}
      </Canvas>

      {/* POV Controls Hint & Proximity Talk Prompt */}
      {cameraMode !== 'orbit' && (
        <div className="pointer-events-none absolute right-3 top-3 z-20 rounded-xl border border-sky-500/40 bg-slate-950/90 px-3 py-2 text-[11px] text-slate-200 shadow-lg backdrop-blur">
          <p className="font-bold text-sky-300">
            Modo{' '}
            {cameraMode === 'first_person'
              ? '1ª Persona'
              : cameraMode === 'second_person'
                ? '2ª Persona'
                : '3ª Persona'}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-400">
            WASD moverse · Shift correr · Arrastra o doble clic para girar con el cursor (ESC suelta) · E hablar
          </p>
        </div>
      )}

      {cameraMode !== 'orbit' && nearbyAgentId && profiles[nearbyAgentId] && (
        <button
          type="button"
          onClick={() => selectAgent(nearbyAgentId)}
          className="fixed bottom-20 left-1/2 z-30 -translate-x-1/2 rounded-full border border-amber-400 bg-slate-950/95 px-4 py-2 text-xs font-extrabold text-amber-300 shadow-2xl hover:bg-amber-400 hover:text-slate-950"
        >
          Presiona [E] o haz clic para hablar con {profiles[nearbyAgentId]!.displayName}
        </button>
      )}

      {/* CEO Command Dock */}
      <CeoDirectivePanel />
    </div>
  );
}
