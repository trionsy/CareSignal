# CareSignal architecture

```mermaid
flowchart LR
  subgraph Home["Home (trust boundary)"]
    R1["60 GHz radar\nbedroom"] --> HUB
    R2["60 GHz radar\nliving room"] --> HUB
    R3["60 GHz radar\nbathroom"] --> HUB
    HUB["Edge hub\nfeature extraction\nfall model + baselines"] --> STORE[("Local ring buffer\nraw signals discarded")]
    HUB -->|"1-min aggregates + alerts"| CLOUD
  end
  subgraph Cloud["CareSignal service (optional)"]
    CLOUD["Alert service\nescalation state"] --> FAMILY["Family app"]
    CLOUD --> COMMUNITY["Community responder"]
    CLOUD -.->|"structured evidence only"| LLM["Domestic LLM\nQwen / DeepSeek / GLM / Doubao"]
    LLM -.->|"plain-language brief"| FAMILY
  end
  classDef edge fill:#e2f3ee,stroke:#0e7c6b,color:#17201d;
  classDef cloud fill:#fdf0da,stroke:#b26a00,color:#17201d;
  class HUB,R1,R2,R3 edge;
  class CLOUD,LLM,FAMILY,COMMUNITY cloud;
```

## Data flow

1. **Sense.** Each radar publishes a point cloud and phase estimate at 10–20 Hz.
2. **Extract.** The hub computes per-minute features: presence, room, motion energy, breathing rate, heart rate, sleep/awake, fall probability, time since room change.
3. **Discard.** Raw frames are not uploaded. The prototype stores only minute-level aggregates in `prototype/data/scenarios.json`.
4. **Detect.**
   - Fall: `P(fall) ≥ 0.70` **and** ≥ 2 minutes of post-impact immobility inside a 6-minute latch window.
   - Inactivity: ≥ 90 daytime minutes in the same room with motion < 0.045.
   - Respiratory: breathing at 24 breaths/min or higher for 6 consecutive minutes.
   - Night wandering: ≥ 3 bathroom entries inside a trailing 4-hour night window.
5. **Fuse.** Risk score:

   ```
   z = -3.6
       + 4.2 * fall
       + 2.2 * min(1.5, inactivity)
       + 1.8 * breathing_deviation
       + 0.8 * heart_deviation
       + 0.6 * night_restlessness
       + 0.5 * room_confinement

   risk = 100 / (1 + exp(-z))
   ```

   All terms are displayed in the UI; the weights are fixed.
6. **Escalate.** T+0 in-home voice check → T+1 family app + call → T+3 community responder. The chain stops at the first human response.
7. **Narrate.** Only structured evidence is sent to a China-hosted LLM. The output is constrained to JSON and must cite evidence; it cannot diagnose.

## Fall classifier

- Type: logistic regression.
- Inputs: absolute downward speed (m/s), floor point-cloud ratio, post-impact immobility (s), each standardized.
- Threshold: 0.70.
- Training: 3,890 synthetic vectors from six activity classes, including hard cases.
- Held-out synthetic test: 973 samples; precision 0.947, recall 0.931, F1 0.939, ROC-AUC 0.995.
- Export: `prototype/data/fall_model.json`; inference in `prototype/assets/app.js` (`tracePrediction`).

The classifier is deliberately small and interpretable. It is a screening signal, not a diagnosis, and it is always combined with the immobility guard.

## Prototype implementation

- Static HTML/CSS/JS; no framework, no build, no runtime dependencies.
- All inference is local; no network calls.
- Six scenarios, 8,640 minute records, 4 labeled events, 2 negative controls.
- Deterministic with seed `20261221`; regenerate with:

  ```bash
  python -I tools/generate_simulated_data.py
  python -I tools/train_fall_model.py
  ```

## Failure modes to test next

- Two occupants or a visitor in the home.
- Pets, robot vacuums, fans and moving curtains.
- Metal bed frames and furniture rearrangement.
- Slow syncope (fall without a fast descent).
- Shallow breathing or arrhythmia.
- Network loss between hub and family app.
- False alarms caused by atypical but safe routines.
