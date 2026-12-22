# CareSignal · 安邻智护

**Non-contact, privacy-preserving health monitoring for older adults living alone.**

ForgeHacks December 2026 · Track: **AI for Social Good** · Built 20–22 December 2026

> Hackathon prototype. Every number in the demo is simulated. Not a medical device.

![CareSignal live view](screenshots/live_en.png)

![Day timeline with ground-truth annotations](screenshots/timeline_en.png)

![Model and data card](screenshots/model_en.png)

---

## The problem

Millions of older adults live alone. A fall at 3 a.m., a stroke that makes it impossible to reach the phone, or a breathing problem during sleep can go unnoticed for hours. The "long lie" after a fall is what turns a bad night into a permanent loss of independence.

Cameras are refused in bedrooms and bathrooms. Wearables are often forgotten, uncharged, or felt as a stigma. Care homes have staff; a solo household has nobody on the night shift.

## The idea

CareSignal uses **60 GHz mmWave radar** to sense presence, motion, breathing and heart rate **without a camera, microphone or wearable**. A small home hub extracts features locally; only one-minute aggregates and alerts leave the home.

When something looks wrong, the system does not simply sound an alarm. It:

1. asks the resident to respond through a two-way voice check;
2. notifies the family with a plain-language brief and the evidence behind it;
3. dispatches a community responder if nobody answers.

The escalation stops at the first human response.

## How this differs from existing products

Non-contact radar monitoring is an existing category — commercial systems such as [Vayyar Care](https://www.vayyar.com/care/) already offer camera-free, audio-free resident monitoring with immediate fall alerts for care facilities. CareSignal does not claim a new sensing modality or better accuracy. Its difference is the **inspectable evidence chain** (fixed documented fusion weights, per-term contributions, rejected-ADL reasons visible to the caregiver), the **escalation that stops at the first human response**, and a **community-worker response queue** for the Chinese home-care context — all in a small, open, zero-dependency prototype.

## What is in this repository

| Path | What it is |
|---|---|
| `prototype/` | The demo web app. Zero dependencies, zero build step. |
| `index.html` | GitHub Pages entry point; redirects to `prototype/` and keeps query parameters. |
| `prototype/data/scenarios.json` | 6 simulated days, 8,640 minute-level records, 4 labeled events, 2 negative controls. |
| `prototype/data/ground_truth.csv` | The annotation sheet, written by the simulator and hidden from the detector. |
| `prototype/data/fall_model.json` | Exported logistic-regression weights, scaler, metrics and trace predictions. |
| `tools/generate_simulated_data.py` | Reproducible data generator (seed `20261221`). |
| `tools/train_fall_model.py` | Trains and exports the fall classifier. |
| `ai/llm_adapter.py` | Production adapter for Qwen / DeepSeek / GLM / Doubao. Not used by the offline demo. |
| `docs/PROJECT_DESCRIPTION_EN.md` | Written submission description. |
| `docs/SUBMISSION_CHECKLIST_zh.md` | Requirement audit and what is still missing. |
| `docs/DEMO_VIDEO_SCRIPT_EN.md` | Shot-by-shot, 3-minute video script. |
| `docs/DATA_AND_ETHICS.md` | Data card, annotation protocol, privacy, limitations. |
| `docs/DEPLOY_GITHUB_PAGES_zh.md` | 10-minute GitHub Pages deployment guide. |
| `screenshots/` | Captured at 1440 × 1000 from the running app. |

## Run the demo

```bash
cd prototype
python -m http.server 8080
```

Open <http://localhost:8080>. No npm, no build, no API key, no network calls.

**Live demo:** <https://trionsy.github.io/CareSignal/> — GitHub Pages, source = repository root; the root `index.html` redirects to the app. See `docs/DEPLOY_GITHUB_PAGES_zh.md`.

Useful deterministic states for recording or review:

- `/?scenario=fall&t=141&view=live` — the 02:20 fall alert
- `/?scenario=inactivity&t=660&view=alerts` — daytime inactivity escalation
- `/?scenario=fall&t=141&view=timeline` — 24-hour timeline with ground-truth bands
- `/?view=model` — architecture, model card and data card
- `/?lang=zh` — Chinese UI

Press **Play the day** (or space) to run the simulation. The default speed is 240×; the fall scenario starts at 02:08 and raises the alert at 02:20.

## The AI, layer by layer

CareSignal deliberately does **not** use an end-to-end black box. A solo household generates very little labeled data, and a caregiver needs to know *why* the phone rang at 3 a.m.

1. **Fall classifier** — logistic regression over three non-collinear radar features: downward speed, floor point-cloud ratio, and post-impact immobility. Trained on 3,890 synthetic feature vectors from six activity classes, including hard cases (slow falls, fast bends). Held-out synthetic test set: **precision 94.7%, recall 93.1%, F1 93.9%, ROC-AUC 99.5%** on 973 samples. It runs in the browser; the weights are in `fall_model.json`.
2. **Personal baselines** — 14 simulated days of wake/sleep, night bathroom visits, daytime room changes, breathing and heart rate. Thresholds are relative to the resident, not to a population average.
3. **Transparent risk fusion** — six weighted evidence terms (fall signature, low activity, breathing deviation, heart-rate deviation, night restlessness, room confinement). Every contribution is displayed in the UI. Weights are fixed and documented.
4. **Optional narration** — a China-hosted LLM (Qwen, DeepSeek, GLM or Doubao) turns *structured evidence* into a caregiver brief. It never sees raw radar, audio or video. The prompt forbids diagnosis, requires evidence and demands uncertainty. The live demo uses a deterministic offline narration engine so it works without a network; `ai/llm_adapter.py` is the production path.

**Model choices:** only China-hosted models are supported — Qwen (DashScope), DeepSeek, GLM (Zhipu) and Doubao (Volcengine). No GPT/OpenAI endpoints. The demo itself runs no external model at all.

## Evaluation

The demo is scored against its own annotations:

- **4 / 4** labeled events matched across 6 simulated days (fall, inactivity, respiratory, night wandering).
- **0** false alerts on the two simulated negative-control days (normal day, ADL stress test).
- **2** fall-like ADL candidates rejected by the immobility guard (against our own synthetic labels).

This is a functional check on six synthetic days, **not** a clinical evaluation. The simulator scripts the minute-level event stream, so the run tests alert plumbing and UI, not detection accuracy. The classifier is evaluated separately on held-out synthetic features, and the probability on the alert card comes from the exported regression running on the 10 Hz trace.

## Privacy and safety

- No camera, no microphone, no wearable.
- Raw radar stays on the home hub; only minute-level aggregates and alerts are uploaded.
- The LLM receives structured evidence only.
- The system never diagnoses or suggests medication.
- Deployment requires informed consent, data minimization, access audits and a false-alarm response process.

## Limitations

- 100% simulated data; no real radar hardware, real older adults or clinical validation.
- Six days and four events cannot demonstrate generalization.
- Single-occupant assumption; pets, fans, metal furniture and multiple residents can degrade mmWave sensing.
- Breathing and heart rate are phase estimates and can be unreliable with unusual chest motion or arrhythmia.
- The prototype is not a medical device and must not be used for care decisions.

## What was built during the hackathon

Everything in this repository was created between 20 and 22 December 2026 for ForgeHacks December 2026. There is no pre-existing codebase, and the project was not submitted to ForgeHacks Online 2026 in October.

## Next steps

- Pilot with 5–10 households through a community care organization, with a clinical advisor and an ethics review.
- Replace simulated features with recorded mmWave sessions, including hard negatives (pets, visitors, furniture moves).
- Add a caregiver mobile view and a weekly trend report.
- Calibrate per-home and measure false-alarm burden before claiming impact.

## License

MIT. See `LICENSE`.

## Team

- Solo participant (1 student). Member details are listed on the Devpost submission page.

## Demo video

- 2:29 walkthrough: <https://youtu.be/l6CU8dWPs2w> (also `demo/caresignal_demo.mp4`). All data shown is simulated.
