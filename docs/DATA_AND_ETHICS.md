# Data card, annotations and ethics

## Data card

| Field | Value |
|---|---|
| Dataset | `prototype/data/scenarios.json` |
| Size | 6 scenarios × 1,440 minute records = 8,640 records |
| Modalities | Simulated radar-derived presence, room, motion, breathing rate, heart rate, sleep flag, fall probability |
| Labels | 4 annotated events + 2 negative-control days |
| Annotation file | `prototype/data/ground_truth.csv` |
| Generation | `tools/generate_simulated_data.py`, seed `20261221` |
| Real people | 0 |
| Real radar recordings | 0 |
| Intended use | Hackathon demo, UX evaluation, pipeline testing |
| Out-of-scope use | Clinical decisions, diagnosis, triage, monitoring a real person |
| License | MIT (code and data) |

### Scenarios

| ID | Scenario | Labeled event | Purpose |
|---|---|---|---|
| `normal` | A normal day | none | Negative control |
| `fall` | Night bathroom fall, 25-minute long lie | fall, critical | Core demo |
| `inactivity` | 150 minutes in the bedroom during the day | prolonged inactivity, critical | Neurological / mobility concern |
| `respiratory` | 18 minutes of tachypnea during sleep | respiratory anomaly, warning | Vital-sign anomaly |
| `wandering` | Three night bathroom trips + 12 minutes of wandering | night wandering, warning | Dementia / confusion pattern |
| `adl` | Exercise, bending, lying on the sofa | none | False-alarm stress test |

## Annotation protocol

- The simulator writes event start/end, type, severity and a human-readable note.
- The detector only receives the minute-level feature rows. It never reads `ground_truth`.
- Scenario-level scoring matches a detected alert to a labeled event of the same type within a **±10 minute** window.
- Negative-control days are labeled as containing no events. Any alert on those days counts as a false positive.
- Fall-like ADL candidates that cross the model threshold but fail the immobility guard are counted separately as **rejected candidates**, not as false alerts.
- The annotation sheet is visible in the app (Day timeline → Ground-truth annotation sheet) and in `ground_truth.csv`.
- The minute-level `fall` feature in `scenarios.json` is written by the simulator's event script, not predicted per minute by the classifier. The logistic regression runs on the 10 Hz radar motion trace at the alert moment (`tracePrediction` in `app.js`, predictions exported in `fall_model.json`). The 4/4 scenario match therefore tests the alert and escalation loop, not per-minute detection accuracy.

### Limits of the labels

All scenario timestamps are in UTC+8.

The labels are authored by the same person who authored the simulator. They test whether the detection rules behave as intended; they do **not** estimate performance on real older adults. The 100% scenario-level precision/recall on 4 events is a functional check, not evidence of generalization. The fall classifier's held-out synthetic metrics (precision 0.947, recall 0.931) are reported separately and are also synthetic.

## Privacy design

| Risk | Mitigation |
|---|---|
| Camera in bedroom/bathroom | No camera or microphone; mmWave point cloud only |
| Raw signal interception | Raw radar stays on the home hub; only minute aggregates and alerts are uploaded |
| Re-identification from aggregates | No names, faces, audio or raw waveforms in the upload; resident ID is a pseudonym |
| LLM data leakage | LLM receives structured evidence only; no raw signal, no free-text diary |
| Unauthorised caregiver access | Role-based access, audit log and revocation are required for deployment (not implemented in the demo) |
| Function creep | Explicit consent per data type; no advertising, insurance or employment use |

## Consent and deployment checklist

Before any real deployment:

1. Informed consent from the resident, in plain language, with the ability to withdraw.
2. Separate consent for family notifications and community responder access.
3. Data-protection impact assessment and a named data controller.
4. Retention policy: raw data discarded on the hub; aggregates retained for a defined period.
5. Access audit and a process to correct or delete data.
6. False-alarm response protocol and a named human contact.
7. Clinical advisor review of thresholds and alert wording.
8. Ethics review for any pilot that involves a vulnerable population.

## LLM guardrails

- System prompt: not a doctor; no diagnosis; no medication or dosage; cite evidence; state uncertainty; one concrete next action.
- Input: structured evidence JSON only.
- Output: fixed JSON schema with `summary`, `risk_level`, `evidence`, `recommended_action`, `disclaimer`.
- No raw radar, audio, video or free-text health diary is sent.
- The visible demo uses a deterministic offline narration engine, so no data leaves the browser.
- A production deployment should log prompts and outputs, rate-limit, and keep a human in the loop.

## Bias and fairness

- mmWave sensing can be affected by body size, mobility aids, clothing and room layout. A model trained on one body type or home may not generalize.
- Breathing and heart-rate estimates can be unreliable with arrhythmia, shallow breathing or unusual chest motion.
- The current prototype does not model skin tone (radar is not optical), but it does assume a single occupant with a typical gait.
- A pilot must include people with different mobility, cognition, housing and language needs, and must measure false alarms across groups.
- The UI is bilingual (English / Chinese) but has not been tested with older adults; font size, contrast and wording need usability testing.

## What the prototype does not claim

- It is not a medical device.
- It does not diagnose falls, stroke, infection, sleep apnea or any condition.
- It does not replace clinicians, emergency services or family judgement.
- It has not been validated on real people or real radar hardware.
