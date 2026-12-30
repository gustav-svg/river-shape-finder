// ---- satellite photos: Esri World Imagery tiles, turned and scaled so the river lies under the line
// With a key in config.js the photos come from Esri's keyed service, which is the one meant for public sites.
const KEY = String(window.ESRI_KEY || '').trim(), HALF = 20037508.342789244, tiles = new Map();
const TILE = k => KEY ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${k}?token=${encodeURIComponent(KEY)}` : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${k}`;
const OFF = !KEY && !['', 'localhost', '127.0.0.1'].includes(location.hostname); // a public copy shows no photos until it has a key
const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); probe.canvas.width = probe.canvas.height = 8;
function blank(i) { // Esri answers with a flat grey "not yet available" tile where it has no photo this close
  probe.drawImage(i, 0, 0, 8, 8); const d = probe.getImageData(0, 0, 8, 8).data; let n = 0; for (let k = 0; k < 256; k += 4) if (Math.abs(d[k] - 204) < 4 && Math.abs(d[k + 1] - 204) < 4 && Math.abs(d[k + 2] - 204) < 4) n++; return n > 40;
}
function tile(z, x, y) {
  const k = `${z}/${y}/${x}`; let t = tiles.get(k); if (t) { tiles.delete(k); tiles.set(k, t); return t }
  t = new Promise(ok => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = TILE(k) }).then(async i => {
    if (i ? !blank(i) : z < 12) { if (!i) tiles.delete(k); return i } if (z < 3) return i; const up = await tile(z - 1, x >> 1, y >> 1); if (!up) { tiles.delete(k); return null } // use the next photo out, enlarged
    const c = document.createElement('canvas'), h = up.width / 2; c.width = c.height = 256; c.getContext('2d').drawImage(up, (x & 1) * h, (y & 1) * h, h, h, 0, 0, 256, 256); return c;
  });
  tiles.set(k, t); if (tiles.size > 1500) tiles.delete(tiles.keys().next().value); return t;
}
// Draws the photo behind a match; v places river coordinates on the canvas
async function photo(g, w, h, v, softer, live) {
  if (OFF) { water(g, h.water, v, css('--water'), 2); return false }
  const z = Math.max(2, Math.min(18, Math.ceil(Math.log2(2 * HALF / 256 * v.k) - softer))), T = 2 * HALF / 2 ** z, mx = h.mx, my = h.my;
  const o = v.put(mx, my), ex = v.put(mx + T, my), ey = v.put(mx, my - T), a = ex[0] - o[0], b = ex[1] - o[1], c = ey[0] - o[0], d = ey[1] - o[1], D = a * d - b * c;
  const U = (mx + HALF) / T, V = (HALF - my) / T, inv = (x, y) => [((x - o[0]) * d - (y - o[1]) * c) / D + U, ((y - o[1]) * a - (x - o[0]) * b) / D + V], q = [inv(0, 0), inv(w, 0), inv(0, w), inv(w, w)];
  const lo = k => Math.floor(Math.min(...q.map(p => p[k]))), hi = k => Math.floor(Math.max(...q.map(p => p[k]))), r = Math.hypot(a, b) * .71, jobs = []; let miss = 0;
  for (let y = lo(1); y <= hi(1); y++) for (let x = lo(0); x <= hi(0); x++) {
    const fx = x - U, fy = y - V, X = o[0] + a * (fx + .5) + c * (fy + .5), Y = o[1] + b * (fx + .5) + d * (fy + .5);
    if (X < -r || Y < -r || X > w + r || Y > w + r || y < 0 || y >= 2 ** z) continue;
    jobs.push(tile(z, (x + 2 ** z) % 2 ** z, y).then(i => {
      if (!i) { miss++; return } if (!live()) return;
      const s = 1.004 / i.width; g.setTransform(a * s, b * s, c * s, d * s, o[0] + a * fx + c * fy, o[1] + b * fx + d * fy); g.drawImage(i, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0);
    }));
  }
  await Promise.all(jobs); return miss < jobs.length;
}
// Find the water in the photo itself. Starts from the mapped river, learns what this river's water and banks look like
// in this photo, then slides the banks to where the colours change. Returns the traced centreline and how sure it is (0 to 1).
async function trace(h) {
  const Z = 480, c = document.createElement('canvas'); c.width = c.height = Z;
  const g = c.getContext('2d', { willReadFrequently: true }), v = view(h, Z, .13);
  if (!await photo(g, Z, h, v, .3, () => true)) return null;
  const px = g.getImageData(0, 0, Z, Z).data, w = h.more, p = []; for (let i = 0; i < w.length; i += 3) p.push([...v.put(w[i], w[i + 1]), w[i + 2] * v.k]);
  // stations every 3 px along the mapped centreline
  const st = []; let need = 0; for (let i = 1; i < p.length; i++) { const [A, B] = [p[i - 1], p[i]], L = Math.hypot(B[0] - A[0], B[1] - A[1]); while (need <= L && L) { const f = need / L; st.push([0, 1, 2].map(k => A[k] + f * (B[k] - A[k]))); need += 3 } need -= L }
  const n = st.length; if (n < 12) return null;
  const nx = [], ny = [], half = []; for (let i = 0; i < n; i++) {
    const k = Math.max(2, Math.round(st[i][2] / 6)), a = st[Math.max(0, i - k)], b = st[Math.min(n - 1, i + k)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; nx.push(-(b[1] - a[1]) / l); ny.push((b[0] - a[0]) / l); half.push(Math.max(1.2, st[i][2] / 2));
  }
  const wide = [...half].sort((a, b) => a - b)[n >> 1] * 2, RNG = Math.round(Math.min(45, Math.max(h.stream ? 14 : 7, wide * 1.2))), PAD = Math.ceil(RNG + wide * 1.7 + 4), D = 2 * PAD + 1;
  // colours read along each cross-section
  const B = 12, bin = new Int16Array(n * D).fill(-1);
  for (let i = 0; i < n; i++) for (let o = -PAD; o <= PAD; o++) { const x = Math.round(st[i][0] + nx[i] * o), y = Math.round(st[i][1] + ny[i] * o); if (x < 0 || y < 0 || x >= Z || y >= Z) continue; const q = 4 * (y * Z + x), f = k => Math.min(B - 1, Math.floor(px[q + k] / 256 * B)); bin[i * D + o + PAD] = (f(0) * B + f(1)) * B + f(2) }
  const blur = H => { for (const s of [1, B, B * B]) { const O = H.slice(); for (let q = 0; q < H.length; q++) { const k = Math.floor(q / s) % B; H[q] = .5 * O[q] + .25 * (k ? O[q - s] : O[q]) + .25 * (k < B - 1 ? O[q + s] : O[q]) } } return H };
  let llrs = null, mid = new Float64Array(n), hw = Float64Array.from(half), sure = 0, apart = 0;
  for (let round = 0; round < 3; round++) {
    const I = new Float64Array(B ** 3), O = new Float64Array(B ** 3); let ni = 0, no = 0;
    for (let i = 0; i < n; i++) for (let o = -PAD; o <= PAD; o++) { const q = bin[i * D + o + PAD], d = Math.abs(o - mid[i]); if (q < 0) continue; if (d <= hw[i] * .65) { I[q]++; ni++ } else if (d > hw[i] * 1.25 + 1.5) { O[q]++; no++ } }
    blur(I); blur(O); apart = 1; for (let q = 0; q < I.length; q++) apart -= Math.min(I[q] / ni, O[q] / no); // 1 when water and land share no colours
    const llr = new Float32Array(B ** 3); for (let q = 0; q < llr.length; q++) llr[q] = Math.max(-2.5, Math.min(2.5, Math.log((I[q] / ni + 4e-4) / (O[q] / no + 4e-4))));
    llrs = llr;
    // best run of cross-sections: water inside, banks outside, no jumps along the river
    const W = 2 * RNG + 1, gain = new Float32Array(n * W), pick = new Float32Array(n * W), pre = new Float64Array(D + 1);
    for (let i = 0; i < n; i++) {
      for (let d = 0; d < D; d++) { const q = bin[i * D + d]; pre[d + 1] = pre[d] + (q < 0 ? 0 : llr[q]) }
      const sum = (a, b) => { a = Math.max(0, Math.min(D, Math.round(a))); b = Math.max(0, Math.min(D, Math.round(b))); return pre[b] - pre[a] };
      for (let o = -RNG; o <= RNG; o++) { let best = -1e9, bh = 0; for (const f of h.stream ? [.35, .5, .7, 1, 1.4, 2] : [.6, .8, 1, 1.25, 1.55]) { const r = Math.max(1.2, half[i] * f), k = Math.max(2, half[i] * .8), m = o + PAD + .5, z = (sum(m - r, m + r) - sum(m - r - k, m - r) - sum(m + r, m + r + k)) / (2 * r + 2 * k) - (h.stream ? .04 : .12) * Math.abs(Math.log(f)); if (z > best) { best = z; bh = r } } gain[i * W + o + RNG] = best - .25 * (o / (wide + 4)) ** 2; pick[i * W + o + RNG] = bh }
    }
    const V = new Float32Array(n * W), bk = new Int8Array(n * W); for (let i = 0; i < n; i++) for (let o = 0; o < W; o++) { let b = i ? -1e9 : 0, s = 0; if (i) for (let d = -2; d <= 2; d++) { const q = o + d; if (q < 0 || q >= W) continue; const z = V[(i - 1) * W + q] - .06 * d * d; if (z > b) { b = z; s = d } } V[i * W + o] = b + gain[i * W + o]; bk[i * W + o] = s }
    let o = 0; for (let q = 1; q < W; q++) if (V[(n - 1) * W + q] > V[(n - 1) * W + o]) o = q;
    let good = 0; for (let i = n - 1; i >= 0; i--) { mid[i] = o - RNG; hw[i] = pick[i * W + o]; if (gain[i * W + o] > .45) good++; o += bk[i * W + o] } sure = good / n;
  }
  const sm = (a, r) => a.map((_, i) => { const k = Math.min(r, i, n - 1 - i); let s = 0; for (let j = -k; j <= k; j++) s += a[i + j]; return s / (2 * k + 1) }); mid = sm(mid, 3); hw = sm(hw, 4);
  // How clean the picture is: strong contrast at the banks, no other water in the frame, no cloud
  const lum = q => .3 * px[q] + .59 * px[q + 1] + .11 * px[q + 2], dist = (p, q) => Math.hypot(px[p] - px[q], px[p + 1] - px[q + 1], px[p + 2] - px[q + 2]) + Math.abs(lum(p) - lum(q)), con = [], near = new Uint8Array(Z * Z); let inside = 0;
  for (let i = 0; i < n; i++) {
    const at = o => { const x = Math.round(st[i][0] + nx[i] * o), y = Math.round(st[i][1] + ny[i] * o); return x < 0 || y < 0 || x >= Z || y >= Z ? -1 : 4 * (y * Z + x) }, c = at(mid[i]), r = hw[i] * 1.5 + 2, a = at(mid[i] - r), b = at(mid[i] + r);
    if (c >= 0 && a >= 0 && b >= 0) con.push(Math.min(dist(c, a), dist(c, b)) * .6 + .4 * Math.max(dist(c, a), dist(c, b)));
    const R = Math.ceil(hw[i] * 2 + 5), X = Math.round(st[i][0] + nx[i] * mid[i]), Y = Math.round(st[i][1] + ny[i] * mid[i]); inside += 6 * hw[i]; for (let y = Math.max(0, Y - R); y <= Math.min(Z - 1, Y + R); y++) for (let x = Math.max(0, X - R); x <= Math.min(Z - 1, X + R); x++) if ((x - X) ** 2 + (y - Y) ** 2 <= R * R) near[y * Z + x] = 1;
  }
  let other = 0, cloud = 0; for (let y = 0; y < Z; y += 2) for (let x = 0; x < Z; x += 2) { const q = 4 * (y * Z + x), f = k => Math.min(B - 1, Math.floor(px[q + k] / 256 * B)); if (Math.min(px[q], px[q + 1], px[q + 2]) > 215) cloud += 4; if (!near[y * Z + x] && llrs[(f(0) * B + f(1)) * B + f(2)] > 1.2) other += 4 }
  con.sort((a, b) => a - b); const lim = x => Math.max(0, Math.min(1, x)), contrast = lim(((con[Math.floor(con.length * .35)] || 0) - 8) / 60), mess = lim((other / inside - .25) / 1.5), clear = lim(contrast * .65 + (1 - mess) * .35 - 4 * Math.max(0, cloud / Z / Z - .03)) * lim((apart - .35) / .35);
  // back to map coordinates
  const o0 = v.put(h.mx, h.my), e = v.put(h.mx + 1000, h.my), a = (e[0] - o0[0]) / 1000, b = (e[1] - o0[1]) / 1000, dd = a * a + b * b, out = [];
  for (let i = 0; i < n; i++) { const X = st[i][0] + nx[i] * mid[i] - o0[0], Y = st[i][1] + ny[i] * mid[i] - o0[1]; out.push(h.mx + (X * a + Y * b) / dd, h.my + (X * b - Y * a) / dd, 2 * hw[i] / v.k) }
  return { water: Float64Array.from(out), sure: sure * lim((apart - .3) / .3), clear };
}
const waiting = new Map(); let askNo = 0;
const refit = (w, a, b, q) => new Promise(ok => { const id = ++askNo; waiting.set(id, ok); pool[id % pool.length].postMessage({ t: 'refit', id, w, a, b, q }) });
// Score a match on the water seen in its photo. Where the water can't be made out, keep the mapped shape and move it down.
async function inspect(h, id) {
  h.clear = 0; h.base = h.score * 1.5 + (h.stream ? .1 : .04); const t = await trace(h); if (!t || id !== job) return;
  h.clear = t.clear; if (t.sure < .55) return; const f = await refit(t.water, h.from, h.to, h.q); if (!f || id !== job) return;
  const n = t.water.length / 3, a = Math.round(f.a * (n - 1)), b = Math.round(f.b * (n - 1)), w = t.water.slice(3 * a, 3 * b + 3), wide = []; for (let i = 2; i < w.length; i += 3) wide.push(w[i]); wide.sort((p, q) => p - q);
  let L = 0; for (let i = 3; i < w.length; i += 3) L += Math.hypot(w[i] - w[i - 3], w[i + 1] - w[i - 2]);
  Object.assign(h, { T: f.T, rot: f.rot, mean: f.mean, score: f.score, water: w, width: wide[wide.length >> 1] * h.cos, km: L * h.cos / 1000, seen: true }); h.base = f.score + .03 * (1 - t.sure);
}
// lower is better; "clear water" makes a clean, readable photo count for much more
const drawn = h => h.width / h.cos * Math.hypot(h.T[0], h.T[1]); // width of the water in drawing units
const uneven = h => h.goal ? Math.max(0, Math.abs(Math.log(drawn(h) / h.goal)) - .15) : 0; // several lines should come out equally wide
const cost = h => h.base * (1 + uneven(h) + (show.clear ? 1.1 : .25) * (1 - h.clear)) + (show.clear ? .03 : .008) * (1 - h.clear) + .08 * uneven(h);
function mark(g, v, w) { stroke(g, v.line, 'rgba(0,0,0,.55)', 2 * w); stroke(g, v.line, '#fff45c', w) }
let bigNo = 0, thumbNo = 0;
async function drawBig() {
  const [g, w, d] = fitCanvas($('big')), h = shown(), id = ++bigNo, live = () => id === bigNo, whole = several && show.twhole && !kept;
  $('north').style.visibility = h && !whole ? '' : 'hidden'; if (whole) return drawWhole(g, w, d, live); if (!h) return;
  const v = view(h, w, .1, show.tnorth); $('needle').setAttribute('transform', `rotate(${-(h.rot + v.turn)})`);
  const over = () => {
    if (show.twater) { const o = document.createElement('canvas'); o.width = o.height = w; water(o.getContext('2d'), h.water, v, '#19c8ee', 2 * d); g.globalAlpha = .55; g.drawImage(o, 0, 0); g.globalAlpha = 1 }
    if (show.tline) mark(g, v, 2.2 * d);
  };
  over(); await photo(g, w, h, v, 0, live); if (live()) over();
}
// The whole drawing, each line cut out of its own river photo
async function drawWhole(g, w, d, live) {
  const all = set.map((e, i) => i === cur ? { line, hits, sel } : e), pts = all.flatMap(e => e.line); if (pts.length < 2) return;
  const [a, b, c, e] = bounds(pts), s = w * .84 / Math.max(c - a, e - b, 1), X = (a + c) / 2, Y = (b + e) / 2, ink = css('--ink'), at = ([x, y]) => [w / 2 + (x - X) * s, w / 2 + (y - Y) * s];
  for (const q of all) if (!q.hits[q.sel]) stroke(g, q.line.map(at), css('--rule'), 2 * d);
  await Promise.all(all.map(async q => {
    const h = q.hits[q.sel]; if (!h) return; const [p, r, t, u] = bounds(q.line), side = Math.max(t - p, u - r, 1), broad = drawn(h), out = side * .3 + broad * 3, full = side + 2 * out, size = Math.max(16, Math.min(2400, Math.round(full * s))), v = view(h, size, out / full);
    const o = document.createElement('canvas'); o.width = o.height = size; const f = o.getContext('2d'); if (!await photo(f, size, h, v, .3, live) && !OFF) return; if (!live()) return;
    // keep the river and a soft strip of its banks
    const m = document.createElement('canvas'); m.width = m.height = size; const k = m.getContext('2d'), wide = h.width / h.cos * v.k, ribbon = []; for (let i = 0; i < h.water.length; i += 3) ribbon.push(v.put(h.water[i], h.water[i + 1]));
    const soft = (h.goal || broad) * s * .8 + .006 * w; for (let i = 12; i >= 0; i--) stroke(k, ribbon, `rgba(0,0,0,${i ? .2 : 1})`, wide * 1.15 + soft * i / 12);
    f.globalCompositeOperation = 'destination-in'; f.drawImage(m, 0, 0); const [x, y] = at([(p + t) / 2, (r + u) / 2]); g.drawImage(o, x - size / 2, y - size / 2);
  }));
  if (live() && show.tline) for (const q of all) { const p = q.line.map(at); stroke(g, p, 'rgba(0,0,0,.45)', 3 * d); stroke(g, p, '#fff45c', 1.5 * d) }
}
function thumbs() {
  const id = ++thumbNo, live = () => id === thumbNo, draw = (sel, list) => document.querySelectorAll(sel).forEach((c, i) => { const h = list[i]; if (!h) return; const [g, w] = fitCanvas(c); photo(g, w, h, view(h, w, .1), .3, live) });
  draw('#grid canvas', hits); draw('#kept canvas', saved);
}
