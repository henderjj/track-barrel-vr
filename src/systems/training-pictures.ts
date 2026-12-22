/**
 * The training path's pictures (docs/training.md "The training board"): a
 * Touch controller seen from above with the buttons a step uses lit and the
 * hand's movement drawn as an arrow, or a head looking, a call or an eye for
 * watching. Drawn on a 2D canvas, the crew board's training layout's and the
 * step's tag's, only when the step changes.
 *
 * John's ask (21 December 2026): every tutorial should show "what controls
 * to use (both in the tank and on the controller)". The pictures are the
 * controller half; the words under them and the tank's control are drawn by
 * their callers.
 */

import type { Pad, PadMove, StepPad } from '../sim/training.js';

/** The colours a picture is drawn in: the controller's body and edge, the lit buttons, the arrows, and the labels. */
export interface PictureInk {
  body: string;
  edge: string;
  lit: string;
  arrow: string;
  label: string;
}

/** On the crew board's paper. */
export const PAPER_INK: PictureInk = { body: '#3a3a3a', edge: '#1a1a1a', lit: '#f0a000', arrow: '#b0261b', label: '#1a2a55' };
/** On the tag's dark card. */
export const TAG_INK: PictureInk = { body: '#5a5a5a', edge: '#d8d0bc', lit: '#ffb020', arrow: '#ff7050', label: '#fff4d8' };

const PAD_NAMES: Readonly<Record<Pad, string>> = {
  trigger: 'TRIGGER',
  grip: 'GRIP',
  stick: 'STICK',
  a: 'A',
  b: 'B',
  x: 'X',
  y: 'Y',
};

/**
 * Draw `pad`'s picture in the box (x, y, w, h). A controller step draws the
 * hand's controller (both, side by side, for `both`); a fingertip, the
 * controller with a pointing finger; the head, an eye; a call, a speech
 * bubble beside the left controller's Y; watching, an eye.
 */
export function drawPad(ctx: CanvasRenderingContext2D, p: StepPad, x: number, y: number, w: number, h: number, ink: PictureInk): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (p.use === 'head' || p.use === 'watch') {
    drawEye(ctx, x + w / 2, y + h * 0.45, Math.min(w, h) * 0.32, ink, p.move === 'lean');
  } else if (p.use === 'voice') {
    const s = Math.min(w / 250, h / 200);
    drawController(ctx, 'left', ['y'], undefined, x + w * 0.3, y + h * 0.5 + 8 * s, s, ink, false, true);
    drawBubble(ctx, x + w * 0.74, y + h * 0.36, s, ink);
  } else if (p.hand === 'both') {
    const s = Math.min(w / 260, h / 210);
    drawController(ctx, 'left', p.pads, p.move, x + w * 0.27, y + h * 0.5 + 8 * s, s, ink, false, false);
    drawController(ctx, 'right', p.pads, p.move, x + w * 0.73, y + h * 0.5 + 8 * s, s, ink, false, false);
    // One caption for both: the buttons lit on each.
    if (p.pads.length > 0) {
      ctx.fillStyle = ink.label;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(Math.max(13, 17 * s))}px sans-serif`;
      ctx.fillText(p.pads.map((k) => PAD_NAMES[k]).join(' + '), x + w / 2, y + h * 0.5 - 92 * s, w);
    }
  } else {
    const s = Math.min(w / 190, h / 200);
    const side = p.hand === 'left' ? 'left' : 'right';
    drawController(ctx, side, p.pads, p.move, x + w / 2, y + h * 0.5 + 8 * s, s, ink, p.use === 'finger', true);
  }
  ctx.restore();
}

/**
 * One controller seen from above, its front (the trigger's end) up, centred
 * on (cx, cy), `s` px a unit (about 100 by 140 units): the face with its
 * thumbstick and two buttons, the trigger at the front, the grip on the
 * handle's inner side. `pads` are lit and labelled; `move` is drawn as an
 * arrow. `pointing`: a fingertip step, the finger drawn out past the front.
 */
function drawController(
  ctx: CanvasRenderingContext2D,
  side: 'left' | 'right',
  pads: readonly Pad[],
  move: PadMove | undefined,
  cx: number,
  cy: number,
  s: number,
  ink: PictureInk,
  pointing = false,
  labels = true,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  // Mirror the left: its stick on the right of the face, X and Y on the left.
  const m = side === 'left' ? -1 : 1;
  const lit = (pad: Pad) => pads.includes(pad);
  ctx.lineWidth = 3;
  // The handle, below the face, leaning a little inwards.
  ctx.fillStyle = ink.body;
  ctx.strokeStyle = ink.edge;
  ctx.beginPath();
  ctx.moveTo(-14 * m, -8);
  ctx.lineTo(10 * m, -8);
  ctx.lineTo(16 * m, 62);
  ctx.quadraticCurveTo(4 * m, 74, -8 * m, 62);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // The grip, on the handle's inner side.
  ctx.fillStyle = lit('grip') ? ink.lit : ink.body;
  ctx.beginPath();
  ctx.ellipse(-13 * m, 26, 7, 20, -0.08 * Math.PI * m, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // The face.
  ctx.fillStyle = ink.body;
  ctx.beginPath();
  ctx.ellipse(0, -30, 38, 30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // The trigger, at the front under the face.
  ctx.fillStyle = lit('trigger') ? ink.lit : ink.body;
  ctx.beginPath();
  ctx.ellipse(0, -64, 14, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // The thumbstick, and the two buttons (A lower, B upper; X and Y on the left).
  const button = (bx: number, by: number, r: number, on: boolean) => {
    ctx.fillStyle = on ? ink.lit : '#222';
    ctx.beginPath();
    ctx.arc(bx * m, by, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  button(-12, -32, 11, lit('stick'));
  button(16, -20, 7, lit(side === 'left' ? 'x' : 'a'));
  button(20, -42, 7, lit(side === 'left' ? 'y' : 'b'));
  if (pointing) drawFinger(ctx, ink);
  // The labels of the lit buttons, out to the side, about 15 px high whatever the scale.
  ctx.fillStyle = ink.label;
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${(16 / Math.max(0.6, s)).toFixed(1)}px sans-serif`;
  const label = (text: string, lx: number, ly: number) => {
    const at = lx * m;
    ctx.textAlign = lx === 0 ? 'center' : at > 0 ? 'left' : 'right';
    ctx.fillText(text, at, ly);
  };
  if (labels) {
    if (lit('trigger')) label(PAD_NAMES.trigger, 18, -70);
    if (lit('grip')) label(PAD_NAMES.grip, -24, 34);
    if (lit('stick')) label(PAD_NAMES.stick, -40, -52);
    for (const k of ['a', 'b', 'x', 'y'] as const) if (lit(k)) label(PAD_NAMES[k], 34, k === 'a' || k === 'x' ? -20 : -44);
  }
  label(side === 'left' ? 'LEFT' : 'RIGHT', 0, 86);
  drawMove(ctx, move, m, ink, pointing);
  ctx.restore();
}

/** The index finger out past the front, as for pressing a button with its tip. */
function drawFinger(ctx: CanvasRenderingContext2D, ink: PictureInk): void {
  ctx.fillStyle = ink.lit;
  ctx.strokeStyle = ink.edge;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-6, -92, 12, 28, 6);
  ctx.fill();
  ctx.stroke();
}

/** The hand's movement as an arrow, in the controller's units (`m` mirrors it for the left). */
function drawMove(ctx: CanvasRenderingContext2D, move: PadMove | undefined, m: number, ink: PictureInk, pointing: boolean): void {
  if (!move) return;
  ctx.strokeStyle = ink.arrow;
  ctx.fillStyle = ink.arrow;
  ctx.lineWidth = 5;
  const straight = (x0: number, y0: number, x1: number, y1: number) => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    head(x1, y1, Math.atan2(y1 - y0, x1 - x0));
  };
  const head = (hx: number, hy: number, angle: number) => {
    ctx.beginPath();
    ctx.moveTo(hx + Math.cos(angle) * 4, hy + Math.sin(angle) * 4);
    ctx.lineTo(hx + Math.cos(angle + 2.5) * 12, hy + Math.sin(angle + 2.5) * 12);
    ctx.lineTo(hx + Math.cos(angle - 2.5) * 12, hy + Math.sin(angle - 2.5) * 12);
    ctx.closePath();
    ctx.fill();
  };
  const arc = (ax: number, ay: number, r: number, from: number, to: number) => {
    ctx.beginPath();
    ctx.arc(ax, ay, r, from, to, to < from);
    ctx.stroke();
    const tangent = to + (to > from ? Math.PI / 2 : -Math.PI / 2);
    head(ax + Math.cos(to) * r, ay + Math.sin(to) * r, tangent);
  };
  const out = 56 * m;
  switch (move) {
    case 'press':
      if (pointing) straight(0, -118, 0, -98);
      else straight(out, -60, out, -36);
      break;
    case 'flick':
      straight(16, -74, 16, -104);
      break;
    case 'push':
    case 'up':
      straight(out, 40, out, -10);
      break;
    case 'pull':
    case 'down':
      straight(out, -10, out, 40);
      break;
    case 'twist-right':
      arc(0, 20, 30, Math.PI * 0.85, Math.PI * 0.15);
      break;
    case 'twist-left':
      arc(0, 20, 30, Math.PI * 0.15, Math.PI * 0.85);
      break;
    case 'wind':
    case 'turn':
      arc(out, 10, 18, -Math.PI * 0.2, Math.PI * 1.4);
      break;
    case 'take':
      ctx.beginPath();
      ctx.moveTo(out, -30);
      ctx.quadraticCurveTo(out + 16 * m, 10, out - 4 * m, 40);
      ctx.stroke();
      head(out - 4 * m, 40, Math.PI / 2 + 0.4 * m);
      break;
    case 'stick-forward':
      straight(-12 * m, -36, -12 * m, -60);
      break;
    case 'stick-back':
      straight(-12 * m, -40, -12 * m, -16);
      break;
    case 'aim':
      ctx.setLineDash([8, 7]);
      ctx.beginPath();
      ctx.moveTo(0, -74);
      ctx.lineTo(0, -106);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(0, -110, 6, 0, Math.PI * 2);
      ctx.fill();
      break;
    default:
      break;
  }
}

/** An eye: for a look or for watching; `lean`, with an arrow leaning in towards it. */
function drawEye(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, ink: PictureInk, lean: boolean): void {
  ctx.lineWidth = Math.max(3, r * 0.08);
  ctx.strokeStyle = ink.edge;
  ctx.fillStyle = '#f6f1e2';
  ctx.beginPath();
  ctx.moveTo(cx - r, cy);
  ctx.quadraticCurveTo(cx, cy - r * 0.9, cx + r, cy);
  ctx.quadraticCurveTo(cx, cy + r * 0.9, cx - r, cy);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ink.lit;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#111';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.13, 0, Math.PI * 2);
  ctx.fill();
  if (lean) {
    ctx.strokeStyle = ink.arrow;
    ctx.fillStyle = ink.arrow;
    ctx.lineWidth = Math.max(4, r * 0.1);
    const y = cy + r * 0.95;
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.7, y);
    ctx.lineTo(cx + r * 0.5, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + r * 0.75, y);
    ctx.lineTo(cx + r * 0.45, y - r * 0.2);
    ctx.lineTo(cx + r * 0.45, y + r * 0.2);
    ctx.closePath();
    ctx.fill();
  }
}

/** A speech bubble with three lines of talk: a call. */
function drawBubble(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, ink: PictureInk): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.fillStyle = '#f6f1e2';
  ctx.strokeStyle = ink.edge;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-46, -34, 92, 62, 14);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-30, 26);
  ctx.lineTo(-44, 50);
  ctx.lineTo(-12, 27);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = ink.arrow;
  ctx.lineWidth = 5;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(-30, -16 + i * 16);
    ctx.lineTo(i === 2 ? 10 : 30, -16 + i * 16);
    ctx.stroke();
  }
  ctx.restore();
}

/** Lines of `text` no wider than `maxWidth` in the context's font. */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}
