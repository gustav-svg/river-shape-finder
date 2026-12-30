// River matcher. Runs as a web worker (one per CPU core); each worker holds its own share of the world's rivers.
// Coordinates are Web Mercator metres, so shapes compare exactly as they appear on a map.
const RAD = Math.PI / 180, ER = 6378137;
const kernel = new WebAssembly.Module(Uint8Array.from(atob('/*WASM*/'), c => c.charCodeAt(0)));   // compiled from kernel.c
let N = 16;              // points per window in the fast scan; more for wiggly lines
const M = 96;            // points per curve in the precise comparison
const THICK = 9;         // a stretch must be at least this many river-widths long to read as a line; opt.thin is the upper limit

let R = [], names = [], countries = [], X, Y, W, S;   // X,Y position, W water width, S distance along the reach

function load(buf, shard, shards) {
  const dv = new DataView(buf), [a, b, c] = [0, 4, 8].map(o => dv.getUint32(o, true));
  const u8 = new Uint8Array(buf), meta = JSON.parse(new TextDecoder().decode(u8.subarray(16, 16 + a)));
  names = meta.names; countries = meta.countries;
  let h = 16 + a, p = h + b, w = p + c;
  const hv = () => { let r = 0, m = 1, v; do { v = u8[h++]; r += (v & 127) * m; m *= 128 } while (v > 127); return r % 2 ? -(r + 1) / 2 : r / 2 };
  const pv = () => { let r = 0, m = 1, v; do { v = u8[p++]; r += (v & 127) * m; m *= 128 } while (v > 127); return r % 2 ? -(r + 1) / 2 : r / 2 };
  const cap = Math.ceil(meta.points / shards * 1.3) + 200000;
  X = new Float64Array(cap); Y = new Float64Array(cap); W = new Float32Array(cap); S = new Float64Array(cap);
  R = []; let q = 0; const loads = new Float64Array(shards);
  for (let i = 0; i < meta.reaches; i++) {
    const n = hv(), nm = hv(), ct = hv();
    let mine = 0; for (let k = 1; k < shards; k++) if (loads[k] < loads[mine]) mine = k;
    loads[mine] += n;
    if (mine !== shard) { for (let k = 0; k < 2 * n; k++) while (u8[p++] > 127); w += n; continue }
    let lo = 0, la = 0, s = 0, wmin = 1e9, wmax = 0; const o = q;
    for (let k = 0; k < n; k++, q++) {
      lo += pv(); la += pv();
      const lat = la * 1e-5 * RAD;
      X[q] = lo * 1e-5 * RAD * ER; Y[q] = Math.log(Math.tan(Math.PI / 4 + lat / 2)) * ER;
      const ww = 4 * 2 ** (u8[w++] / 21) / Math.cos(lat); W[q] = ww; if (ww < wmin) wmin = ww; if (ww > wmax) wmax = ww;
      if (k) s += Math.hypot(X[q] - X[q - 1], Y[q] - Y[q - 1]); S[q] = s;
    }
    let x0 = 1e99, x1 = -1e99, y0 = 1e99, y1 = -1e99;
    for (let k = o; k < q; k++) { if (X[k] < x0) x0 = X[k]; if (X[k] > x1) x1 = X[k]; if (Y[k] < y0) y0 = Y[k]; if (Y[k] > y1) y1 = Y[k] }
    R.push({ o, n, len: s, nm, ct, wmin, wmax, x0, x1, y0, y1 });
  }
  return meta;
}

// n evenly spaced points between s0 and s1 along reach r
function sample(r, s0, s1, n, ox, oy) {
  let lo = r.o, hi = r.o + r.n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s0) lo = m; else hi = m }
  const end = r.o + r.n - 2;
  for (let i = 0; i < n; i++) {
    const s = s0 + (s1 - s0) * i / (n - 1);
    while (lo < end && S[lo + 1] < s) lo++;
    const d = S[lo + 1] - S[lo], f = d > 0 ? Math.min(1, Math.max(0, (s - S[lo]) / d)) : 0;
    ox[i] = X[lo] + f * (X[lo + 1] - X[lo]); oy[i] = Y[lo] + f * (Y[lo + 1] - Y[lo]);
  }
}
function even(px, py, n) { // resample a polyline evenly
  const s = [0]; for (let i = 1; i < px.length; i++) s.push(s[i - 1] + Math.hypot(px[i] - px[i - 1], py[i] - py[i - 1]));
  const L = s[s.length - 1], x = new Float64Array(n), y = new Float64Array(n); let j = 0;
  for (let i = 0; i < n; i++) {
    const t = L * i / (n - 1); while (j < px.length - 2 && s[j + 1] < t) j++;
    const d = s[j + 1] - s[j], f = d ? Math.min(1, (t - s[j]) / d) : 0;
    x[i] = px[j] + f * (px[j + 1] - px[j]); y[i] = py[j] + f * (py[j + 1] - py[j]);
  }
  return { x, y, L };
}
function unit(x, y) { // centre and scale to unit norm
  const n = x.length; let mx = 0, my = 0, e = 0; for (let i = 0; i < n; i++) { mx += x[i]; my += y[i] } mx /= n; my /= n;
  const u = new Float64Array(n), v = new Float64Array(n); for (let i = 0; i < n; i++) { u[i] = x[i] - mx; v[i] = y[i] - my; e += u[i] ** 2 + v[i] ** 2 }
  e = Math.sqrt(e); for (let i = 0; i < n; i++) { u[i] /= e; v[i] /= e } return { u, v };
}

// Fast scan: every start position on every river, at every size, in both flow directions and any rotation.
function scan(qx, qy, opt) {
  const f0 = even(qx, qy, 64); let bend = 0;
  for (let i = 1; i < 63; i++) { const t = Math.atan2(f0.y[i + 1] - f0.y[i], f0.x[i + 1] - f0.x[i]) - Math.atan2(f0.y[i] - f0.y[i - 1], f0.x[i] - f0.x[i - 1]); bend += Math.abs(((t + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) }
  N = bend > 9 ? 24 : 16;
  const e = even(qx, qy, N), { u, v } = unit(e.x, e.y), H = N / 2;
  const ue = [], uo = [], ve = [], vo = [];
  for (let i = 0; i < H; i++) { const j = N - 1 - i; ue.push((u[i] + u[j]) / 2); uo.push((u[i] - u[j]) / 2); ve.push((v[i] + v[j]) / 2); vo.push((v[i] - v[j]) / 2) }
  const tan = opt.turn >= 180 ? 0 : Math.tan(opt.turn * RAD), lock = opt.turn < 180;
  // Same comparison on directions instead of positions: this is what notices a missing bend or a wave that is too shallow
  const tu = new Float64Array(N - 1), tv = new Float64Array(N - 1); let tn = 0;
  for (let i = 0; i < N - 1; i++) { tu[i] = u[i + 1] - u[i]; tv[i] = v[i + 1] - v[i]; tn += tu[i] ** 2 + tv[i] ** 2 }
  const PW = .6, K = 2200; let cand = [], floor = 0.3, seen = 0;
  const maxLen = R.reduce((m, r) => Math.max(m, r.len), 0), top = Math.min(maxLen, opt.max * 2500), big = 4 + Math.ceil(maxLen / (opt.min * 1000) * (N - 1));
  // memory shared with the WebAssembly scan
  const mem = new WebAssembly.Memory({ initial: 2 + Math.ceil((big + 8) * 37 / 65536) }), run = new WebAssembly.Instance(kernel, { env: { memory: mem } }).exports.scan;
  let at = 65536; const arr = (T, n) => { const a = new T(mem.buffer, at, n); at += Math.ceil(a.byteLength / 16) * 16; return a };
  const F = a => { const b = arr(Float32Array, a.length); b.set(a); return b.byteOffset }, tpl = [ue, uo, ve, vo, tu, tv].map(F);
  const px = arr(Float64Array, big + 1), py = arr(Float64Array, big + 1), pp = arr(Float64Array, big + 1), rx = arr(Float32Array, big + 4), ry = arr(Float32Array, big + 4), sc = arr(Float32Array, big + 4), dr = arr(Uint8Array, big + 4);
  for (let L = opt.min * 1000; L < top; L *= N > 16 ? 1.18 : 1.24) {
    const h = L / (N - 1);
    for (let ri = 0; ri < R.length; ri++) {
      const r = R[ri]; if (r.len < L || r.wmax * opt.thin < L || r.wmin * THICK > L) continue;
      const n = Math.floor(r.len / h) + 1, X0 = X[r.o], Y0 = Y[r.o];
      let j = r.o; const end = r.o + r.n - 2;
      for (let i = 0; i < n; i++) {
        const s = i * h; while (j < end && S[j + 1] < s) j++;
        const f = (s - S[j]) / (S[j + 1] - S[j] || 1);
        const x = X[j] + f * (X[j + 1] - X[j]) - X0, y = Y[j] + f * (Y[j + 1] - Y[j]) - Y0;
        rx[i] = x; ry[i] = y; px[i + 1] = px[i] + x; py[i + 1] = py[i] + y; pp[i + 1] = pp[i] + x * x + y * y;
      }
      const m = n - N + 1; if (m < 1) continue; seen += m;
      run(rx.byteOffset, ry.byteOffset, px.byteOffset, py.byteOffset, pp.byteOffset, ...tpl, tn, N, m, tan, lock ? 1 : 0, PW, floor, sc.byteOffset, dr.byteOffset);
      for (let a = 0; a < m; a++) {
        const z = sc[a]; if (z <= floor) continue;
        let ok = true; for (let b = Math.max(0, a - 3); b <= Math.min(m - 1, a + 3) && ok; b++) if (sc[b] > z) ok = false;
        if (ok) cand.push({ z, ri, s: a * h, L, d: dr[a] });
      }
      if (cand.length > 3 * K) { cand.sort((p, q) => q.z - p.z); cand.length = K; floor = cand[K - 1].z }
    }
  }
  cand.sort((p, q) => q.z - p.z); cand.length = Math.min(K, cand.length);
  return { cand, seen };
}

function wid(r, s0, s1) { // median and extreme water width in a stretch
  const a = []; for (let k = r.o; k < r.o + r.n; k++) if (S[k] >= s0 && S[k] <= s1) a.push(W[k]);
  if (!a.length) a.push(W[r.o]); a.sort((p, q) => p - q); return a[a.length >> 1];
}

// Precise comparison: slide the ends, align, then measure the gap between the two curves point by point.
function refine(c, Q, opt) {
  const r = R[c.ri], n = 48, qx = Q.u48, qy = Q.v48, x = new Float64Array(M), y = new Float64Array(M);
  const x4 = new Float64Array(n), y4 = new Float64Array(n);
  const sim = (a, b) => {
    sample(r, a, b, n, x4, y4); let sx = 0, sy = 0; for (let i = 0; i < n; i++) { sx += x4[i]; sy += y4[i] } sx /= n; sy /= n;
    let re = 0, im = 0, vv = 0;
    for (let i = 0; i < n; i++) { const k = c.d ? n - 1 - i : i, X = x4[i] - sx, Y = y4[i] - sy; re += X * qx[k] + Y * qy[k]; im += Y * qx[k] - X * qy[k]; vv += X * X + Y * Y }
    return (re * re + im * im) / vv;
  };
  let a = c.s, b = Math.min(r.len, c.s + c.L), best = sim(a, b);
  for (let st = c.L / 16; st > c.L / 200; st /= 2) for (let go = 0; go < 6; go++) {
    let imp = false;
    for (const [da, db] of [[st, 0], [-st, 0], [0, st], [0, -st], [st, st], [-st, -st]]) {
      const A = Math.max(0, a + da), B = Math.min(r.len, b + db); if (B - A < c.L * .6) continue;
      const z = sim(A, B); if (z > best + 1e-9) { best = z; a = A; b = B; imp = true }
    }
    if (!imp) break;
  }
  { const y0 = r.y0 / 2 + r.y1 / 2, km = (b - a) / Math.cosh(y0 / ER) / 1000; if (km < opt.min * .8 || km > opt.max) return null } // Mercator length -> ground length
  const mw = wid(r, a, b); if (mw * opt.thin < b - a || mw * THICK > b - a) return null;
  sample(r, a, b, M, x, y); if (c.d) { x.reverse(); y.reverse() }
  const f = align(x, y, Q, opt.turn); return f && { ri: c.ri, a, b, d: c.d, w: mw, ...f };
}
const wrap = t => Math.abs(((t + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
function heading(x, y) { const n = x.length, o = new Float64Array(n); for (let i = 0; i < n; i++) { const f = Math.min(n - 1, i + 2), g = Math.max(0, i - 2); o[i] = Math.atan2(y[f] - y[g], x[f] - x[g]) } return o }

// Lay a river curve (M points, same direction as the drawing) over the drawing and judge how alike they look.
// Points are paired in order along both curves, so a bend can only be matched by a bend.
function align(x, y, Q, turn) {
  const gx = Q.x, gy = Q.y, gh = Q.h, tx = new Float64Array(M), ty = new Float64Array(M), band = Math.round(M * .12), cost = new Float64Array(M * M), from = new Uint8Array(M * M);
  let P = [], T, mean = 0, worst = 0, bend = 0; for (let i = 0; i < M; i++) P.push([i, i, 1]);
  for (let it = 0; it < 4; it++) {
    let w = 0, ax = 0, ay = 0, bx = 0, by = 0; for (const [i, j, k] of P) { w += k; ax += x[i] * k; ay += y[i] * k; bx += gx[j] * k; by += gy[j] * k } ax /= w; ay /= w; bx /= w; by /= w;
    let re = 0, im = 0, e = 0; for (const [i, j, k] of P) { const p = x[i] - ax, q = y[i] - ay, s = gx[j] - bx, t = gy[j] - by; re += (p * s + q * t) * k; im += (p * t - q * s) * k; e += (p * p + q * q) * k }
    const A = re / e, B = im / e; T = [A, B, bx - A * ax + B * ay, by - B * ax - A * ay];
    for (let i = 0; i < M; i++) { tx[i] = A * x[i] - B * y[i] + T[2]; ty[i] = B * x[i] + A * y[i] + T[3] }
    const th = heading(tx, ty), S2 = Q.size * Q.size;
    for (let i = 0; i < M; i++) for (let j = Math.max(0, i - band); j <= Math.min(M - 1, i + band); j++) {
      const a = wrap(th[i] - gh[j]), c = ((tx[i] - gx[j]) ** 2 + (ty[i] - gy[j]) ** 2) / S2 + .0009 * a * a; let b = 1e99, f = 0;
      if (i && j) { b = cost[(i - 1) * M + j - 1] + c * 1.4; f = 1 }
      if (i && j < i + band) { const q = cost[(i - 1) * M + j] + c; if (q < b) { b = q; f = 2 } }
      if (j && j > i - band) { const q = cost[i * M + j - 1] + c; if (q < b) { b = q; f = 3 } }
      cost[i * M + j] = i || j ? b : c; from[i * M + j] = f;
    }
    P = []; let i = M - 1, j = M - 1, dd = [], aa = 0;
    for (;;) { P.push([i, j, 1]); dd.push(Math.hypot(tx[i] - gx[j], ty[i] - gy[j]) / Q.size); aa += wrap(th[i] - gh[j]) ** 2; const f = from[i * M + j]; if (!f) break; if (f !== 3) i--; if (f !== 2) j-- }
    dd.sort((p, q) => p - q); mean = dd.reduce((p, q) => p + q, 0) / dd.length; worst = dd[Math.floor(dd.length * .97)]; bend = Math.sqrt(aa / dd.length);
  }
  const rot = Math.atan2(T[1], T[0]) / RAD; if (Math.abs(rot) > turn + 1) return null;
  return { T, rot, mean, worst, bend, score: mean + .3 * worst + .05 * bend };
}

let Q0 = null, turn0 = 180;
function refit(w) { // judge a centreline traced from the photo; w = [x, y, width, ...] in drawing order
  const px = [], py = []; for (let i = 0; i < w.length; i += 3) { px.push(w[i]); py.push(w[i + 1]) } const e = even(px, py, M); return align(e.x, e.y, Q0, turn0);
}

function search(q, opt) {
  const t0 = Date.now(), { cand, seen } = scan(q.x, q.y, opt), t1 = Date.now();
  const e = even(q.x, q.y, M), f = even(q.x, q.y, 48), g = unit(f.x, f.y);
  const w = Math.max(...e.x) - Math.min(...e.x), h = Math.max(...e.y) - Math.min(...e.y), Q = { x: e.x, y: e.y, u48: g.u, v48: g.v, size: Math.hypot(w, h), h: heading(e.x, e.y) }; Q0 = Q; turn0 = opt.turn;
  let out = cand.map(c => refine(c, Q, opt)).filter(Boolean).sort((p, q) => p.score - q.score), keep = [];
  for (const o of out) {
    if (keep.some(k => k.ri === o.ri && Math.min(k.b, o.b) - Math.max(k.a, o.a) > .25 * Math.min(k.b - k.a, o.b - o.a))) continue;
    keep.push(o); if (keep.length >= opt.top) break;
  }
  return { seen, ms: [t1 - t0, Date.now() - t1], hits: keep.map(o => {
    const r = R[o.ri], mid = [new Float64Array(3), new Float64Array(3)]; sample(r, o.a, o.b, 3, mid[0], mid[1]);
    const lat = (2 * Math.atan(Math.exp(mid[1][1] / ER)) - Math.PI / 2) / RAD, k = Math.cos(lat * RAD);
    return { ...o, name: names[r.nm], country: countries[r.ct], lon: mid[0][1] / ER / RAD, lat, mx: mid[0][1], my: mid[1][1], km: (o.b - o.a) * k / 1000, width: o.w * k, water: o.d ? flip(ribbon(r, o.a, o.b)) : ribbon(r, o.a, o.b) };
  }) };
}
// centreline and width of a stretch: [x, y, width, ...]
function ribbon(r, a, b) {
  const o = []; for (let k = r.o; k < r.o + r.n; k++) {
    if (S[k] > a && !o.length && k > r.o) { const f = (a - S[k - 1]) / (S[k] - S[k - 1] || 1); o.push(X[k - 1] + f * (X[k] - X[k - 1]), Y[k - 1] + f * (Y[k] - Y[k - 1]), W[k - 1]) }
    if (S[k] >= a && S[k] <= b) o.push(X[k], Y[k], W[k]);
    if (S[k] > b) { const f = (b - S[k - 1]) / (S[k] - S[k - 1] || 1); o.push(X[k - 1] + f * (X[k] - X[k - 1]), Y[k - 1] + f * (Y[k] - Y[k - 1]), W[k]); break }
  } return Float64Array.from(o);
}
function flip(w) { const o = new Float64Array(w.length); for (let i = 0; i < w.length; i += 3) { o[w.length - 3 - i] = w[i]; o[w.length - 2 - i] = w[i + 1]; o[w.length - 1 - i] = w[i + 2] } return o }
if (typeof self !== 'undefined' && typeof postMessage === 'function') onmessage = ({ data: m }) => {
  if (m.t === 'load') { const { names, countries, ...i } = load(m.buf, m.shard, m.shards); postMessage({ t: 'ready', i }) }
  if (m.t === 'search') postMessage({ t: 'hits', id: m.id, ...search(m.q, m.opt) });
  if (m.t === 'refit') postMessage({ t: 'refit', id: m.id, f: refit(m.w) });
};
if (typeof module !== 'undefined') module.exports = { load, search, refit };
