#!/usr/bin/env node
// Generates the eleven 96x96 SVG account pictures in public/ui/accounts/:
// ten Desktop Zoo animal portraits recorded directly from drawPet(), plus guest.svg (travel suitcase).

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// ============================================================================
// PORTRAIT CROPS & BACKGROUNDS — adjust scale, x, y, pose, or colours here
// ============================================================================
// Transform applied before drawPet(): translate(x, y) then scale(scale, scale).
// At most one linear sky gradient [topHex, bottomHex] is allowed per picture.

const PORTRAITS = {
  goat: {
    crop: { scale: 2.7, x: 16, y: 136 },
    sky: ['#4da3f0', '#96d4ff'],
    shapes: [
      { d: 'M0 68 Q34 54 68 63 Q84 67 96 61 L96 96 L0 96 Z', fill: '#57bd48' },
      { d: 'M0 79 Q42 69 96 77 L96 96 L0 96 Z', fill: '#3f9e35' },
    ],
  },
  cat: {
    crop: { scale: 4.3, x: 5, y: 135 },
    sky: ['#162554', '#2c488c'],
    shapes: [
      { circle: [75, 23, 14.5], fill: '#ffe36e' },
      { d: 'M0 79 L96 79 L96 96 L0 96 Z', fill: '#111c3f' },
    ],
  },
  dog: {
    crop: { scale: 3.55, x: 1, y: 150 },
    sky: ['#14968f', '#3bc2b6'],
    shapes: [
      { d: 'M0 67 Q48 59 96 66 L96 96 L0 96 Z', fill: '#8ce3c8' },
    ],
  },
  hyrax: {
    crop: { scale: 4.35, x: 25, y: 118 },
    sky: ['#9ed6fa', '#dcf1ff'],
    shapes: [
      { d: 'M0 64 L38 56 L78 61 L96 54 L96 96 L0 96 Z', fill: '#d97a41' },
      { d: 'M0 76 L44 69 L96 77 L96 96 L0 96 Z', fill: '#bd602b' },
    ],
  },
  capybara: {
    crop: { scale: 2.72, x: 3, y: 145 },
    sky: ['#9beaf0', '#5fd4de'],
    shapes: [
      { d: 'M0 60 Q28 56 54 60 Q78 64 96 59 L96 96 L0 96 Z', fill: '#15aeb8' },
      { d: 'M0 61 Q28 57 54 61 Q78 65 96 60', fill: 'none', stroke: '#b8fbff', strokeWidth: 2.6 },
      { d: 'M13 55 C8 47 18 39 12 30 C8 24 15 17 12 11', fill: 'none', stroke: '#ffffff', strokeWidth: 3.2 },
      { d: 'M83 56 C78 48 88 40 82 31 C78 25 85 18 82 12', fill: 'none', stroke: '#ffffff', strokeWidth: 3 },
    ],
  },
  snake: {
    crop: { scale: 4.05, x: 18, y: 138, mode: 'held', phase: 0.38, gaze: -0.35 },
    sky: ['#682878', '#8f439e'],
    shapes: [
      { d: 'M0 0 L42 0 Q34 22 14 31 L0 28 Z', fill: '#471854' },
      { d: 'M96 44 Q72 48 64 68 Q78 74 96 66 Z', fill: '#471854' },
      { d: 'M0 70 Q46 60 96 68 L96 96 L0 96 Z', fill: '#521d61' },
    ],
  },
  bird: {
    crop: { scale: 5.25, x: 26, y: 125 },
    sky: ['#8fc2f2', '#d4ebff'],
    shapes: [
      { circle: [15, 17, 2.8], fill: '#ffffff' },
      { circle: [79, 15, 2.5], fill: '#ffffff' },
      { circle: [84, 38, 3], fill: '#ffffff' },
      { circle: [12, 44, 2.3], fill: '#ffffff' },
      { circle: [54, 11, 2.2], fill: '#ffffff' },
      { d: 'M0 68 Q42 59 96 67 L96 96 L0 96 Z', fill: '#f7fbff' },
    ],
  },
  sloth: {
    crop: { scale: 3.45, x: 39, y: 139 },
    sky: ['#16522d', '#247543'],
    shapes: [
      { d: 'M0 0 L96 0 L96 32 Q74 36 55 22 Q35 36 0 28 Z', fill: '#0e3b1f' },
      { d: 'M0 76 L96 63 L96 76 L0 89 Z', fill: '#6e4527', stroke: '#3b2a22', strokeWidth: 2.5 },
    ],
  },
  rabbit: {
    crop: { scale: 3.42, x: 31, y: 118 },
    sky: ['#ec7ca7', '#ffb8cf'],
    shapes: [
      { d: 'M0 68 Q50 58 96 67 L96 96 L0 96 Z', fill: '#88d439' },
      { d: 'M0 81 Q44 73 96 80 L96 96 L0 96 Z', fill: '#6db827' },
    ],
  },
  tortoise: {
    crop: { scale: 4.05, x: 21, y: 101 },
    sky: ['#ffb84d', '#f7882f'],
    shapes: [
      { circle: [70, 31, 18], fill: '#fff3ad' },
      { d: 'M0 63 Q40 53 96 64 L96 96 L0 96 Z', fill: '#e0601e' },
      { d: 'M0 77 Q52 69 96 78 L96 96 L0 96 Z', fill: '#c44c12' },
    ],
  },
};

const ANIMAL_ORDER = [
  'goat',
  'cat',
  'dog',
  'hyrax',
  'capybara',
  'snake',
  'bird',
  'sloth',
  'rabbit',
  'tortoise',
];

// ============================================================================
// NUMERIC & COLOUR HELPERS
// ============================================================================

function fmt(n) {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
}

function parseColor(raw, alphaMul = 1) {
  const str = String(raw || '#000000').trim();
  const rgba = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/i.exec(str);
  if (rgba) {
    const hex =
      '#' +
      [rgba[1], rgba[2], rgba[3]]
        .map((v) => Number(v).toString(16).padStart(2, '0'))
        .join('');
    return { color: hex, opacity: Number(rgba[4]) * alphaMul };
  }
  return { color: str, opacity: alphaMul };
}

// ============================================================================
// CANVAS 2D -> SVG RECORDING CONTEXT
// ============================================================================

function createRecordingContext(initialScale = 1, initialX = 0, initialY = 0) {
  // Affine matrix [a, b, c, d, e, f]: x' = a*x + c*y + e, y' = b*x + d*y + f
  let state = {
    ctm: [initialScale, 0, 0, initialScale, initialX, initialY],
    clips: [],
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
  };
  const stack = [];

  let pathTokens = [];
  let hasSubpath = false;
  let pathVersion = 0;

  const clipDefs = [];
  const clipByD = new Map();
  const elements = [];

  function mapPt(x, y) {
    const [a, b, c, d, e, f] = state.ctm;
    return [a * x + c * y + e, b * x + d * y + f];
  }

  function scaleFactor() {
    const [a, b, c, d] = state.ctm;
    return Math.sqrt((a * a + b * b + c * c + d * d) / 2);
  }

  function addArcOrEllipse(cx, cy, rx, ry, rotation, startAngle, endAngle, anticlockwise = false) {
    if (rx === 0 || ry === 0) return;
    const cosR = Math.cos(rotation);
    const sinR = Math.sin(rotation);
    const ux0 = rx * cosR;
    const uy0 = rx * sinR;
    const vx0 = -ry * sinR;
    const vy0 = ry * cosR;

    const [a, b, c, d, e, f] = state.ctm;
    const CX = a * cx + c * cy + e;
    const CY = b * cx + d * cy + f;
    const l00 = a * ux0 + c * uy0;
    const l10 = b * ux0 + d * uy0;
    const l01 = a * vx0 + c * vy0;
    const l11 = b * vx0 + d * vy0;

    const E = l00 * l00 + l01 * l01;
    const F = l00 * l10 + l01 * l11;
    const G = l10 * l10 + l11 * l11;
    const diff = (E - G) * 0.5;
    const rad = Math.hypot(diff, F);
    const RX = Math.sqrt(Math.max(0, (E + G) * 0.5 + rad));
    const RY = Math.sqrt(Math.max(0, (E + G) * 0.5 - rad));
    const phiDeg = rad < 1e-9 ? 0 : (0.5 * Math.atan2(2 * F, E - G) * 180) / Math.PI;
    const det = l00 * l11 - l01 * l10;
    const sweep = (anticlockwise ? det < 0 : det >= 0) ? 1 : 0;

    const ptAt = (theta) => {
      const ct = Math.cos(theta);
      const st = Math.sin(theta);
      return [CX + l00 * ct + l01 * st, CY + l10 * ct + l11 * st];
    };

    const TAU = Math.PI * 2;
    let delta;
    if (!anticlockwise) {
      if (endAngle - startAngle >= TAU - 1e-6) {
        delta = TAU;
      } else {
        delta = ((endAngle - startAngle) % TAU + TAU) % TAU;
      }
    } else {
      if (startAngle - endAngle >= TAU - 1e-6) {
        delta = TAU;
      } else {
        delta = ((startAngle - endAngle) % TAU + TAU) % TAU;
      }
    }

    const dir = anticlockwise ? -1 : 1;
    const [sx, sy] = ptAt(startAngle);
    pathTokens.push(`${hasSubpath ? 'L' : 'M'}${fmt(sx)} ${fmt(sy)}`);
    hasSubpath = true;

    if (delta >= TAU - 1e-5) {
      const midAngle = startAngle + dir * Math.PI;
      const [mx, my] = ptAt(midAngle);
      const [ex, ey] = ptAt(startAngle + dir * TAU);
      pathTokens.push(
        `A${fmt(RX)} ${fmt(RY)} ${fmt(phiDeg)} 0 ${sweep} ${fmt(mx)} ${fmt(my)}`,
        `A${fmt(RX)} ${fmt(RY)} ${fmt(phiDeg)} 0 ${sweep} ${fmt(ex)} ${fmt(ey)}`,
      );
    } else if (delta > 1e-6) {
      const [ex, ey] = ptAt(startAngle + dir * delta);
      const largeArc = delta > Math.PI ? 1 : 0;
      pathTokens.push(
        `A${fmt(RX)} ${fmt(RY)} ${fmt(phiDeg)} ${largeArc} ${sweep} ${fmt(ex)} ${fmt(ey)}`,
      );
    }
    pathVersion++;
  }

  const ctx = {
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(v) {
      state.fillStyle = v;
    },
    get strokeStyle() {
      return state.strokeStyle;
    },
    set strokeStyle(v) {
      state.strokeStyle = v;
    },
    get lineWidth() {
      return state.lineWidth;
    },
    set lineWidth(v) {
      state.lineWidth = v;
    },
    get lineCap() {
      return state.lineCap;
    },
    set lineCap(v) {
      state.lineCap = v;
    },
    get lineJoin() {
      return state.lineJoin;
    },
    set lineJoin(v) {
      state.lineJoin = v;
    },
    get globalAlpha() {
      return state.globalAlpha;
    },
    set globalAlpha(v) {
      state.globalAlpha = v;
    },

    save() {
      stack.push({
        ctm: [...state.ctm],
        clips: [...state.clips],
        fillStyle: state.fillStyle,
        strokeStyle: state.strokeStyle,
        lineWidth: state.lineWidth,
        lineCap: state.lineCap,
        lineJoin: state.lineJoin,
        globalAlpha: state.globalAlpha,
      });
    },

    restore() {
      if (stack.length > 0) {
        state = stack.pop();
      }
    },

    translate(tx, ty) {
      const [a, b, c, d, e, f] = state.ctm;
      state.ctm = [a, b, c, d, a * tx + c * ty + e, b * tx + d * ty + f];
    },

    scale(sx, sy) {
      const [a, b, c, d, e, f] = state.ctm;
      state.ctm = [a * sx, b * sx, c * sy, d * sy, e, f];
    },

    rotate(angle) {
      const co = Math.cos(angle);
      const si = Math.sin(angle);
      const [a, b, c, d, e, f] = state.ctm;
      state.ctm = [
        a * co + c * si,
        b * co + d * si,
        -a * si + c * co,
        -b * si + d * co,
        e,
        f,
      ];
    },

    beginPath() {
      pathTokens = [];
      hasSubpath = false;
      pathVersion++;
    },

    moveTo(x, y) {
      const [px, py] = mapPt(x, y);
      pathTokens.push(`M${fmt(px)} ${fmt(py)}`);
      hasSubpath = true;
      pathVersion++;
    },

    lineTo(x, y) {
      const [px, py] = mapPt(x, y);
      pathTokens.push(`${hasSubpath ? 'L' : 'M'}${fmt(px)} ${fmt(py)}`);
      hasSubpath = true;
      pathVersion++;
    },

    quadraticCurveTo(cpx, cpy, x, y) {
      const [qx, qy] = mapPt(cpx, cpy);
      const [px, py] = mapPt(x, y);
      pathTokens.push(`Q${fmt(qx)} ${fmt(qy)} ${fmt(px)} ${fmt(py)}`);
      hasSubpath = true;
      pathVersion++;
    },

    bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) {
      const [x1, y1] = mapPt(cp1x, cp1y);
      const [x2, y2] = mapPt(cp2x, cp2y);
      const [px, py] = mapPt(x, y);
      pathTokens.push(`C${fmt(x1)} ${fmt(y1)} ${fmt(x2)} ${fmt(y2)} ${fmt(px)} ${fmt(py)}`);
      hasSubpath = true;
      pathVersion++;
    },

    arc(x, y, r, startAngle, endAngle, anticlockwise = false) {
      addArcOrEllipse(x, y, r, r, 0, startAngle, endAngle, anticlockwise);
    },

    ellipse(x, y, rx, ry, rotation, startAngle, endAngle, anticlockwise = false) {
      addArcOrEllipse(x, y, rx, ry, rotation, startAngle, endAngle, anticlockwise);
    },

    rect(x, y, w, h) {
      const [x0, y0] = mapPt(x, y);
      const [x1, y1] = mapPt(x + w, y);
      const [x2, y2] = mapPt(x + w, y + h);
      const [x3, y3] = mapPt(x, y + h);
      pathTokens.push(
        `M${fmt(x0)} ${fmt(y0)}L${fmt(x1)} ${fmt(y1)}L${fmt(x2)} ${fmt(y2)}L${fmt(x3)} ${fmt(y3)}Z`,
      );
      hasSubpath = true;
      pathVersion++;
    },

    closePath() {
      if (pathTokens.length > 0) {
        pathTokens.push('Z');
        pathVersion++;
      }
    },

    fillRect(x, y, w, h) {
      const [x0, y0] = mapPt(x, y);
      const [x1, y1] = mapPt(x + w, y);
      const [x2, y2] = mapPt(x + w, y + h);
      const [x3, y3] = mapPt(x, y + h);
      const d = `M${fmt(x0)} ${fmt(y0)}L${fmt(x1)} ${fmt(y1)}L${fmt(x2)} ${fmt(y2)}L${fmt(x3)} ${fmt(y3)}Z`;
      const { color, opacity } = parseColor(state.fillStyle, state.globalAlpha);
      if (opacity <= 0) return;
      elements.push({
        d,
        clips: [...state.clips],
        version: -1,
        fill: color,
        fillOpacity: opacity,
        stroke: null,
      });
    },

    fill() {
      if (pathTokens.length === 0) return;
      const d = pathTokens.join('');
      const { color, opacity } = parseColor(state.fillStyle, state.globalAlpha);
      if (opacity <= 0) return;
      elements.push({
        d,
        clips: [...state.clips],
        version: pathVersion,
        fill: color,
        fillOpacity: opacity,
        stroke: null,
      });
    },

    stroke() {
      if (pathTokens.length === 0) return;
      const d = pathTokens.join('');
      const { color, opacity } = parseColor(state.strokeStyle, state.globalAlpha);
      if (opacity <= 0) return;
      const sw = state.lineWidth * scaleFactor();
      if (sw <= 0) return;

      const prev = elements[elements.length - 1];
      const sameClips =
        prev &&
        prev.clips.length === state.clips.length &&
        prev.clips.every((c, i) => c === state.clips[i]);

      if (
        prev &&
        prev.version === pathVersion &&
        prev.stroke === null &&
        sameClips &&
        prev.fillOpacity === 1 &&
        opacity === 1
      ) {
        prev.stroke = color;
        prev.strokeOpacity = opacity;
        prev.strokeWidth = sw;
        prev.lineCap = state.lineCap;
        prev.lineJoin = state.lineJoin;
        return;
      }

      elements.push({
        d,
        clips: [...state.clips],
        version: pathVersion,
        fill: 'none',
        fillOpacity: 1,
        stroke: color,
        strokeOpacity: opacity,
        strokeWidth: sw,
        lineCap: state.lineCap,
        lineJoin: state.lineJoin,
      });
    },

    clip() {
      if (pathTokens.length === 0) return;
      const d = pathTokens.join('');
      let id = clipByD.get(d);
      if (!id) {
        id = `c${clipDefs.length + 1}`;
        clipByD.set(d, id);
        clipDefs.push({ id, d });
      }
      if (state.clips[state.clips.length - 1] !== id) {
        state.clips.push(id);
      }
    },
  };

  function toSVG(bgConfig) {
    const defs = [];
    if (bgConfig.sky) {
      defs.push(
        `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">` +
          `<stop offset="0" stop-color="${bgConfig.sky[0]}"/>` +
          `<stop offset="1" stop-color="${bgConfig.sky[1]}"/>` +
          `</linearGradient>`,
      );
    }
    for (const c of clipDefs) {
      defs.push(`<clipPath id="${c.id}"><path d="${c.d}"/></clipPath>`);
    }

    const body = [];
    if (bgConfig.sky) {
      body.push(`<rect width="96" height="96" fill="url(#sky)"/>`);
    } else if (bgConfig.fill) {
      body.push(`<rect width="96" height="96" fill="${bgConfig.fill}"/>`);
    }

    for (const s of bgConfig.shapes || []) {
      const strokeAttrs = s.stroke
        ? ` stroke="${s.stroke}" stroke-width="${fmt(s.strokeWidth || 2)}" stroke-linecap="round" stroke-linejoin="round"`
        : '';
      if (s.circle) {
        const [cx, cy, r] = s.circle;
        body.push(`<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" fill="${s.fill}"${strokeAttrs}/>`);
      } else if (s.d) {
        body.push(`<path d="${s.d}" fill="${s.fill}"${strokeAttrs}/>`);
      }
    }

    let openClips = [];
    for (const el of elements) {
      let common = 0;
      while (
        common < openClips.length &&
        common < el.clips.length &&
        openClips[common] === el.clips[common]
      ) {
        common++;
      }
      while (openClips.length > common) {
        body.push('</g>');
        openClips.pop();
      }
      while (openClips.length < el.clips.length) {
        const cid = el.clips[openClips.length];
        body.push(`<g clip-path="url(#${cid})">`);
        openClips.push(cid);
      }

      const attrs = [`d="${el.d}"`, `fill="${el.fill}"`];
      if (el.fill !== 'none' && el.fillOpacity < 1) {
        attrs.push(`fill-opacity="${fmt(el.fillOpacity)}"`);
      }
      if (el.stroke) {
        attrs.push(`stroke="${el.stroke}"`, `stroke-width="${fmt(el.strokeWidth)}"`);
        if (el.strokeOpacity < 1) {
          attrs.push(`stroke-opacity="${fmt(el.strokeOpacity)}"`);
        }
        if (el.lineCap && el.lineCap !== 'butt') {
          attrs.push(`stroke-linecap="${el.lineCap}"`);
        }
        if (el.lineJoin && el.lineJoin !== 'miter') {
          attrs.push(`stroke-linejoin="${el.lineJoin}"`);
        }
      }
      body.push(`<path ${attrs.join(' ')}/>`);
    }
    while (openClips.length > 0) {
      body.push('</g>');
      openClips.pop();
    }

    const defsBlock = defs.length ? `<defs>${defs.join('')}</defs>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">${defsBlock}${body.join('')}</svg>\n`;
  }

  return { ctx, toSVG };
}

// ============================================================================
// GUEST TRAVEL SUITCASE SVG (hand-authored in matching 3 px #3b2a22 ink style)
// ============================================================================

function buildGuestSuitcaseSVG() {
  const INK = '#3b2a22';
  const parts = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">',
    '<defs>',
    '<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">',
    '<stop offset="0" stop-color="#9cc8f4"/>',
    '<stop offset="1" stop-color="#3f74c4"/>',
    '</linearGradient>',
    '<clipPath id="stHill"><circle cx="58" cy="46.5" r="9.2"/></clipPath>',
    '</defs>',
    '<rect width="96" height="96" fill="url(#sky)"/>',
    '<ellipse cx="50" cy="86" rx="37" ry="4.5" fill="#2c589e" fill-opacity="0.55"/>',

    '<g transform="rotate(-5 48 53)">',
    // Arched leather handle with sky showing cleanly through the grip
    `<path d="M35 25 L35 15.5 C35 10.5 39.5 8 48 8 C56.5 8 61 10.5 61 15.5 L61 25 L55 25 L55 16.2 C55 14 52.5 13 48 13 C43.5 13 41 14 41 16.2 L41 25 Z" fill="#7a4322" stroke="${INK}" stroke-width="2.9" stroke-linejoin="round"/>`,
    `<rect x="32.5" y="21.5" width="8" height="4.8" rx="1.5" fill="#ebb948" stroke="${INK}" stroke-width="2.2"/>`,
    `<rect x="55.5" y="21.5" width="8" height="4.8" rx="1.5" fill="#ebb948" stroke="${INK}" stroke-width="2.2"/>`,

    // Main leather suitcase body + lid seam
    `<rect x="9.5" y="24.5" width="77" height="58" rx="8.5" fill="#ab6435" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`,
    '<path d="M13 33 L83 33" fill="none" stroke="#c9804d" stroke-width="2.2" stroke-linecap="round"/>',
    '<path d="M13 76.5 L83 76.5" fill="none" stroke="#854922" stroke-width="3" stroke-linecap="round"/>',

    // Two vertical leather straps + brass buckles
    `<rect x="18.5" y="24.5" width="7" height="58" fill="#733d1d" stroke="${INK}" stroke-width="2.5"/>`,
    `<rect x="70.5" y="24.5" width="7" height="58" fill="#733d1d" stroke="${INK}" stroke-width="2.5"/>`,
    `<rect x="16.8" y="37.5" width="10.4" height="8" rx="1.8" fill="#f2c44e" stroke="${INK}" stroke-width="2.1"/>`,
    `<rect x="68.8" y="37.5" width="10.4" height="8" rx="1.8" fill="#f2c44e" stroke="${INK}" stroke-width="2.1"/>`,

    // Sticker 1: green rounded badge without letters
    '<g transform="rotate(9 38 45)">',
    `<rect x="28.5" y="38.5" width="18.5" height="12.5" rx="6" fill="#46b856" stroke="${INK}" stroke-width="2.1"/>`,
    '<circle cx="34.5" cy="44.8" r="2.4" fill="#dff7dc"/>',
    '<path d="M39.5 44.8 L43.8 44.8" fill="none" stroke="#dff7dc" stroke-width="2.4" stroke-linecap="round"/>',
    '</g>',

    // Sticker 2: round postcard with a hill and a sun
    `<circle cx="58" cy="46.5" r="10" fill="#fff7e2" stroke="${INK}" stroke-width="2.1"/>`,
    '<g clip-path="url(#stHill)">',
    '<circle cx="58" cy="46.5" r="9.2" fill="#8ad2ff"/>',
    '<circle cx="61.2" cy="42.8" r="3.2" fill="#ffd43b"/>',
    '<path d="M47 51.5 Q54.5 44.8 62.5 49 Q65.5 50.8 69 48.5 L69 57 L47 57 Z" fill="#49a844"/>',
    '</g>',
    `<circle cx="58" cy="46.5" r="9.2" fill="none" stroke="${INK}" stroke-width="1.7"/>`,

    // Sticker 3: cheerful small star sticker
    `<path d="M44.5 58.5 L47 63.5 L52.5 64.3 L48.5 68.1 L49.5 73.6 L44.5 71 L39.5 73.6 L40.5 68.1 L36.5 64.3 L42 63.5 Z" fill="#ffd43b" stroke="${INK}" stroke-width="2.1" stroke-linejoin="round"/>`,
    '</g>',
    '</svg>\n',
  ];
  return parts.join('');
}

// ============================================================================
// BUNDLE draw.ts WITH ESBUILD & WRITE ALL 11 SVGS
// ============================================================================

async function loadEsbuild(projectRoot) {
  try {
    const mod = await import('esbuild');
    return mod.default ?? mod;
  } catch {
    const req = createRequire(path.join(projectRoot, 'package.json'));
    const vitePath = req.resolve('vite');
    const viteReq = createRequire(vitePath);
    return viteReq('esbuild');
  }
}

async function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, '..');
  const drawEntry = path.join(root, 'src', 'os', 'games', 'goat', 'draw.ts');
  const outDir = path.join(root, 'public', 'ui', 'accounts');

  const esbuild = await loadEsbuild(root);
  const bundled = await esbuild.build({
    entryPoints: [drawEntry],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'es2020',
  });

  const code = bundled.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  const { drawPet } = await import(dataUrl);

  fs.mkdirSync(outDir, { recursive: true });

  for (const kind of ANIMAL_ORDER) {
    const cfg = PORTRAITS[kind];
    const { scale, x, y, mode = 'stand', phase = 0, gaze = 0 } = cfg.crop;
    const rec = createRecordingContext(scale, x, y);
    drawPet(rec.ctx, kind, {
      mode,
      phase,
      shut: false,
      gaze,
    });
    const svg = rec.toSVG(cfg);
    fs.writeFileSync(path.join(outDir, `${kind}.svg`), svg, 'utf8');
  }

  fs.writeFileSync(path.join(outDir, 'guest.svg'), buildGuestSuitcaseSVG(), 'utf8');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
