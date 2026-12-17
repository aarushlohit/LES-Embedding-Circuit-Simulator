#!/usr/bin/env python3
"""LES TinyML feasibility worker (Exp 13/14/15). Created by AarushLohit.
Modes:  oracle  - read {"windows": [[adc..32], ...]} on stdin, print numpy normalize + centered RMS.
        int8    - train a tiny classifier on SYNTHETIC, SEEDED vibration windows (a test fixture, NOT measured data),
                  convert to float and full-INT8 TFLite, evaluate, and verify the whole INT8 network against an independent,
                  chained fixed-point integer reference (T17). Runtime: host tf.lite.Interpreter, NOT TensorFlow Lite Micro."""
import json, os, sys, time
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")
import numpy as np
# TFLite prints INFO lines to fd 1; keep a private handle for the JSON result and send everything else to stderr.
OUT = os.fdopen(os.dup(1), "w"); os.dup2(2, 1)

def normalize(raw): return np.asarray(raw, dtype=np.float64) / 4095.0 * 2.0 - 1.0
def centered_rms(x): x = np.asarray(x, np.float64); return float(np.sqrt(np.mean((x - x.mean()) ** 2)))

def oracle():
    spec = json.load(sys.stdin)
    out = [{"normalized": normalize(w).tolist(), "rms": centered_rms(normalize(w))} for w in spec["windows"]]
    json.dump({"engine": f"numpy {np.__version__}", "results": out}, OUT)

def features(raw_windows):
    f = []
    for w in raw_windows:
        x = normalize(w); xc = x - x.mean()
        f.append([centered_rms(x), float(np.max(np.abs(xc)))])
    return np.asarray(f, np.float32)

def synth(rng, n):
    """Seeded synthetic windows: class 0 = low-amplitude vibration, class 1 = high amplitude + impulses."""
    t = np.arange(32); X, y = [], []
    for i in range(n):
        k = i % 2; amp = rng.uniform(0.02, 0.18) if k == 0 else rng.uniform(0.15, 0.6)
        sig = amp * np.sin(2 * np.pi * rng.uniform(2, 8) * t / 32 + rng.uniform(0, 6.28)) + rng.normal(0, 0.03, 32)
        if k == 1 and rng.random() < 0.5: sig[rng.integers(0, 32)] += rng.uniform(0.3, 0.6)
        raw = np.clip(np.round((sig + rng.uniform(-0.1, 0.1) + 1) / 2 * 4095), 0, 4095).astype(int)
        X.append(raw); y.append(k)
    return np.asarray(X), np.asarray(y, np.float32)

# ---- Independent integer reference (T17) ----------------------------------------------------------------------------
# Written from the published TFLite reference algorithm (tensorflow/lite/kernels/internal/quantization_util.cc
# QuantizeMultiplier; common.h MultiplyByQuantizedMultiplier with gemmlowp SaturatingRoundingDoublingHighMul and
# RoundingDivideByPOT, the default "double rounding" build). Pure Python integers; no interpreter data is used.
I32_MIN, I32_MAX = -(1 << 31), (1 << 31) - 1

def quantize_multiplier(m):
    """real multiplier -> (int32 mantissa q in [2^30, 2^31), shift) with m ~= q * 2^(shift-31)."""
    if m == 0.0: return 0, 0
    mant, shift = np.frexp(m)                       # m = mant * 2^shift, mant in [0.5, 1)
    q = int(round(float(mant) * (1 << 31)))         # C++ TfLiteRound: half away from zero (mant > 0)
    if q == (1 << 31): q //= 2; shift += 1
    if shift < -31: return 0, 0
    return q, int(shift)

def srdhm(a, b):
    """gemmlowp SaturatingRoundingDoublingHighMul for int32 a, b."""
    if a == b == I32_MIN: return I32_MAX
    ab = a * b; nudge = (1 << 30) if ab >= 0 else 1 - (1 << 30)
    v = ab + nudge
    q = abs(v) >> 31; q = q if v >= 0 else -q      # C++ integer division truncates toward zero
    return q

def rdbpot(x, e):
    """gemmlowp RoundingDivideByPOT: round half away from zero."""
    if e == 0: return x
    mask = (1 << e) - 1; rem = x & mask; thr = (mask >> 1) + (1 if x < 0 else 0)
    return (x >> e) + (1 if rem > thr else 0)

def mbqm(x, q, shift):
    """MultiplyByQuantizedMultiplier (double rounding)."""
    left = shift if shift > 0 else 0; right = -shift if shift < 0 else 0
    return rdbpot(srdhm(x * (1 << left), q), right)

def mbqm_single(x, q, shift):
    """MultiplyByQuantizedMultiplier, TFLITE_SINGLE_ROUNDING build: (x*q + 2^(30-shift)) >> (31-shift), i.e. one rounding,
    ties toward +inf. Measured on TF 2.22 (BUILTIN_REF kernels): this variant matches exactly, the double-rounding variant
    does not (see "rounding_variants" in the report). Whether a given TFLite Micro build uses the same flag is NOT verified."""
    ts = 31 - shift
    return (x * q + (1 << (ts - 1))) >> ts

def fc_ref(x_q, x_zp, x_s, w_q, w_s, b_q, o_s, o_zp, relu, rounding="single"):
    """Integer FullyConnected for ONE sample: acc = sum((x - zp_x) * w) + b (int32), requantise per output channel, clamp."""
    w_s = np.atleast_1d(np.asarray(w_s, np.float64)); out = []
    for c in range(w_q.shape[0]):
        acc = int(sum((int(x_q[k]) - int(x_zp)) * int(w_q[c, k]) for k in range(w_q.shape[1]))) + int(b_q[c])
        assert I32_MIN <= acc <= I32_MAX, "int32 accumulator overflow"
        q, sh = quantize_multiplier(float(x_s) * float(w_s[c if len(w_s) > 1 else 0]) / float(o_s))
        v = (mbqm_single(acc, q, sh) if rounding == "single" else mbqm(acc, q, sh)) + int(o_zp)
        out.append(min(127, max(int(o_zp) if relu else -128, v)))
    return np.asarray(out, np.int64)

def requant_self_test():
    """Hand-computed rounding vectors. With shift 0 only SRDHM rounds: (a*b + nudge) / 2^31 truncated toward zero, nudge
    = 2^30 for ab >= 0 and 1 - 2^30 otherwise, so ties round UP (toward +inf): 1.5 -> 2 but -1.5 -> -1 (gemmlowp's known
    negative-tie asymmetry). RoundingDivideByPOT then rounds ties away from zero. NumPy's float round() goes to even."""
    q, sh = quantize_multiplier(0.5); assert (q, sh) == (1 << 30, 0), (q, sh)
    for acc, want in [(3, 2), (-3, -1), (1, 1), (-1, 0), (5, 3), (-5, -2), (4, 2)]: assert mbqm(acc, q, sh) == want, (acc, mbqm(acc, q, sh))
    q, sh = quantize_multiplier(0.25)                 # (2^30, -1): x/4; double rounding sends -0.5 -> -1, -1.5 -> -2
    for acc, want in [(2, 1), (-2, -1), (6, 2), (-6, -2), (7, 2)]: assert mbqm(acc, q, sh) == want, (acc, mbqm(acc, q, sh))
    # single rounding: floor(x/4 + 1/2), ties toward +inf: -0.5 -> 0, -1.5 -> -1 (distinguishes the two builds)
    for acc, want in [(2, 1), (-2, 0), (6, 2), (-6, -1), (7, 2), (3, 1), (-3, -1)]: assert mbqm_single(acc, q, sh) == want, (acc, mbqm_single(acc, q, sh))
    assert [float(np.round(v)) for v in (0.5, 1.5, 2.5)] == [0.0, 2.0, 2.0]  # why the old float reference needed +-1 LSB
    return "ok"

def c_arr(name, ctype, vals): return f"static const {ctype} {name}[{len(vals)}] = {{{', '.join(str(int(v)) for v in vals)}}};"

def emit_deploy(layers, s_in, z_in, chain, Xte, odet):
    """Deployment step of Exp 14: turn the SAME full-INT8 TFLite network into a self-contained C header (weights, int32 biases, per-channel
    int32 multipliers + shifts, zero points) and an integer-only `les_infer`, plus test vectors whose expected outputs come from the independent
    chained fixed-point reference. The header uses the single-rounding requantisation measured to match TF's reference kernels. It is a
    hand-written C port of that reference, NOT TensorFlow Lite Micro; the sketch that includes it must reproduce `expected` exactly."""
    out = ["// Generated by LES workers/ml/tinyml.py export. Model trained on SYNTHETIC seeded vibration windows (a fixture, NOT measured data).",
           "// Integer-only INT8 inference: acc = sum((x - x_zp) * w) + bias; y = clamp(((acc * M + 2^(30-S)) >> (31-S)) + o_zp).", "#pragma once", "#include <stdint.h>", "#include <math.h>"]
    for li, L in enumerate(layers):
        ws = np.atleast_1d(np.asarray(L["w_s"], np.float64)); qs = [quantize_multiplier(float(L["x_s"]) * float(ws[c if len(ws) > 1 else 0]) / float(L["o_s"])) for c in range(L["w_q"].shape[0])]
        out += [f"#define L{li}_IN {L['w_q'].shape[1]}", f"#define L{li}_OUT {L['w_q'].shape[0]}", f"#define L{li}_XZP {L['x_zp']}", f"#define L{li}_OZP {L['o_zp']}",
                c_arr(f"L{li}_W", "int8_t", L["w_q"].ravel()), c_arr(f"L{li}_B", "int32_t", L["b_q"]), c_arr(f"L{li}_M", "int32_t", [q for q, _ in qs]), c_arr(f"L{li}_S", "int8_t", [sh for _, sh in qs])]
    n = len(layers)
    out += [f"#define LES_N_LAYERS {n}", f"#define LES_IN L0_IN", f"#define LES_OUT L{n-1}_OUT", f"static const float LES_IN_SCALE = {float(np.float32(s_in)):.9g}f;", f"static const float LES_IN_ZP = {float(z_in):.1f}f;",
            """static inline int8_t les_quantize(float x) { float v = x / LES_IN_SCALE + LES_IN_ZP; int32_t q = (int32_t)(v < 0 ? -floorf(-v + 0.5f) : floorf(v + 0.5f)); return (int8_t)(q < -128 ? -128 : q > 127 ? 127 : q); }
static inline int8_t les_layer_req(int32_t acc, int32_t m, int8_t s, int32_t ozp, int relu) {
  int ts = 31 - s; int64_t v = ((int64_t)acc * m + ((int64_t)1 << (ts - 1))) >> ts; v += ozp; int64_t lo = relu ? ozp : -128; return (int8_t)(v < lo ? lo : v > 127 ? 127 : v); }
static inline void les_fc(const int8_t* x, int nin, int xzp, const int8_t* w, const int32_t* b, const int32_t* m, const int8_t* s, int nout, int ozp, int relu, int8_t* y) {
  for (int c = 0; c < nout; c++) { int32_t acc = b[c]; for (int k = 0; k < nin; k++) acc += ((int32_t)x[k] - xzp) * (int32_t)w[c * nin + k]; y[c] = les_layer_req(acc, m[c], s[c], ozp, relu); } }"""]
    body = ["static inline void les_infer(const int8_t* x, int8_t* y) {", "  int8_t a[64]; const int8_t* in = x;"]
    for li in range(n):
        dst = "y" if li == n - 1 else "a"
        body.append(f"  les_fc(in, L{li}_IN, L{li}_XZP, L{li}_W, L{li}_B, L{li}_M, L{li}_S, L{li}_OUT, L{li}_OZP, {1 if li < n - 1 else 0}, {dst}); in = a;")
    body.append("}")
    vectors = []
    for x in list(Xte[:8]) + [np.asarray(v, np.float32) for v in ([0, 0], [10, 10], [-10, -10], [1e3, -1e3])]:
        xf = np.asarray(x, np.float32); v = xf / np.float32(s_in) + np.float32(z_in)
        xq = np.asarray([int(np.sign(t) * np.floor(abs(float(t)) + 0.5)) for t in v]); xq = np.clip(xq, -128, 127).astype(np.int8)
        vectors.append({"features": [float(f"{float(f):.9g}") for f in xf], "xq": xq.tolist(), "expected": [int(t) for t in chain(xq)]})
    json.dump({"header": "\n".join(out + body), "vectors": vectors, "output_quantization": {"scale": float(odet["quantization"][0]), "zero_point": int(odet["quantization"][1])},
               "data": "synthetic seeded fixture, not measurements", "runtime": "integer-only C port of the TFLite reference kernels; NOT TensorFlow Lite Micro"}, OUT)

def int8(export=False):
    import tensorflow as tf
    tf.keras.utils.set_random_seed(7); tf.config.experimental.enable_op_determinism()
    rng = np.random.default_rng(2026)
    Xtr_raw, ytr = synth(rng, 800); Xte_raw, yte = synth(rng, 400)
    Xtr, Xte = features(Xtr_raw), features(Xte_raw)
    m = tf.keras.Sequential([tf.keras.Input((2,)), tf.keras.layers.Dense(8, activation="relu"), tf.keras.layers.Dense(1)])
    m.compile(optimizer=tf.keras.optimizers.Adam(0.05), loss=tf.keras.losses.BinaryCrossentropy(from_logits=True))
    m.fit(Xtr, ytr, epochs=60, batch_size=64, verbose=0)
    keras_logits = m.predict(Xte, verbose=0).ravel()

    conv = tf.lite.TFLiteConverter.from_keras_model(m); float_model = conv.convert()
    conv = tf.lite.TFLiteConverter.from_keras_model(m)
    conv.optimizations = [tf.lite.Optimize.DEFAULT]
    conv.representative_dataset = lambda: ([Xtr[i:i + 1]] for i in range(200))
    conv.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS_INT8]
    conv.inference_input_type = tf.int8; conv.inference_output_type = tf.int8
    int8_model = conv.convert()

    def run(model, X, quant):
        it = tf.lite.Interpreter(model_content=model, experimental_preserve_all_tensors=True); it.allocate_tensors()
        i, o = it.get_input_details()[0], it.get_output_details()[0]
        outs, t0 = [], time.perf_counter()
        for x in X:
            if quant:
                s, z = i["quantization"]; x = np.clip(np.round(x / s + z), -128, 127).astype(np.int8)
            it.set_tensor(i["index"], x[None, :]); it.invoke(); outs.append(it.get_tensor(o["index"]).ravel()[0])
        dt = (time.perf_counter() - t0) / len(X)
        outs = np.asarray(outs, np.float64)
        if quant: s, z = o["quantization"]; outs = (outs - z) * s
        return outs, dt, it, i

    f_out, f_lat, _, _ = run(float_model, Xte, False)
    q_out, q_lat, it, idet = run(int8_model, Xte, True)

    # ---- T17 checks: model structure and quantisation parameters (TFLite int8 quantisation spec) ----
    # The default interpreter runs through the XNNPACK delegate ("DELEGATE" nodes). TFLite Micro never uses XNNPACK, so the
    # structural checks and the exact reference comparison use TFLite's REFERENCE builtin kernels; the default path is
    # compared too and reported separately.
    it_default = it
    it = tf.lite.Interpreter(model_content=int8_model, experimental_preserve_all_tensors=True,
                             experimental_op_resolver_type=tf.lite.experimental.OpResolverType.BUILTIN_REF)
    it.allocate_tensors(); idet = it.get_input_details()[0]
    op_names = [op["op_name"] for op in it._get_ops_details()]
    tens = {t["index"]: t for t in it.get_tensor_details()}
    ops = [op for op in it._get_ops_details() if op["op_name"] == "FULLY_CONNECTED"]
    odet = it.get_output_details()[0]
    s_in, z_in = idet["quantization"]
    layers = []
    for li, op in enumerate(ops):
        xi, wi, bi = op["inputs"][:3]; oi = op["outputs"][0]; tx, tw, tb, to = tens[xi], tens[wi], tens[bi], tens[oi]
        ws = np.asarray(tw["quantization_parameters"]["scales"], np.float64); bs = np.asarray(tb["quantization_parameters"]["scales"], np.float64)
        xs = tx["quantization_parameters"]["scales"][0]
        layers.append({"x": xi, "w_q": it.get_tensor(wi).astype(np.int64), "w_s": ws, "b_q": it.get_tensor(bi).astype(np.int64),
                       "o_s": to["quantization_parameters"]["scales"][0], "o_zp": int(to["quantization_parameters"]["zero_points"][0]),
                       "x_s": xs, "x_zp": int(tx["quantization_parameters"]["zero_points"][0]), "out": oi,
                       "check": {"layer": li, "weight_dtype": tw["dtype"].__name__, "bias_dtype": tb["dtype"].__name__, "out_dtype": to["dtype"].__name__,
                                 "weight_scales": int(len(ws)), "weight_zero_points_all_zero": bool(np.all(np.asarray(tw["quantization_parameters"]["zero_points"]) == 0)),
                                 "bias_zero_points_all_zero": bool(np.all(np.asarray(tb["quantization_parameters"]["zero_points"]) == 0)),
                                 "bias_scale_rel_err": float(np.max(np.abs(bs - xs * ws) / (xs * ws)))}})

    # ---- T17 chained end-to-end reference: from the quantised input only; layer 2 consumes OUR layer-1 output ----
    def chain(xq, rounding="single"):
        v = np.asarray(xq, np.int64)
        for li, L in enumerate(layers):
            v = fc_ref(v, L["x_zp"], L["x_s"], L["w_q"], L["w_s"], L["b_q"], L["o_s"], L["o_zp"], relu=(li < len(layers) - 1), rounding=rounding)
        return v
    if export:
        return emit_deploy(layers, s_in, z_in, chain, Xte, odet)
    probe = list(Xte) + [np.asarray(v, np.float32) for v in ([0, 0], [10, 10], [-10, -10], [1e3, -1e3], [-1e3, 1e3])]  # saturating extremes
    mismatches, sat_probe, first_bad, dflt_diff, dflt_mism, dbl_mism = 0, 0, None, 0, 0, 0
    for x in probe:
        xq_unclipped = np.round(x / s_in + z_in); sat_probe += int(np.any((xq_unclipped < -128) | (xq_unclipped > 127)))
        xq = np.clip(xq_unclipped, -128, 127).astype(np.int8)
        it.set_tensor(idet["index"], xq[None, :]); it.invoke()
        got = it.get_tensor(odet["index"]).astype(np.int64).ravel(); want = chain(xq)
        it_default.set_tensor(it_default.get_input_details()[0]["index"], xq[None, :]); it_default.invoke()
        got_d = it_default.get_tensor(it_default.get_output_details()[0]["index"]).astype(np.int64).ravel()
        dflt_diff = max(dflt_diff, int(np.max(np.abs(got_d - want)))); dflt_mism += int(not np.array_equal(got_d, want))
        dbl_mism += int(not np.array_equal(got, chain(xq, "double")))
        if not np.array_equal(got, want):
            mismatches += 1
            if first_bad is None: first_bad = {"input_q": xq.tolist(), "interpreter": got.tolist(), "reference": want.tolist()}
    xq_all = np.round(Xte / s_in + z_in); saturated = int(np.sum((xq_all < -128) | (xq_all > 127)))
    checks = [L["check"] for L in layers]
    worst_i = int(np.argmax(np.abs(q_out - f_out)))

    acc = lambda z: float(np.mean((z > 0).astype(np.float32) == yte))
    json.dump({
        "runtime": f"host tf.lite.Interpreter (TensorFlow {tf.__version__}); NOT TFLite Micro", "data": "synthetic seeded fixture, not measurements",
        "sizes_bytes": {"float": len(float_model), "int8": len(int8_model)},
        "input_dtype": str(idet["dtype"].__name__), "output_dtype": str(odet["dtype"].__name__), "ops": op_names,
        "output_quantization": {"scale": float(odet["quantization"][0]), "zero_point": int(odet["quantization"][1])},
        "synthetic_fixture_accuracy": {"note": "accuracy on SEEDED SYNTHETIC windows; says nothing about real vibration data",
                                       "keras": acc(keras_logits), "tflite_float": acc(f_out), "tflite_int8": acc(q_out)},
        "requant_self_test": requant_self_test(),
        "chained_reference": {"kernels": "TFLite BUILTIN_REF (reference kernels)", "samples": len(probe), "saturating_probes": sat_probe, "mismatches": mismatches, "first_mismatch": first_bad},
        "rounding_variants": {"single_rounding_mismatches": mismatches, "double_rounding_mismatches": dbl_mism, "samples": len(probe)},
        "default_interpreter_path": {"ops": [op["op_name"] for op in it_default._get_ops_details()], "mismatches_vs_reference": dflt_mism, "max_lsb_diff": dflt_diff},
        "float_vs_keras_max_abs": float(np.max(np.abs(f_out - keras_logits))),
        "int8_vs_float_logit_err": {"max_abs": float(np.max(np.abs(q_out - f_out))), "mean_abs": float(np.mean(np.abs(q_out - f_out)))},
        "decision_agreement_int8_vs_float": float(np.mean((q_out > 0) == (f_out > 0))),
        "host_latency_us": {"float": f_lat * 1e6, "int8": q_lat * 1e6},
        "input_values_saturating_int8": saturated, "input_range_test": [float(Xte.min()), float(Xte.max())], "input_range_calibration": [float(Xtr[:200].min()), float(Xtr[:200].max())],
        "worst_case": {"features": Xte[worst_i].tolist(), "float_logit": float(f_out[worst_i]), "int8_logit": float(q_out[worst_i])},
        "int8_layer_checks": checks}, OUT)

if __name__ == "__main__":
    {"oracle": oracle, "int8": int8, "export": lambda: int8(True)}[sys.argv[1]]()
