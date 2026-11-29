/**
 * The retinoscope's-eye view. A dark room, a streak of light sweeping across the patient's face,
 * and inside the big pupil the red-orange reflex doing what the optics say it must.
 *
 * Scene (eye, lids, iris) is painted once per eye/size to an offscreen canvas; every frame we
 * darken it except for the streak, then draw the reflex bands inside the pupil.
 */
import type { Eye, RetinoscopyReflex } from '@core';
import { ANATOMY, DEFAULT_EYE_STATE, drawEye, eyeGeometry, type EyeState } from '@render';
import { clamp, rad, reflexGeo, smooth, wrapPhi, type ReflexGeo } from './optics';

const SKIN = ['#f2cfb4', '#e6b896', '#cf9a72', '#b57a52', '#8a5636', '#5b3824'];

export interface EyeLook {
  skin: number;
  iris: string;
  seed: number;
  /** pupil diameter / iris diameter */
  pupilFrac: number;
  /** which eye (sets the nasal side of the lids); defaults to OD */
  eye?: Eye;
}

export interface ScopeScene {
  t: number;
  /** displayed sweep meridian (clinical deg) */
  phi: number;
  /** streak position along the sweep, in pupil radii (0 = centred) */
  s: number;
  e1: number;
  e2: number;
  axis: number;
  quality: RetinoscopyReflex;
  reduced: boolean;
  /** 0..1 fixation drift / pupil unrest */
  unrest: number;
}

export interface ScopeArt {
  resize(cssPx: number, dpr: number): void;
  setLook(look: EyeLook): void;
  draw(sc: ScopeScene): ReflexGeo;
  /** pupil radius in CSS px */
  pupilCss(): number;
  /** neutral-glow for the DOM ring (0..1) */
  glow(): number;
}

interface Band { e1: number; e2: number; k: number; wob: number }

function bandsFor(q: RetinoscopyReflex, e1: number, e2: number): Band[] {
  switch (q) {
    case 'scissors': return [{ e1: e1 + 0.8, e2: e2 + 0.8, k: 0.85, wob: 0 }, { e1: e1 - 0.8, e2: e2 - 0.8, k: 0.85, wob: 1.3 }];
    case 'irregular': return [{ e1: e1 - 0.9, e2: e2 - 0.9, k: 0.7, wob: 0.4 }, { e1: e1 + 0.25, e2: e2 + 0.25, k: 0.8, wob: 2.1 }, { e1: e1 + 1.1, e2: e2 + 1.1, k: 0.65, wob: 3.3 }];
    case 'absent': return [];
    default: return [{ e1, e2, k: 1, wob: 0 }];
  }
}

type RGB = [number, number, number];
const mixRgb = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as RGB;
function tintFor(skin: number): { core: RGB; mid: RGB; edge: RGB } {
  const t = clamp(skin / 5, 0, 1);
  return {
    core: mixRgb([255, 186, 96], [255, 150, 70], t),
    mid: mixRgb([255, 128, 52], [250, 96, 40], t),
    edge: mixRgb([246, 84, 34], [226, 52, 26], t),
  };
}

export function createScope(canvas: HTMLCanvasElement): ScopeArt {
  const g = canvas.getContext('2d');
  let size = 0;
  let dpr = 1;
  let look: EyeLook = { skin: 2, iris: '#6b4a2e', seed: 1, pupilFrac: 0.5 };
  let scene: HTMLCanvasElement | null = null;
  let haze: HTMLCanvasElement | null = null;
  let Rv = 0;
  let Ri = 0;
  let Rp = 0;
  let glowNow = 0;
  /** fundus glow colours: warmer red with more pigment, paler orange-yellow in lightly pigmented fundi */
  let tint = tintFor(2);

  const makeCanvas = (n: number): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = n;
    c.height = n;
    return c;
  };

  function build(): void {
    if (!g || size < 8) return;
    Rv = size / 2;
    Ri = Rv * 0.8;
    Rp = Ri * clamp(look.pupilFrac, 0.46, 0.62);
    const c = scene && scene.width === size ? scene : makeCanvas(size);
    scene = c;
    const x = c.getContext('2d')!;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, size, size);
    const cx = Rv;
    const cy = Rv;
    const skin = SKIN[look.skin] ?? SKIN[2]!;
    tint = tintFor(look.skin);
    // The shared clinical eye, framed so its cornea fills the scope (iris radius = Ri) and its pupil
    // matches the reflex disc exactly. Painted once at device resolution; the dark room is applied per frame.
    const pxmm = Ri / (ANATOMY.corneaDiameter / 2);
    const W = Math.ceil(pxmm * 34);
    const H = Math.ceil(pxmm * 17.5);
    const st: EyeState = {
      ...DEFAULT_EYE_STATE,
      eye: look.eye ?? 'OD',
      irisColor: look.iris,
      irisSeed: look.seed,
      pupilMm: (2 * Rp) / pxmm,
      pupilShape: 'round',
      gaze: { x: 0, y: 0 },
      lidAperture: 1.08,
      lighting: 'room',
      skinTone: skin,
      redness: 0.06,
      reflex: null,
    };
    const eg = eyeGeometry(W, H, st);
    const k = Ri / eg.irisR;
    const ec = makeCanvas(1);
    ec.width = W;
    ec.height = H;
    const ex = ec.getContext('2d')!;
    drawEye(ex, W, H, st, 0);
    x.fillStyle = '#20140f';
    x.fillRect(0, 0, size, size);
    x.drawImage(ec, cx - eg.ix * k, cy - eg.iy * k, W * k, H * k);
    // the retinoscope's tungsten-halogen light: a faint warm-white cast over whatever it falls on
    x.globalCompositeOperation = 'multiply';
    x.fillStyle = 'rgb(255,247,226)';
    x.fillRect(0, 0, size, size);
    x.globalCompositeOperation = 'source-over';
    // keep the pupil a true dark well whatever the eye painter put there
    const pw = x.createRadialGradient(cx, cy, 0, cx, cy, Rp);
    pw.addColorStop(0, 'rgba(6,3,3,0.9)');
    pw.addColorStop(0.92, 'rgba(6,3,3,0.9)');
    pw.addColorStop(1, 'rgba(6,3,3,0)');
    x.fillStyle = pw;
    x.fillRect(cx - Rp, cy - Rp, Rp * 2, Rp * 2);

    // cataract haze texture (soft blotches), cached with the size
    const h = makeCanvas(Math.max(8, Math.round(Rp * 2)));
    const hx = h.getContext('2d')!;
    const hr = h.width / 2;
    let n = look.seed >>> 0 || 1;
    const rnd = () => ((n = (n * 1664525 + 1013904223) >>> 0) / 4294967296);
    hx.filter = `blur(${Math.round(hr * 0.12)}px)`;
    for (let i = 0; i < 26; i++) {
      const ang = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * hr * 0.9;
      const r = hr * (0.12 + rnd() * 0.3);
      hx.fillStyle = `rgba(${200 + Math.round(rnd() * 40)},${180 + Math.round(rnd() * 40)},${130 + Math.round(rnd() * 40)},${0.1 + rnd() * 0.22})`;
      hx.beginPath();
      hx.arc(hr + Math.cos(ang) * rr, hr + Math.sin(ang) * rr, r, 0, Math.PI * 2);
      hx.fill();
    }
    haze = h;
  }

  function band(
    x: CanvasRenderingContext2D, ctr: { x: number; y: number }, geo: ReflexGeo, s: number, win: number, k: number, hot: number,
  ): void {
    const w = geo.halfWidth;
    const c = s * geo.gain;
    const bright = geo.brightness * win * k;
    if (bright < 0.01) return;
    const x0 = ctr.x + geo.nx * (c - w) * Rp;
    const y0 = ctr.y + geo.ny * (c - w) * Rp;
    const x1 = ctr.x + geo.nx * (c + w) * Rp;
    const y1 = ctr.y + geo.ny * (c + w) * Rp;
    const gr = x.createLinearGradient(x0, y0, x1, y1);
    const a = clamp(bright, 0, 1);
    const [r0, g0, b0] = tint.edge;
    const [r1, g1, b1] = tint.mid;
    const [r2, g2, b2] = tint.core;
    const col = (r: number, gg: number, b: number, al: number) => `rgba(${r},${gg},${b},${al.toFixed(3)})`;
    // a soft, feathered band of fundus glow: bell-shaped across, hottest (and paler) in its centre
    const hotG = Math.round(g2 + 46 * hot);
    const hotB = Math.round(b2 + 40 * hot);
    gr.addColorStop(0, col(r0, g0, b0, 0));
    gr.addColorStop(0.12, col(r0, g0, b0, a * 0.14));
    gr.addColorStop(0.24, col(r0, g0, b0, a * 0.5));
    gr.addColorStop(0.36, col(r1, g1, b1, a * 0.88));
    gr.addColorStop(0.5, col(r2, Math.min(255, hotG), Math.min(255, hotB), a));
    gr.addColorStop(0.64, col(r1, g1, b1, a * 0.88));
    gr.addColorStop(0.76, col(r0, g0, b0, a * 0.5));
    gr.addColorStop(0.88, col(r0, g0, b0, a * 0.14));
    gr.addColorStop(1, col(r0, g0, b0, 0));
    x.fillStyle = gr;
    x.fillRect(ctr.x - Rp * 1.2, ctr.y - Rp * 1.2, Rp * 2.4, Rp * 2.4);
  }

  function fillPupil(x: CanvasRenderingContext2D, ctr: { x: number; y: number }, amount: number, bright: number): void {
    if (amount < 0.01) return;
    const a = clamp(amount * bright, 0, 1);
    const gr = x.createRadialGradient(ctr.x, ctr.y, 0, ctr.x, ctr.y, Rp);
    const [r1, g1, b1] = tint.mid;
    const [r2, g2, b2] = tint.core;
    // at neutrality the whole pupil glows almost evenly, only softly falling off at the margin
    gr.addColorStop(0, `rgba(${r2},${g2 + 34},${b2 + 30},${a.toFixed(3)})`);
    gr.addColorStop(0.6, `rgba(${r2},${g2 + 10},${b2 + 8},${(a * 0.98).toFixed(3)})`);
    gr.addColorStop(1, `rgba(${r1},${g1},${b1},${(a * 0.94).toFixed(3)})`);
    x.fillStyle = gr;
    x.fillRect(ctr.x - Rp, ctr.y - Rp, Rp * 2, Rp * 2);
  }

  return {
    resize(cssPx, ratio) {
      const next = Math.max(8, Math.round(cssPx * ratio));
      dpr = ratio;
      if (next === size && scene) return;
      size = next;
      canvas.width = size;
      canvas.height = size;
      build();
    },
    setLook(l) {
      look = l;
      build();
    },
    pupilCss: () => Rp / dpr,
    glow: () => glowNow,
    draw(sc) {
      const main = reflexGeo(sc.e1, sc.e2, sc.axis, sc.phi);
      if (!g || !scene) return main;
      const t = sc.t;
      const drift = sc.reduced ? 0 : sc.unrest * Rv * 0.006;
      const ox = drift * (Math.sin(t * 0.9) + 0.4 * Math.sin(t * 2.7 + 1));
      const oy = drift * (Math.sin(t * 0.7 + 2) + 0.4 * Math.sin(t * 2.1));
      const ctr = { x: Rv + ox, y: Rv + oy };
      const pr = sc.reduced ? 1 : 1 + 0.012 * sc.unrest * Math.sin(t * 3.1);
      const Rp0 = Rp;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      g.fillStyle = '#000';
      g.fillRect(0, 0, size, size);
      g.save();
      g.beginPath();
      g.arc(Rv, Rv, Rv, 0, Math.PI * 2);
      g.clip();
      g.drawImage(scene, ox, oy);

      // everything outside the streak sinks into the dark room
      g.save();
      g.translate(ctr.x, ctr.y);
      g.rotate(-rad(sc.phi));
      const hw = Rp0 * 0.22;
      const off = sc.s * Rp0;
      const d = g.createLinearGradient(off - hw * 2.6, 0, off + hw * 2.6, 0);
      const dk = (a: number) => `rgba(4,3,6,${a})`;
      d.addColorStop(0, dk(0.8));
      d.addColorStop(0.2, dk(0.8));
      d.addColorStop(0.34, dk(0.5));
      d.addColorStop(0.43, dk(0.08));
      d.addColorStop(0.5, dk(0));
      d.addColorStop(0.57, dk(0.08));
      d.addColorStop(0.66, dk(0.5));
      d.addColorStop(0.8, dk(0.8));
      d.addColorStop(1, dk(0.8));
      g.fillStyle = d;
      g.fillRect(-Rv * 2, -Rv * 2, Rv * 4, Rv * 4);
      // the intercept itself: a soft yellowish-white band of light lying across lids, iris and skin
      g.globalCompositeOperation = 'screen';
      const li = g.createLinearGradient(off - hw * 1.6, 0, off + hw * 1.6, 0);
      li.addColorStop(0, 'rgba(255,238,196,0)');
      li.addColorStop(0.32, 'rgba(255,238,196,0.07)');
      li.addColorStop(0.5, 'rgba(255,242,210,0.16)');
      li.addColorStop(0.68, 'rgba(255,238,196,0.07)');
      li.addColorStop(1, 'rgba(255,238,196,0)');
      g.fillStyle = li;
      g.fillRect(off - hw * 1.6, -Rv * 2, hw * 3.2, Rv * 4);
      g.globalCompositeOperation = 'source-over';
      g.restore();

      // ── the reflex, inside the pupil
      const win = 1 - smooth(0.95, 1.3, Math.abs(sc.s));
      g.save();
      g.beginPath();
      g.arc(ctr.x, ctr.y, Rp0 * pr, 0, Math.PI * 2);
      g.clip();
      g.globalCompositeOperation = 'lighter';
      const q = sc.quality;
      const dull = q === 'dull' ? 0.55 : 1;
      const bands = bandsFor(q, sc.e1, sc.e2);
      const fillCap = q === 'scissors' || q === 'irregular' ? 0.45 : 1;
      let fillAmt = 0;
      bands.forEach((b, i) => {
        const geo = reflexGeo(b.e1, b.e2, sc.axis, sc.phi);
        const wob = b.wob && !sc.reduced ? 0.12 * Math.sin(t * 2.3 + b.wob * 3) : 0;
        const sPos = sc.s + wob;
        const bandGeo = q === 'scissors' ? { ...geo, nx: geo.nx, ny: geo.ny } : geo;
        if (q === 'scissors') {
          // blades open and close: tilt each band a few degrees about the pupil centre
          const tilt = (i === 0 ? 1 : -1) * rad(10 + 9 * Math.sin(sc.s * 1.7));
          const nx = bandGeo.nx * Math.cos(tilt) - bandGeo.ny * Math.sin(tilt);
          const ny = bandGeo.nx * Math.sin(tilt) + bandGeo.ny * Math.cos(tilt);
          bandGeo.nx = nx;
          bandGeo.ny = ny;
        }
        band(g, ctr, bandGeo, sPos, win, b.k * dull * (q === 'normal' ? 1 : 0.9), geo.fill);
        if (i === 0 || q === 'normal') fillAmt = Math.max(fillAmt, geo.fill);
      });
      const fill = fillAmt * win * fillCap;
      if (bands.length) fillPupil(g, ctr, fill, main.brightness * dull);
      glowNow = q === 'absent' ? 0 : main.fill * win;
      if (q === 'absent') {
        const gr = g.createRadialGradient(ctr.x, ctr.y, 0, ctr.x, ctr.y, Rp0);
        gr.addColorStop(0, 'rgba(70,80,110,0.16)');
        gr.addColorStop(1, 'rgba(30,34,54,0.05)');
        g.fillStyle = gr;
        g.fillRect(ctr.x - Rp0, ctr.y - Rp0, Rp0 * 2, Rp0 * 2);
      }
      g.globalCompositeOperation = 'source-over';
      if (q === 'dull' && haze) {
        g.globalAlpha = 0.34;
        g.drawImage(haze, ctr.x - haze.width / 2, ctr.y - haze.height / 2);
        g.globalAlpha = 1;
        const hz = g.createRadialGradient(ctr.x, ctr.y, 0, ctr.x, ctr.y, Rp0);
        hz.addColorStop(0, 'rgba(210,170,120,0.12)');
        hz.addColorStop(1, 'rgba(150,120,80,0.1)');
        g.fillStyle = hz;
        g.fillRect(ctr.x - Rp0, ctr.y - Rp0, Rp0 * 2, Rp0 * 2);
      }
      // a soft inner shadow so the pupil reads as a deep well
      // and the glow falls off toward the pupil margin (less so when the pupil fills at neutrality)
      const wa = 0.6 - 0.25 * fill;
      const well = g.createRadialGradient(ctr.x, ctr.y, Rp0 * 0.45, ctr.x, ctr.y, Rp0 * 1.02);
      well.addColorStop(0, 'rgba(20,4,2,0)');
      well.addColorStop(0.6, `rgba(20,4,2,${(wa * 0.35).toFixed(3)})`);
      well.addColorStop(1, `rgba(20,4,2,${wa.toFixed(3)})`);
      g.fillStyle = well;
      g.fillRect(ctr.x - Rp0, ctr.y - Rp0, Rp0 * 2, Rp0 * 2);
      g.restore();

      // spill of warm light onto the iris when the pupil fills
      if (fill > 0.02 && q !== 'absent') {
        g.globalCompositeOperation = 'lighter';
        const sp = g.createRadialGradient(ctr.x, ctr.y, Rp0 * 0.9, ctr.x, ctr.y, Rp0 * 1.7);
        sp.addColorStop(0, `rgba(255,110,50,${(0.3 * fill * main.brightness * dull).toFixed(3)})`);
        sp.addColorStop(1, 'rgba(255,90,40,0)');
        g.fillStyle = sp;
        g.beginPath();
        g.arc(ctr.x, ctr.y, Rp0 * 1.7, 0, Math.PI * 2);
        g.fill();
        g.globalCompositeOperation = 'source-over';
      }

      // the retinoscope's own glint riding on the cornea
      if (Math.abs(sc.s) < 1.5) {
        const P = rad(wrapPhi(sc.phi));
        const gx = ctr.x + Math.cos(P) * sc.s * Rp0;
        const gy = ctr.y - Math.sin(P) * sc.s * Rp0;
        const gg = g.createRadialGradient(gx, gy, 0, gx, gy, Rp0 * 0.1);
        gg.addColorStop(0, 'rgba(255,252,244,1)');
        gg.addColorStop(0.22, 'rgba(255,250,238,0.85)');
        gg.addColorStop(0.45, 'rgba(255,244,224,0.22)');
        gg.addColorStop(1, 'rgba(255,240,220,0)');
        g.fillStyle = gg;
        g.fillRect(gx - Rp0 * 0.1, gy - Rp0 * 0.1, Rp0 * 0.2, Rp0 * 0.2);
      }

      // aperture vignette
      const vg = g.createRadialGradient(Rv, Rv, Rv * 0.62, Rv, Rv, Rv);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(0.8, 'rgba(0,0,0,0.5)');
      vg.addColorStop(1, 'rgba(0,0,0,0.92)');
      g.fillStyle = vg;
      g.fillRect(0, 0, size, size);
      g.restore();
      return main;
    },
  };
}
