'use client';

import * as THREE from 'three';

let cachedSoftwareGl: boolean | null = null;

/**
 * Detects software WebGL renderers (SwiftShader, llvmpipe, WARP) using the GPU string.
 * Never alters scene objects or layout — only rendering budgets (shadows, DPR, frame pacing).
 */
export function detectSoftwareWebGL(): boolean {
  if (cachedSoftwareGl !== null) return cachedSoftwareGl;
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return cachedSoftwareGl;
  } catch {
    cachedSoftwareGl = false;
    return false;
  }
}

// ============================================================================
// Shared Procedural Geometries (created once, zero re-allocation across 12+ figs)
// ============================================================================

let sharedTorsoGeo: THREE.ExtrudeGeometry | null = null;
let sharedClawGeo: THREE.TorusGeometry | null = null;
let sharedStudGeo: THREE.CylinderGeometry | null = null;

/**
 * Iconic tapered trapezoidal LEGO minifigure torso with soft beveled edges.
 * Centered horizontally around X=0, bottom at Y=0, top at Y=0.46.
 */
export function getSharedTorsoGeometry(): THREE.ExtrudeGeometry {
  if (sharedTorsoGeo) return sharedTorsoGeo;
  const shape = new THREE.Shape();
  // Bottom width = 0.46 (-0.23..0.23), shoulder width = 0.38 (-0.19..0.19), height = 0.44
  shape.moveTo(-0.225, 0);
  shape.lineTo(0.225, 0);
  shape.lineTo(0.185, 0.44);
  shape.lineTo(-0.185, 0.44);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.21,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.024,
    bevelThickness: 0.024,
  });
  // Center along Z so front face is at +Z (~0.129) and back face at -Z
  geo.translate(0, 0, -0.105);
  geo.computeVertexNormals();
  sharedTorsoGeo = geo;
  return geo;
}

/**
 * Iconic C-shaped LEGO minifigure claw hand.
 */
export function getSharedClawGeometry(): THREE.TorusGeometry {
  if (sharedClawGeo) return sharedClawGeo;
  sharedClawGeo = new THREE.TorusGeometry(0.056, 0.021, 8, 16, Math.PI * 1.48);
  return sharedClawGeo;
}

/**
 * Shared LEGO stud cylinder for instanced stud rows.
 */
export function getSharedStudGeometry(): THREE.CylinderGeometry {
  if (sharedStudGeo) return sharedStudGeo;
  sharedStudGeo = new THREE.CylinderGeometry(0.145, 0.15, 0.11, 14);
  return sharedStudGeo;
}

// ============================================================================
// Procedural Canvas Textures (cached by key, SRGBColorSpace for color maps)
// ============================================================================

const textureCache = new Map<string, THREE.CanvasTexture>();

function makeCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

/**
 * Soft radial gradient disc for grounded contact shadows under minifigs & props.
 */
export function getContactShadowTexture(): THREE.CanvasTexture | null {
  const key = 'contact_shadow_radial';
  const existing = textureCache.get(key);
  if (existing) return existing;

  const canvas = makeCanvas(128, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(10, 15, 28, 0.56)');
  grad.addColorStop(0.55, 'rgba(10, 15, 28, 0.26)');
  grad.addColorStop(1, 'rgba(10, 15, 28, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(key, tex);
  return tex;
}

/**
 * Tileable LEGO baseplate stud grid (color + grayscale bump map) for tactile ABS floor detail
 * without thousands of individual stud draw calls.
 */
export function getLegoBaseplateTextures(
  baseHex: string,
  repeatX: number,
  repeatY: number,
  isMatteTile = false,
): { map: THREE.CanvasTexture | null; bumpMap: THREE.CanvasTexture | null } {
  const mapKey = `plate_color_${baseHex}_${repeatX.toFixed(1)}_${repeatY.toFixed(1)}_${isMatteTile ? 'tile' : 'stud'}`;
  const bumpKey = `plate_bump_${repeatX.toFixed(1)}_${repeatY.toFixed(1)}_${isMatteTile ? 'tile' : 'stud'}`;

  let colorTex = textureCache.get(mapKey) ?? null;
  let bumpTex = textureCache.get(bumpKey) ?? null;

  if (!colorTex) {
    const canvas = makeCanvas(128, 128);
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = baseHex;
        ctx.fillRect(0, 0, 128, 128);

        // Subtle LEGO tile seam
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, 126, 126);

        if (!isMatteTile) {
          // 2x2 subtle LEGO studs per tile cell
          const centers = [
            [32, 32],
            [96, 32],
            [32, 96],
            [96, 96],
          ] as const;
          for (const [cx, cy] of centers) {
            // Soft outer ring shadow
            ctx.beginPath();
            ctx.arc(cx + 2, cy + 2, 18, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
            ctx.fill();

            // Stud body
            ctx.beginPath();
            ctx.arc(cx, cy, 17, 0, Math.PI * 2);
            ctx.fillStyle = baseHex;
            ctx.fill();

            // Top-left rim highlight
            ctx.beginPath();
            ctx.arc(cx, cy, 16, Math.PI * 0.95, Math.PI * 1.75);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
            ctx.lineWidth = 2.5;
            ctx.stroke();

            // Subtle inner bevel ring
            ctx.beginPath();
            ctx.arc(cx, cy, 11, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
        } else {
          // Smooth architectural tile sheen highlight
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
          ctx.lineWidth = 2;
          ctx.strokeRect(3, 3, 122, 122);
        }

        colorTex = new THREE.CanvasTexture(canvas);
        colorTex.colorSpace = THREE.SRGBColorSpace;
        colorTex.wrapS = THREE.RepeatWrapping;
        colorTex.wrapT = THREE.RepeatWrapping;
        colorTex.repeat.set(repeatX, repeatY);
        colorTex.anisotropy = 8;
        textureCache.set(mapKey, colorTex);
      }
    }
  }

  if (!bumpTex) {
    const canvas = makeCanvas(128, 128);
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#707070';
        ctx.fillRect(0, 0, 128, 128);

        // Tile seam groove
        ctx.strokeStyle = '#383838';
        ctx.lineWidth = 3;
        ctx.strokeRect(1.5, 1.5, 125, 125);

        if (!isMatteTile) {
          const centers = [
            [32, 32],
            [96, 32],
            [32, 96],
            [96, 96],
          ] as const;
          for (const [cx, cy] of centers) {
            const g = ctx.createRadialGradient(cx, cy, 12, cx, cy, 19);
            g.addColorStop(0, '#E8E8E8');
            g.addColorStop(0.85, '#CCCCCC');
            g.addColorStop(1, '#686868');
            ctx.beginPath();
            ctx.arc(cx, cy, 19, 0, Math.PI * 2);
            ctx.fillStyle = g;
            ctx.fill();
          }
        }

        bumpTex = new THREE.CanvasTexture(canvas);
        bumpTex.wrapS = THREE.RepeatWrapping;
        bumpTex.wrapT = THREE.RepeatWrapping;
        bumpTex.repeat.set(repeatX, repeatY);
        bumpTex.anisotropy = 8;
        textureCache.set(bumpKey, bumpTex);
      }
    }
  }

  return { map: colorTex, bumpMap: bumpTex };
}

export type FaceExpression = 'neutral' | 'focused' | 'talking' | 'happy' | 'error';

/**
 * Expressive LEGO minifigure face wrapped cleanly on the front of the head cylinder.
 */
export function getMinifigFaceTexture(
  headHex: string,
  expression: FaceExpression,
): THREE.CanvasTexture | null {
  const key = `face_${headHex}_${expression}`;
  const existing = textureCache.get(key);
  if (existing) return existing;

  const canvas = makeCanvas(256, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Fill yellow LEGO plastic base
  ctx.fillStyle = headHex;
  ctx.fillRect(0, 0, 256, 128);

  // Cylinder UV u=0.5 maps to +Z (front of head) in Three.js CylinderGeometry
  const cx = 128;
  const eyeY = 56;
  const eyeOffset = 20;

  // Subtle rosy cheeks for warmth
  ctx.fillStyle = 'rgba(239, 108, 66, 0.16)';
  ctx.beginPath();
  ctx.ellipse(cx - 32, 74, 8, 5, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + 32, 74, 8, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyebrows
  ctx.strokeStyle = '#1E1B18';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  if (expression === 'error') {
    // Worried angled brows
    ctx.beginPath();
    ctx.moveTo(cx - eyeOffset - 8, eyeY - 12);
    ctx.lineTo(cx - eyeOffset + 6, eyeY - 18);
    ctx.moveTo(cx + eyeOffset + 8, eyeY - 12);
    ctx.lineTo(cx + eyeOffset - 6, eyeY - 18);
    ctx.stroke();
  } else if (expression === 'focused') {
    // Determined slight furrow
    ctx.beginPath();
    ctx.moveTo(cx - eyeOffset - 8, eyeY - 16);
    ctx.lineTo(cx - eyeOffset + 7, eyeY - 13);
    ctx.moveTo(cx + eyeOffset + 8, eyeY - 16);
    ctx.lineTo(cx + eyeOffset - 7, eyeY - 13);
    ctx.stroke();
  } else {
    // Classic friendly arched brows
    ctx.beginPath();
    ctx.arc(cx - eyeOffset, eyeY - 8, 10, Math.PI * 1.15, Math.PI * 1.82);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + eyeOffset, eyeY - 8, 10, Math.PI * 1.18, Math.PI * 1.85);
    ctx.stroke();
  }

  // Glossy LEGO eyes with crisp white glint dots
  for (const ex of [cx - eyeOffset, cx + eyeOffset]) {
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, 6.2, expression === 'happy' ? 5.2 : 6.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Specular eye glint
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ex - 2, eyeY - 2.3, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mouth expression
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  if (expression === 'happy') {
    // Wide cheerful open LEGO grin
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(cx, 74, 16, 0.08 * Math.PI, 0.92 * Math.PI);
    ctx.closePath();
    ctx.fill();
    // White top teeth bar
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(cx - 12, 76, 24, 5);
  } else if (expression === 'talking') {
    // Animated open speaking mouth
    ctx.fillStyle = '#1E1B18';
    ctx.beginPath();
    ctx.ellipse(cx, 82, 11, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#E11D48';
    ctx.beginPath();
    ctx.ellipse(cx, 86, 6, 3, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (expression === 'error') {
    // Wavy concerned mouth
    ctx.beginPath();
    ctx.arc(cx, 91, 12, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();
  } else if (expression === 'focused') {
    // Slight confident smirk
    ctx.beginPath();
    ctx.moveTo(cx - 11, 82);
    ctx.quadraticCurveTo(cx + 2, 86, cx + 13, 79);
    ctx.stroke();
  } else {
    // Iconic classic LEGO smile
    ctx.beginPath();
    ctx.arc(cx, 72, 15, 0.16 * Math.PI, 0.84 * Math.PI);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  textureCache.set(key, tex);
  return tex;
}

/**
 * Crisp desktop monitor display texture (active code/dashboard UI vs sleek standby screen).
 */
export function getMonitorScreenTexture(
  active: boolean,
  accentHex: string,
): THREE.CanvasTexture | null {
  const key = `monitor_${active ? 'on' : 'off'}_${accentHex}`;
  const existing = textureCache.get(key);
  if (existing) return existing;

  const canvas = makeCanvas(256, 144);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (!active) {
    // Sleek dark standby display with subtle diagonal glass reflection
    const grad = ctx.createLinearGradient(0, 0, 256, 144);
    grad.addColorStop(0, '#0F172A');
    grad.addColorStop(0.5, '#1E293B');
    grad.addColorStop(1, '#090E1A');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 144);

    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(140, 0);
    ctx.lineTo(60, 144);
    ctx.lineTo(0, 144);
    ctx.closePath();
    ctx.fill();

    // Tiny standby dot
    ctx.fillStyle = '#475569';
    ctx.fillRect(114, 68, 28, 6);
  } else {
    // Crisp dark IDE / analytics dashboard
    ctx.fillStyle = '#0B1220';
    ctx.fillRect(0, 0, 256, 144);

    // Top bar
    ctx.fillStyle = '#162136';
    ctx.fillRect(0, 0, 256, 18);
    ctx.fillStyle = accentHex;
    ctx.fillRect(8, 6, 36, 6);
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(212, 6, 34, 6);

    // Left sidebar
    ctx.fillStyle = '#111A2E';
    ctx.fillRect(0, 18, 52, 126);
    for (let i = 0; i < 6; i += 1) {
      ctx.fillStyle = i === 1 ? accentHex : '#334155';
      ctx.fillRect(8, 28 + i * 16, 34, 6);
    }

    // Main code/chart lines
    const lineWidths = [110, 148, 86, 162, 124, 96, 140];
    lineWidths.forEach((w, idx) => {
      ctx.fillStyle =
        idx % 3 === 0 ? '#38BDF8' : idx % 3 === 1 ? '#E2E8F0' : '#34D399';
      ctx.fillRect(64 + (idx % 2) * 14, 28 + idx * 14, w, 6);
    });

    // Mini status bar at bottom
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 134, 256, 10);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  textureCache.set(key, tex);
  return tex;
}

export type WallScreenKind = 'ceo_kpi' | 'meeting_a' | 'meeting_b' | 'security';

/**
 * Architectural wall presentation displays for CEO office, meeting rooms, and Security desk.
 */
export function getWallScreenTexture(
  kind: WallScreenKind,
  accentHex: string,
): THREE.CanvasTexture | null {
  const key = `wall_screen_${kind}_${accentHex}`;
  const existing = textureCache.get(key);
  if (existing) return existing;

  const canvas = makeCanvas(512, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Slate dashboard background
  ctx.fillStyle = '#09101D';
  ctx.fillRect(0, 0, 512, 256);

  // Subtle grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 32; x < 512; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 32; y < 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Header strip
  ctx.fillStyle = '#111C30';
  ctx.fillRect(0, 0, 512, 42);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 8, 42);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 18px sans-serif';
  const titles: Record<WallScreenKind, string> = {
    ceo_kpi: 'EXECUTIVE OKR & REVENUE',
    meeting_a: 'SPRINT ROADMAP — ROOM A',
    meeting_b: 'ARCHITECTURE & RELEASE — ROOM B',
    security: 'APPSEC PERIMETER MONITOR',
  };
  ctx.fillText(titles[kind], 22, 27);

  if (kind === 'ceo_kpi') {
    // 3 KPI tiles + ascending bar chart
    const bars = [48, 72, 65, 96, 114, 138, 152];
    bars.forEach((h, i) => {
      ctx.fillStyle = i >= 5 ? '#F59E0B' : '#38BDF8';
      ctx.fillRect(28 + i * 42, 224 - h, 26, h);
    });
    // Right summary cards
    for (let r = 0; r < 3; r += 1) {
      ctx.fillStyle = '#132038';
      ctx.fillRect(344, 60 + r * 58, 144, 46);
      ctx.fillStyle = r === 0 ? '#34D399' : r === 1 ? '#F59E0B' : '#60A5FA';
      ctx.fillRect(354, 72 + r * 58, 56 + r * 14, 10);
      ctx.fillStyle = '#94A3B8';
      ctx.fillRect(354, 89 + r * 58, 96, 6);
    }
  } else if (kind === 'security') {
    // Radar rings + green check rows
    ctx.strokeStyle = '#FE8A18';
    ctx.lineWidth = 2;
    for (const r of [24, 48, 72]) {
      ctx.beginPath();
      ctx.arc(124, 148, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(254, 138, 24, 0.25)';
    ctx.beginPath();
    ctx.moveTo(124, 148);
    ctx.arc(124, 148, 72, -0.7, 0.2);
    ctx.closePath();
    ctx.fill();

    for (let i = 0; i < 4; i += 1) {
      ctx.fillStyle = '#132038';
      ctx.fillRect(236, 66 + i * 42, 248, 30);
      ctx.fillStyle = i === 2 ? '#F59E0B' : '#22C55E';
      ctx.fillRect(248, 76 + i * 42, 12, 12);
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(272, 78 + i * 42, 140 + (i % 2) * 40, 8);
    }
  } else {
    // Kanban / roadmap swimlanes
    const cols = ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B'];
    cols.forEach((colColor, c) => {
      const x = 22 + c * 120;
      ctx.fillStyle = '#132038';
      ctx.fillRect(x, 58, 108, 178);
      ctx.fillStyle = colColor;
      ctx.fillRect(x, 58, 108, 8);
      for (let card = 0; card < 3; card += 1) {
        ctx.fillStyle = '#1E293B';
        ctx.fillRect(x + 8, 78 + card * 48, 92, 36);
        ctx.fillStyle = '#E2E8F0';
        ctx.fillRect(x + 14, 86 + card * 48, 58, 6);
        ctx.fillStyle = '#64748B';
        ctx.fillRect(x + 14, 98 + card * 48, 74, 5);
      }
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  textureCache.set(key, tex);
  return tex;
}
