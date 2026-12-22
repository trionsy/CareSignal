# Simulated data

Everything here is synthetic. No real person, home or radar recording is represented.

| File | Description |
|---|---|
| `scenarios.json` | 6 scenarios × 1,440 minute records (8,640 total) plus 4 ground-truth events and one 10 Hz fall trace. |
| `ground_truth.csv` | Human-readable annotation sheet. The detector never reads this file. |
| `fall_model.json` | Exported logistic-regression scaler/weights, threshold, held-out metrics and trace predictions. |

## `minutes[]` schema

| Key | Meaning |
|---|---|
| `t` | Minute index, 0–1439, from 2026-12-21 00:00 +08:00 |
| `room` | `BR`, `LR`, `KT`, `BA`, `EN` or `OUT` |
| `presence` | 1 if the resident is home |
| `motion` | Normalised motion energy (0–1) |
| `br` | Radar-derived breathing rate (breaths/min; JSON key kept as `breathing_rpm`) |
| `hr` | Radar-derived heart rate (bpm) |
| `sleep` | 1 if classified as asleep |
| `fall` | Minute-level fall probability (0–1), simulated |
| `act` | Activity label used by the simulator |
| `since` | Minutes since the last room change |

`ground_truth[]` events use `type`, `start`, `end`, `severity`, `label_en`, `label_zh`, `note_en`, `note_zh`.

## Regenerate

```bash
python -I tools/generate_simulated_data.py
python -I tools/train_fall_model.py
```

Seed: `20261221`. Re-running produces identical files.

## Do not

Do not use this data to train or evaluate a clinical model. It exists to exercise the product loop and to make the demo's assumptions inspectable.
