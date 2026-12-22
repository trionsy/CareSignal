#!/usr/bin/env python3
"""Train a tiny, interpretable fall classifier on synthetic radar features.

The model is a logistic regression over three physically meaningful,
non-collinear features:

    downward speed (m/s, absolute)
    floor point-cloud ratio
    post-impact immobility (s)

It is exported to JSON and executed in the browser (no server, no cloud).

This is a hackathon prototype trained on simulated data. It is NOT a medical
device and has not been clinically validated.

Usage:
    python -I tools/train_fall_model.py
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix, precision_recall_fscore_support, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "prototype" / "data" / "fall_model.json"
TRACE = ROOT / "prototype" / "data" / "scenarios.json"

FEATURES = [
    "downward_speed_mps",
    "floor_ratio",
    "post_impact_immobility_s",
]

# class -> (n, downward speed abs, floor ratio, immobility s)
CLASSES = {
    "fall":        (900, (1.5, 4.6), (0.55, 1.00), (5, 30)),
    "bend":        (500, (0.20, 1.10), (0.02, 0.22), (0, 3)),
    "sit_down":    (500, (0.15, 0.70), (0.00, 0.16), (0, 2)),
    "lie_on_sofa": (450, (0.10, 0.40), (0.15, 0.50), (2, 9)),
    "walk":        (450, (0.03, 0.35), (0.00, 0.06), (0, 0)),
    "pick_object": (450, (0.40, 1.20), (0.10, 0.38), (0, 2)),
}


def sample(n, spec, rng):
    return np.column_stack([rng.uniform(lo, hi, n) for lo, hi in spec])


def trace_features(trace):
    h = np.array(trace["height_m"])
    v = np.array(trace["vertical_velocity_mps"])
    f = np.array(trace["floor_ratio"])
    hz = trace["hz"]
    impact_idx = int(np.argmax(trace["impact_g"]))
    down_speed = abs(float(v[: impact_idx + 1].min()))
    floor = float(f[impact_idx:].max())
    # Skip the impact frame and its short settling ring-down.
    after = np.abs(v[min(len(v), impact_idx + 5):])
    immobile = 0
    for value in after:
        if value < 0.05:
            immobile += 1
        else:
            break
    immobility_s = min(30.0, immobile / hz)
    return np.array([[down_speed, floor, immobility_s]])


def main():
    rng = np.random.default_rng(20261221)
    X_parts, y_parts = [], []
    for name, (n, *spec) in CLASSES.items():
        X_parts.append(sample(n, spec, rng))
        y_parts.append(np.full(n, 1 if name == "fall" else 0))

    # Hard cases: slow falls that look like kneeling, and fast bends that look
    # like falls. Keeps the reported metrics honest instead of linearly perfect.
    X_parts.append(sample(260, [(0.80, 1.70), (0.25, 0.55), (0, 4)], rng))
    y_parts.append(np.ones(260))
    X_parts.append(sample(380, [(0.60, 1.40), (0.15, 0.45), (0, 3)], rng))
    y_parts.append(np.zeros(380))

    X = np.vstack(X_parts)
    y = np.concatenate(y_parts)

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.25, random_state=20261221, stratify=y
    )
    scaler = StandardScaler().fit(X_train)
    clf = LogisticRegression(max_iter=3000, class_weight="balanced", random_state=20261221)
    clf.fit(scaler.transform(X_train), y_train)

    prob = clf.predict_proba(scaler.transform(X_test))[:, 1]
    pred = (prob >= 0.7).astype(int)
    precision, recall, f1, _ = precision_recall_fscore_support(
        y_test, pred, average="binary", zero_division=0
    )
    cm = confusion_matrix(y_test, pred).tolist()
    auc = roc_auc_score(y_test, prob)

    trace_probs = {}
    if TRACE.exists():
        data = json.loads(TRACE.read_text(encoding="utf-8"))
        for s in data["scenarios"]:
            if s.get("fall_trace"):
                fx = trace_features(s["fall_trace"])
                p = clf.predict_proba(scaler.transform(fx))[0, 1]
                trace_probs[s["id"]] = {
                    "features": [round(float(v), 3) for v in fx[0]],
                    "probability": round(float(p), 4),
                }

    model = {
        "name": "CareSignal fall classifier",
        "version": "1.1.0",
        "type": "logistic_regression",
        "trained_on": "synthetic 60 GHz radar features",
        "not_clinically_validated": True,
        "features": FEATURES,
        "feature_labels_en": [
            "Downward speed (m/s)", "Floor point-cloud ratio", "Post-impact immobility (s)",
        ],
        "feature_labels_zh": [
            "下落速度（米/秒）", "地面点云占比", "落地后静止时长（秒）",
        ],
        "mean": [round(float(v), 6) for v in scaler.mean_],
        "scale": [round(float(v), 6) for v in scaler.scale_],
        "coef": [round(float(v), 6) for v in clf.coef_[0]],
        "intercept": round(float(clf.intercept_[0]), 6),
        "threshold": 0.7,
        "metrics": {
            "test_samples": int(len(y_test)),
            "precision": round(float(precision), 4),
            "recall": round(float(recall), 4),
            "f1": round(float(f1), 4),
            "roc_auc": round(float(auc), 4),
            "confusion_matrix": cm,
        },
        "trace_predictions": trace_probs,
        "notes_en": f"Trained on {len(y):,} synthetic feature vectors from 6 activity classes, "
                    "including deliberately ambiguous hard cases. Metrics are on a held-out "
                    "synthetic split, not on real older adults. Height drop and impact are "
                    "reported to the caregiver for context but are not model inputs.",
        "notes_zh": f"基于 6 类日常动作的 {len(y):,} 条模拟特征训练（含刻意加入的难例）；"
                    "指标来自模拟留出集，并非真实老人数据。高度下降与冲击仅用于向家属展示，"
                    "不作为模型输入。",
    }
    OUT.write_text(json.dumps(model, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"wrote {OUT}")
    print(json.dumps(model["metrics"], indent=2))
    print("coef:", model["coef"], "intercept:", model["intercept"])
    print("trace predictions:", json.dumps(trace_probs, indent=2))


if __name__ == "__main__":
    main()
