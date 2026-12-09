// Typography: restrained, wide automotive lettering (Saira), drawn on a 2D canvas
// that the grade composites over the picture. Returns true when anything is drawn.
import { TITLES } from './timeline.js';

export const FONTS = ['300 40px Saira', '500 40px Saira', '600 40px Saira', '800 40px Saira'];
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const fade = (t, t0, t1, fi = 0.5, fo = 0.5) => Math.min(ease((t - t0) / fi), ease((t1 - t) / fo));

function spaced(ctx, text, x, y, track, align = 'center') {
  // letter-spacing by hand (consistent across browsers)
  const chars = [...text]; const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + track * (chars.length - 1);
  let cx = align === 'center' ? x - total / 2 : x;
  const pos = [];
  for (let i = 0; i < chars.length; i++) { pos.push(cx); ctx.fillText(chars[i], cx, y); cx += widths[i] + track; }
  return { total, pos, widths, chars, start: align === 'center' ? x - total / 2 : x };
}

export function drawTitles(ctx, t, W, H) {
  ctx.clearRect(0, 0, W, H);
  let any = false;
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  for (const T of TITLES) {
    if (t < T.t0 - 0.01 || t > T.t1 + 0.01) continue;
    any = true;
    const cx = W / 2;
    if (T.type === 'studio') {
      const a = fade(t, T.t0, T.t1, 0.9, 0.45);
      ctx.fillStyle = `rgba(226,232,242,${a})`;
      ctx.font = '600 58px Saira';
      spaced(ctx, 'HOWDY', cx, H / 2 - 4, 30);
      ctx.font = '300 19px Saira';
      ctx.fillStyle = `rgba(170,182,200,${a * ease((t - T.t0 - 0.35) / 0.6)})`;
      spaced(ctx, 'PRESENTS', cx, H / 2 + 42, 15);
    }
    if (T.type === 'tagline') {
      // letters arrive one by one, then the line fades as one
      ctx.font = '500 30px Saira';
      const text = T.text, chars = [...text];
      const widths = chars.map((c) => ctx.measureText(c).width), track = 11;
      const total = widths.reduce((a, b) => a + b, 0) + track * (chars.length - 1);
      let x = cx - total / 2; const y = H * 0.79;
      const out = ease((T.t1 - t) / 0.45);
      chars.forEach((c, i) => {
        const a = ease((t - T.t0 - i * 0.022) / 0.35) * out;
        ctx.fillStyle = `rgba(232,236,244,${a})`;
        ctx.fillText(c, x, y + (1 - a) * 3); x += widths[i] + track;
      });
    }
    if (T.type === 'title') {
      const k = t - T.t0;
      const a = ease(k / 0.22) * ease((T.t1 - t) / 0.45);
      const s = 1 + 0.035 * Math.exp(-k * 4.5);
      ctx.save(); ctx.translate(cx, H / 2 - 10); ctx.scale(s, s);
      ctx.font = '800 150px Saira';
      // brushed-steel fill with a light sweep travelling across
      const sweep = -700 + 1400 * ease((k - 0.25) / 1.6);
      const g = ctx.createLinearGradient(-700, -110, 700, 20);
      g.addColorStop(0, '#6d7684'); g.addColorStop(0.45, '#c9d0db'); g.addColorStop(0.55, '#eef2f7'); g.addColorStop(1, '#7b8492');
      ctx.fillStyle = g; ctx.globalAlpha = a;
      const m = spaced(ctx, 'TURBOBREAK', 0, 0, 12);
      ctx.globalCompositeOperation = 'source-atop';
      const hg = ctx.createLinearGradient(sweep - 120, 0, sweep + 120, 0);
      hg.addColorStop(0, 'rgba(255,255,255,0)'); hg.addColorStop(0.5, 'rgba(255,255,255,0.85)'); hg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hg; ctx.fillRect(-800, -160, 1600, 200);
      ctx.globalCompositeOperation = 'source-over';
      // thin red / blue rules and the subtitle
      const lw = m.total * 0.5, ry = 46;
      const rg = ctx.createLinearGradient(-lw, 0, lw, 0);
      rg.addColorStop(0, 'rgba(40,90,255,0)'); rg.addColorStop(0.3, 'rgba(40,90,255,0.95)'); rg.addColorStop(0.5, 'rgba(200,200,210,0.6)');
      rg.addColorStop(0.7, 'rgba(255,40,40,0.95)'); rg.addColorStop(1, 'rgba(255,40,40,0)');
      const grow = ease((k - 0.15) / 0.7);
      ctx.fillStyle = rg; ctx.fillRect(-lw * grow, ry, 2 * lw * grow, 2);
      ctx.font = '500 30px Saira'; ctx.fillStyle = `rgba(214,220,230,${ease((k - 0.45) / 0.5)})`;
      spaced(ctx, 'THE NIGHT PATROL', 0, ry + 58, 20);
      ctx.restore(); ctx.globalAlpha = 1;
    }
    if (T.type === 'points') {
      const out = ease((T.t1 - t) / 0.4);
      ctx.font = '600 40px Saira';
      T.lines.forEach(([t0, text], i) => {
        const a = ease((t - t0) / 0.3) * out;
        const y = H / 2 - 62 + i * 74;
        ctx.fillStyle = `rgba(236,240,246,${a})`;
        spaced(ctx, text, cx, y + (1 - a) * 6, 14);
      });
    }
    if (T.type === 'cta') {
      const k = t - T.t0;
      const a = ease(k / 0.45);
      ctx.font = '800 76px Saira'; ctx.fillStyle = `rgba(240,243,248,${a})`;
      const m = spaced(ctx, 'PLAY TURBOBREAK', cx, H / 2 - 8, 12);
      const lw = m.total * 0.42 * ease((k - 0.2) / 0.8);
      const rg = ctx.createLinearGradient(cx - lw, 0, cx + lw, 0);
      rg.addColorStop(0, 'rgba(40,90,255,0)'); rg.addColorStop(0.35, 'rgba(40,90,255,0.95)'); rg.addColorStop(0.65, 'rgba(255,40,40,0.95)'); rg.addColorStop(1, 'rgba(255,40,40,0)');
      ctx.fillStyle = rg; ctx.fillRect(cx - lw, H / 2 + 22, 2 * lw, 2);
      ctx.font = '500 30px Saira'; ctx.fillStyle = `rgba(214,220,230,${ease((k - 0.55) / 0.5)})`;
      spaced(ctx, 'OWN THE NIGHT.', cx, H / 2 + 82, 18);
    }
  }
  return any;
}
