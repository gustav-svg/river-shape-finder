// Fast scan, four windows at a time. build.py compiles this to WebAssembly.
#include <wasm_simd128.h>
typedef unsigned char u8;
#define N_ __attribute__((export_name("scan")))
static inline v128_t hyp(v128_t a, v128_t b) { return wasm_f32x4_add(wasm_f32x4_mul(a, a), wasm_f32x4_mul(b, b)); }
N_ void scan(const float *rx, const float *ry, const double *px, const double *py, const double *pp, const float *UE, const float *UO, const float *VE, const float *VO,
             const float *tu, const float *tv, float tn, int N, int m, float tan, int lock, float pw, float floor, float *sc, u8 *dr) {
  const int H = N / 2; const float tw = 1 - pw;
  for (int a = 0; a < m; a += 4) {   // arrays are padded, so reading past m is safe
    v128_t e1 = wasm_f32x4_splat(0), o1 = e1, e2 = e1, o2 = e1;
    for (int i = 0; i < H; i++) {
      v128_t xl = wasm_v128_load(rx + a + i), xt = wasm_v128_load(rx + a + N - 1 - i), yl = wasm_v128_load(ry + a + i), yt = wasm_v128_load(ry + a + N - 1 - i);
      v128_t xa = wasm_f32x4_add(xl, xt), xb = wasm_f32x4_sub(xl, xt), ya = wasm_f32x4_add(yl, yt), yb = wasm_f32x4_sub(yl, yt);
      v128_t A = wasm_v128_load32_splat(UE + i), B = wasm_v128_load32_splat(UO + i), C = wasm_v128_load32_splat(VE + i), D = wasm_v128_load32_splat(VO + i);
      e1 = wasm_f32x4_add(e1, wasm_f32x4_add(wasm_f32x4_mul(xa, A), wasm_f32x4_mul(ya, C)));
      o1 = wasm_f32x4_add(o1, wasm_f32x4_add(wasm_f32x4_mul(xb, B), wasm_f32x4_mul(yb, D)));
      e2 = wasm_f32x4_add(e2, wasm_f32x4_sub(wasm_f32x4_mul(ya, A), wasm_f32x4_mul(xa, C)));
      o2 = wasm_f32x4_add(o2, wasm_f32x4_sub(wasm_f32x4_mul(yb, B), wasm_f32x4_mul(xb, D)));
    }
    v128_t re = wasm_f32x4_add(e1, o1), im = wasm_f32x4_add(e2, o2), rr = wasm_f32x4_sub(e1, o1), ir = wasm_f32x4_sub(e2, o2), f = hyp(re, im), g = hyp(rr, ir);
    if (lock) {
      v128_t t = wasm_f32x4_splat(tan);
      f = wasm_v128_and(f, wasm_f32x4_lt(wasm_f32x4_abs(im), wasm_f32x4_mul(t, re))); g = wasm_v128_and(g, wasm_f32x4_lt(wasm_f32x4_abs(ir), wasm_f32x4_mul(t, rr)));
    }
    float F[4], G[4]; wasm_v128_store(F, f); wasm_v128_store(G, g);
    for (int k = 0, b = a; k < 4 && b < m; k++, b++) {
      double sx = px[b + N] - px[b], sy = py[b + N] - py[b], vr = pp[b + N] - pp[b] - (sx * sx + sy * sy) / N;
      int back = G[k] > F[k]; float z = (back ? G[k] : F[k]) / (float)vr; dr[b] = back;
      if (pw * z + tw <= floor) { sc[b] = 0; continue; }
      float tr = 0, ti = 0, te = 0; const float *X = rx + b, *Y = ry + b;
      if (back) for (int i = 0; i < N - 1; i++) { int l = N - 1 - i; float x = X[l - 1] - X[l], y = Y[l - 1] - Y[l]; tr += x * tu[i] + y * tv[i]; ti += y * tu[i] - x * tv[i]; te += x * x + y * y; }
      else for (int i = 0; i < N - 1; i++) { float x = X[i + 1] - X[i], y = Y[i + 1] - Y[i]; tr += x * tu[i] + y * tv[i]; ti += y * tu[i] - x * tv[i]; te += x * x + y * y; }
      sc[b] = pw * z + tw * (tr * tr + ti * ti) / (te * tn);
    }
  }
}
