# Devpost submission fields — copy/paste draft

Replace every `[PLACEHOLDER]`. Do not submit with placeholders left in.

---

## Project name

CareSignal · 安邻智护

## Tagline (one line)

Non-contact, privacy-preserving health monitoring for older adults living alone.

## Track

**AI for Social Good**

## Short description (gallery, ~150 words)

CareSignal is a non-contact care layer for older adults who live alone. Three 60 GHz mmWave radar units sense presence, motion, breathing and heart rate — no camera, no microphone, no wearable. A home hub runs a compact, inspectable fall classifier and personal baselines; only one-minute aggregates and alerts leave the house. When something looks wrong, CareSignal escalates from an in-home voice check to a family notification and a community responder, and stops at the first human response. The demo runs six fully simulated days, including a night fall with a 25-minute long lie, prolonged inactivity, a breathing anomaly, night wandering and a false-alarm stress test. Every alert shows its evidence, and every simulated day is annotated so the detector can be scored. All data is synthetic; this is not a medical device.

## "Try it out" link

<https://trionsy.github.io/CareSignal/> — GitHub Pages; root redirects to `prototype/`.

## Video demo link

`[PUBLIC YOUTUBE OR VIMEO URL]` — must be public, ≤3:00.

## GitHub repository

<https://github.com/trionsy/CareSignal> — public repository.

## Built with

HTML, CSS, JavaScript, Python, NumPy, scikit-learn, mmWave signal simulation, edge AI, logistic regression, Qwen, DeepSeek, GLM, Doubao, accessibility, aging-in-place.

## How it differs from existing products

Radar-based care monitoring is an existing category (for example Vayyar Care offers camera-free, audio-free resident monitoring with immediate fall alerts for care facilities). CareSignal does not claim a new sensor or better accuracy. It differs in the inspectable evidence chain — fixed documented fusion weights, per-term contributions and rejected-ADL reasons shown to the caregiver — and in the escalation path (voice check, family brief, community responder queue) that stops at the first human response.

## Inspiration

Millions of older adults live alone, and the most dangerous moments are quiet: a fall in the bathroom, a stroke that makes it impossible to reach the phone, a breathing problem during sleep. Cameras are refused in the rooms where risk is highest, wearables are forgotten or felt as a stigma, and paid night care is out of reach for most solo households. We wanted a care layer that works without watching, and that gives a family a reason to act rather than a raw sensor graph.

## What it does

CareSignal uses 60 GHz mmWave radar to sense presence, motion, breathing and heart rate without a camera, microphone or wearable. The home hub detects falls, prolonged daytime inactivity, nocturnal breathing anomalies and night wandering, then fuses them into an inspectable risk score. Alerts escalate in order: in-home voice check, family app with a plain-language brief and the evidence, then a community responder. The demo lets you play a full simulated day, scrub to any minute, inspect the exact evidence behind an alert, view the radar motion trace behind the alert, acknowledge and dispatch a responder, and compare detections against the hidden ground-truth annotations.

## How we built it

- **Simulator:** a Python generator (seed `20261221`) creates six annotated days, 8,640 minute-level records and a CSV annotation sheet. The detector never reads the labels.
- **Fall model:** logistic regression over three non-collinear radar features (downward speed, floor point-cloud ratio, post-impact immobility), trained on 3,890 synthetic feature vectors with hard cases. Held-out synthetic metrics: precision 94.7%, recall 93.1%, F1 93.9%, ROC-AUC 99.5%. Exported to JSON and executed in the browser.
- **Detection:** personal 14-day baselines plus explicit rules for inactivity, respiratory anomaly and night wandering, with an immobility guard that rejects fall-like ADL.
- **Fusion:** six weighted evidence terms, all visible in the UI; fixed, documented weights.
- **Narration:** an optional adapter for Qwen, DeepSeek, GLM or Doubao. Only structured evidence is sent; the prompt forbids diagnosis and requires citations. The live demo uses a deterministic offline narration engine so it runs without a network or key.
- **Frontend:** static HTML/CSS/JS, no framework, no build, no network calls, bilingual English/Chinese UI.

## Challenges we ran into

- Making a fall classifier that is good enough to demo but honest about synthetic data. We deliberately added slow falls and fast bends, and reported the resulting 94.7% / 93.1% instead of a perfect score.
- Separating a fall from a bend or a sit-down without video. The immobility guard turned out to be as important as the classifier.
- Designing an alert a non-clinician can act on. We ended up showing evidence contributions and a call script rather than a single risk number.
- Keeping the demo fully offline while still showing how a China-hosted LLM would be integrated. The prompt preview and the adapter are the compromise.

## Accomplishments we are proud of

- A working end-to-end loop: simulated radar → detection → risk fusion → alert → escalation → acknowledgement.
- An inspectable model card and a data card, both visible in the product rather than buried in a README.
- A false-alarm stress test: on two simulated control days the detector produced zero false alerts and rejected two fall-like bending cases via the immobility guard.
- A bilingual interface that runs from a static folder with zero dependencies.

## What we learned

- In elder care, explainability is not a nice-to-have. The caregiver needs to know why the phone rang.
- A small model with a good guard can be more useful than a bigger model with no way to audit it.
- The hardest part of a health prototype is deciding what not to claim.
- Simulated data is useful for building the loop, but it cannot tell you whether the loop works on a real person.

## What's next

- Pilot with 5–10 households through a community care organization, with a clinical advisor and an ethics review.
- Record real mmWave sessions, including pets, visitors and furniture moves.
- Measure false-alarm burden and time-to-response, not just model accuracy.
- Add a caregiver mobile view, weekly trends and per-home calibration.
- Complete a data-protection impact assessment before any real deployment.

## Built during the hackathon

Everything in the repository was created between 20 and 22 December 2026 for ForgeHacks December 2026. There is no pre-existing codebase, and the project was not submitted to ForgeHacks Online 2026 in October.

## Disclaimer (include at the end of the description)

All data in this prototype is simulated. CareSignal is a hackathon prototype, not a medical device. It does not diagnose, does not provide medication advice, and does not replace clinicians or emergency services.

## Upload checklist for the Devpost form

- [ ] Title and tagline
- [ ] Track: AI for Social Good
- [ ] Public video URL (≤3:00)
- [ ] GitHub URL (public or shared)
- [ ] Short description
- [ ] Long description with all four required sections
- [ ] Built with tags
- [ ] 3–6 screenshots (`screenshots/live_en.png`, `timeline_en.png`, `alerts_en.png`, `model_en.png`, `live_zh.png`)
- [ ] All team members listed
- [ ] "Try it out" link if deployed
- [ ] Submit, then confirm the submission page shows **Submitted**, not just saved
