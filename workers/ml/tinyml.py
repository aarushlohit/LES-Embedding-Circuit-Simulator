#!/usr/bin/env python3
"""LES TinyML feasibility worker (Exp 13/14/15). Created by AarushLohit.
Modes:  oracle  - read {"windows": [[adc..32], ...]} on stdin, print numpy normalize + centered RMS.
        int8    - train a tiny classifier on SYNTHETIC, SEEDED vibration windows (a test fixture, NOT measured data),
                  convert to float and full-INT8 TFLite, evaluate, and verify INT8 kernels against an independent
                  numpy integer reference. Runtime: host tf.lite.Interpreter, NOT TensorFlow Lite Micro."""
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

def int8_fc_reference(x_q, x_zp, x_s, w_q, w_s, b_q, o_s, o_zp, relu):
    """Independent integer FullyConnected: acc=int32 sum((x-zp)*w)+b; requantize; clamp. Per-channel or per-tensor w_s."""
    acc = (x_q.astype(np.int64) - x_zp) @ w_q.astype(np.int64).T + b_q.astype(np.int64)
    real = acc * (x_s * np.asarray(w_s, np.float64) / o_s)
    q = np.round(real) + o_zp                      # float requantization; TFLite uses fixed-point -> allow +/-1 LSB
    lo = o_zp if relu else -128
    return np.clip(q, lo, 127).astype(np.int64)

def int8():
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

    # Layer-by-layer integer verification on EVERY test sample (tensors preserved after each invoke)
    ops = [op for op in it._get_ops_details() if op["op_name"] == "FULLY_CONNECTED"]
    tens = {t["index"]: t for t in it.get_tensor_details()}
    s_in, z_in = idet["quantization"]
    xq_all = np.round(Xte / s_in + z_in); saturated = int(np.sum((xq_all < -128) | (xq_all > 127)))
    worst = {}
    for x in Xte:
        it.set_tensor(idet["index"], np.clip(np.round(x / s_in + z_in), -128, 127).astype(np.int8)[None, :]); it.invoke()
        for li, op in enumerate(ops):
            xi, wi, bi = op["inputs"][:3]; oi = op["outputs"][0]; tx, tw, to = tens[xi], tens[wi], tens[oi]
            ref = int8_fc_reference(it.get_tensor(xi).reshape(1, -1), tx["quantization_parameters"]["zero_points"][0], tx["quantization_parameters"]["scales"][0],
                                    it.get_tensor(wi), tw["quantization_parameters"]["scales"], it.get_tensor(bi),
                                    to["quantization_parameters"]["scales"][0], to["quantization_parameters"]["zero_points"][0], relu=(li < len(ops) - 1))
            worst[li] = max(worst.get(li, 0), int(np.max(np.abs(it.get_tensor(oi).astype(np.int64).reshape(ref.shape) - ref))))
    checks = []
    for li, op in enumerate(ops):
        xi, wi, bi = op["inputs"][:3]; oi = op["outputs"][0]
        tx, tw, tb, to = tens[xi], tens[wi], tens[bi], tens[oi]
        checks.append({"layer": li, "dtype": str(tw["dtype"].__name__), "weight_scales": len(tw["quantization_parameters"]["scales"]),
                       "samples": len(Xte), "max_lsb_diff": worst[li]})
    worst_i = int(np.argmax(np.abs(q_out - f_out)))

    acc = lambda z: float(np.mean((z > 0).astype(np.float32) == yte))
    json.dump({
        "runtime": f"host tf.lite.Interpreter (TensorFlow {tf.__version__}); NOT TFLite Micro", "data": "synthetic seeded fixture, not measurements",
        "sizes_bytes": {"float": len(float_model), "int8": len(int8_model)},
        "input_dtype": str(idet["dtype"].__name__),
        "accuracy": {"keras": acc(keras_logits), "tflite_float": acc(f_out), "tflite_int8": acc(q_out)},
        "float_vs_keras_max_abs": float(np.max(np.abs(f_out - keras_logits))),
        "int8_vs_float_logit_err": {"max_abs": float(np.max(np.abs(q_out - f_out))), "mean_abs": float(np.mean(np.abs(q_out - f_out)))},
        "decision_agreement_int8_vs_float": float(np.mean((q_out > 0) == (f_out > 0))),
        "host_latency_us": {"float": f_lat * 1e6, "int8": q_lat * 1e6},
        "input_values_saturating_int8": saturated, "input_range_test": [float(Xte.min()), float(Xte.max())], "input_range_calibration": [float(Xtr[:200].min()), float(Xtr[:200].max())],
        "worst_case": {"features": Xte[worst_i].tolist(), "float_logit": float(f_out[worst_i]), "int8_logit": float(q_out[worst_i])},
        "int8_kernel_checks": checks}, OUT)

if __name__ == "__main__":
    {"oracle": oracle, "int8": int8}[sys.argv[1]]()
