import json
import time
import warnings
from pathlib import Path

import joblib
import numpy as np

BASE_DIR = Path(__file__).resolve().parent
ARTIFACTS_DIR = BASE_DIR / "artifacts"
MODEL_PATH = ARTIFACTS_DIR / "random_forest_20f.pkl"
SCALER_PATH = ARTIFACTS_DIR / "scaler_20f.pkl"
OUTPUT_PATH = ARTIFACTS_DIR / "latency_benchmark.json"

model = joblib.load(MODEL_PATH)
model.n_jobs = 1
scaler = joblib.load(SCALER_PATH)

vector = np.array(
    [[65, 48, 0.05, 0.02, 1, 4, 0, 0, 2, 4, 0.15, 0, 240, 1, 0, 0.0, 0.2, 0, 0.85, 0]],
    dtype=np.float32,
)

with warnings.catch_warnings():
    warnings.simplefilter("ignore", category=UserWarning)
    scaled = scaler.transform(vector)

    for _ in range(200):
        model.predict_proba(scaled)

    N = 10_000
    t0 = time.perf_counter_ns()
    for _ in range(N):
        model.predict_proba(scaled)
    t1 = time.perf_counter_ns()
    model_ms = (t1 - t0) / N / 1_000_000

    t2 = time.perf_counter_ns()
    for _ in range(N):
        scaler.transform(vector)
    t3 = time.perf_counter_ns()
    scaler_ms = (t3 - t2) / N / 1_000_000

total_pipeline_ms = model_ms + scaler_ms

print(f"scaler.transform:     {scaler_ms:.4f} ms")
print(f"model.predict_proba:  {model_ms:.4f} ms")
print(f"full pipeline:        {total_pipeline_ms:.4f} ms")
print("paper claims:         0.73 ms")

result = {
    "scaler_ms": round(scaler_ms, 4),
    "model_inference_ms": round(model_ms, 4),
    "full_pipeline_ms": round(total_pipeline_ms, 4),
    "warmup_calls": 200,
    "benchmark_calls": N,
    "paper_claim_ms": 0.73,
    "method": "direct_model_call_no_http",
    "n_estimators": int(getattr(model, "n_estimators", 0)),
    "n_jobs_used_for_benchmark": int(getattr(model, "n_jobs", 1)),
    "vector_dtype": str(vector.dtype),
    "scaled_shape": list(scaled.shape),
}
OUTPUT_PATH.write_text(json.dumps(result, indent=2), encoding="utf-8")
print(f"Saved: {OUTPUT_PATH}")
