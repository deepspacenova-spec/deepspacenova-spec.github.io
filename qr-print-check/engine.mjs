// QR print check engine. No DOM, no network: works on RGBA pixels of a rendered page, in Node and in the browser.
// read(imageData, options) is ZXing's readBarcodes; passed in so both environments can load it their own way.
const FRAME = 1920, VIEW = 65 * Math.PI / 180;           // a phone's live camera frame
const MIN_MARGIN = 2;
const opts = { formats: ['QRCode'], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 255 };
export const CFG = { distances: [250, 300, 350, 400], blurs: [0.9, 1.3], lo: 35, hi: 190, noise: 5, pass: 0.75 };

const lin = v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const relLum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const contrastRatio = (a, b) => { const x = relLum(a), y = relLum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const median = a => a.sort((x, y) => x - y)[a.length >> 1];

export function halve(img) {
  const w = img.width >> 1, h = img.height >> 1, o = new Uint8ClampedArray(w * h * 4), d = img.data, W = img.width;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (2 * y * W + 2 * x) * 4, j = (y * w + x) * 4;
    for (let k = 0; k < 3; k++) o[j + k] = (d[i + k] + d[i + 4 + k] + d[i + W * 4 + k] + d[i + W * 4 + 4 + k]) / 4; o[j + 3] = 255; }
  return { data: o, width: w, height: h };
}

// Find every code on the page: full size, then half and quarter size for codes whose blurry edges defeat the first pass.
export async function locate(page, pxPerMm, read) {
  const found = [], broken = []; let img = page, scale = 1;
  for (let pass = 0; pass < 3; pass++) {
    for (const r of await read(img, { ...opts, returnErrors: true })) {
      if (!r.isValid && !/QR/.test(String(r.format || r.symbology || 'QR'))) continue;
      const p = [r.position.topLeft, r.position.topRight, r.position.bottomRight, r.position.bottomLeft].map(q => ({ x: q.x * scale, y: q.y * scale }));
      const c = { x: p.reduce((s, q) => s + q.x, 0) / 4, y: p.reduce((s, q) => s + q.y, 0) / 4 }, side = (dist(p[0], p[1]) + dist(p[1], p[2]) + dist(p[2], p[3]) + dist(p[3], p[0])) / 4;
      if (!(side / pxPerMm > 3)) continue;
      if (r.isValid && found.some(f => dist(f.c, c) < side / 2)) continue;
      if (!r.isValid) { broken.push({ text: '', unreadable: true, p, c, side, sizeMm: side / pxPerMm }); continue; }
      found.push({ text: r.text, ec: String(r.ecLevel || ''), modules: 17 + 4 * parseInt(r.version, 10), inverted: !!r.isInverted, p, c, side, sizeMm: side / pxPerMm });
    }
    img = halve(img); scale *= 2;
  }
  // A damaged code can yield several skewed boxes. Keep the squarest, and none that overlaps a code already listed.
  const skew = ({ p }) => { const s = [dist(p[0], p[1]), dist(p[1], p[2]), dist(p[2], p[3]), dist(p[3], p[0])], d = [dist(p[0], p[2]), dist(p[1], p[3])]; return Math.max(...s) / Math.min(...s) + Math.max(...d) / Math.min(...d) - 2; };
  for (const b of broken.sort((x, y) => skew(x) - skew(y))) if (!found.some(f => dist(f.c, b.c) < 0.75 * Math.max(f.side, b.side))) found.push(b);
  return found.sort((a, b) => a.c.y - b.c.y || a.c.x - b.c.x);
}

const px = (img, x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= img.width || y >= img.height) return null; const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
const at = (f, u, v) => { const [a, b, c, d] = f.p; return { x: a.x * (1 - u) * (1 - v) + b.x * u * (1 - v) + c.x * u * v + d.x * (1 - u) * v, y: a.y * (1 - u) * (1 - v) + b.y * u * (1 - v) + c.y * u * v + d.y * (1 - u) * v }; };

// Colours from the three corner squares; blank margin measured outwards in modules.
export function measure(img, f) {
  const n = f.modules, m = (x, y) => { const q = at(f, (x + 0.5) / n, (y + 0.5) / n); return px(img, q.x, q.y) || [255, 255, 255]; };
  const O = [[0, 0], [n - 7, 0], [0, n - 7]], on = [], off = [];
  for (const [x, y] of O) { on.push(m(x + 3, y + 3), m(x + 2, y + 3), m(x + 4, y + 3), m(x + 3, y), m(x, y + 3)); off.push(m(x + 1, y + 1), m(x + 1, y + 3), m(x + 3, y + 1), m(x + 5, y + 3), m(x + 3, y + 5)); }
  const mid = a => [0, 1, 2].map(k => median(a.map(c => c[k]))), ink = mid(on), paper = mid(off);
  const gap = Math.abs(relLum(ink) - relLum(paper)) || 1; let margin = 4;
  for (let q = 1; q <= 4; q++) { let bad = 0, all = 0;
    for (let t = 0; t < n; t++) for (const [x, y] of [[t, -q], [t, n - 1 + q], [-q, t], [n - 1 + q, t]]) { all++; const s = at(f, (x + 0.5) / n, (y + 0.5) / n), c = px(img, s.x, s.y); if (c && Math.abs(relLum(c) - relLum(paper)) > 0.4 * gap) bad++; }
    if (bad / all > 0.15) { margin = q - 1; break; } }
  return { ink, paper, contrast: contrastRatio(ink, paper), margin };
}

function gauss(a, w, h, s) { const r = Math.ceil(3 * s), k = []; let t = 0; for (let i = -r; i <= r; i++) { k.push(Math.exp(-i * i / (2 * s * s))); t += k[i + r]; }
  const b = new Float32Array(a.length), o = new Float32Array(a.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * a[y * w + Math.min(w - 1, Math.max(0, x + i))]; b[y * w + x] = v / t; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += k[i + r] * b[Math.min(h - 1, Math.max(0, y + i)) * w + x]; o[y * w + x] = v / t; }
  return o; }

// One simulated video frame of the code, seen from `mm` away, slightly rotated.
export function shoot(img, f, pxPerMm, mm, blur, seed, cfg = CFG) {
  const cam = FRAME / (2 * mm * Math.tan(VIEW / 2)), step = pxPerMm / cam, w = Math.ceil(f.side / pxPerMm * 1.7 * cam) + 8;
  const ang = ((seed * 37) % 31 - 15) * Math.PI / 180, ca = Math.cos(ang), sa = Math.sin(ang), g = new Float32Array(w * w), K = 3, D = img.data, IW = img.width, IH = img.height;
  let s = seed * 2654435761 >>> 0; const rnd = () => ((s = Math.imul(s ^ s >>> 15, 2246822519) + 0x9e3779b9 >>> 0) / 4294967296);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { let v = 0;
    for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) { const a = (x + (i + 0.5) / K - w / 2) * step, b = (y + (j + 0.5) / K - w / 2) * step, X = Math.floor(f.c.x + a * ca - b * sa), Y = Math.floor(f.c.y + a * sa + b * ca);
      if (X < 0 || Y < 0 || X >= IW || Y >= IH) v += 255; else { const q = (Y * IW + X) * 4; v += 0.299 * D[q] + 0.587 * D[q + 1] + 0.114 * D[q + 2]; } }
    g[y * w + x] = v / (K * K); }
  const b = gauss(g, w, w, blur), o = new Uint8ClampedArray(w * w * 4);
  for (let i = 0; i < b.length; i++) { const n = (rnd() + rnd() + rnd() + rnd() - 2) * 1.73 * cfg.noise; o[4 * i] = o[4 * i + 1] = o[4 * i + 2] = cfg.lo + (cfg.hi - cfg.lo) * b[i] / 255 + n; o[4 * i + 3] = 255; }
  return { data: o, width: w, height: w };
}

export async function stress(img, f, pxPerMm, read, cfg = CFG) {
  const runs = []; let seed = 1;
  for (const mm of cfg.distances) for (const bl of cfg.blurs) { const r = await read(shoot(img, f, pxPerMm, mm, bl, seed++, cfg), opts); runs.push({ mm, ok: r.some(q => q.isValid && q.text === f.text) }); }
  return runs;
}

export function reasons(f, m, risky) {
  const mod = f.sizeMm / f.modules, r = [];
  if (mod < (risky ? 0.6 : 0.45)) r.push({ k: 'small', t: `Each square is only ${mod.toFixed(2)} mm. Print it about ${Math.ceil(0.65 * f.modules)} mm wide, or shorten the link so the code has fewer squares.` });
  if (m.contrast < 4.5) r.push({ k: 'contrast', t: risky ? `The two colours are too close (contrast ${m.contrast.toFixed(1)} to 1). Use a much darker code or a lighter background.` : `The two colours are fairly close (contrast ${m.contrast.toFixed(1)} to 1). A darker code would be safer in poor light.` });
  if (m.margin < MIN_MARGIN) r.push({ k: 'margin', t: `There is ${m.margin ? 'only a thin' : 'no'} blank border around it. Leave a border at least 4 squares wide.` });
  if (f.inverted) r.push({ k: 'inverted', t: 'It is light on dark. Some scanning apps cannot read that.' });
  if (/localhost|127\.0\.0\.1|staging\.|\bexample\.(com|org)|lorem|your-?(link|url|site)/i.test(f.text)) r.push({ k: 'link', t: 'The link looks like a placeholder.' });
  return r;
}

export async function analyse(img, pxPerMm, read, cfg = CFG) {
  const out = [];
  for (const f of await locate(img, pxPerMm, read)) {
    if (f.unreadable) { out.push({ ...f, rate: 0, risky: true, runs: [], reasons: [{ k: 'unreadable', t: 'This looks like a QR code, but it cannot be read even from the original file. A logo may cover too much of it, or the image is too low-resolution.' }] }); continue; }
    const m = measure(img, f), runs = await stress(img, f, pxPerMm, read, cfg), rate = runs.filter(r => r.ok).length / runs.length;
    out.push({ ...f, ...m, runs, rate, risky: rate < cfg.pass, reasons: reasons(f, m, rate < cfg.pass) }); }
  return out;
}
