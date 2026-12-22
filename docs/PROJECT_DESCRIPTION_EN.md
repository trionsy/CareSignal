# CareSignal · 安邻智护

**Track: AI for Social Good**

**Tagline:** Non-contact, privacy-preserving health monitoring for older adults living alone.

> All data in this prototype is simulated. CareSignal is not a medical device.

---

## 1. Problem statement and target users

Millions of older adults live alone. Most of them want to stay in their own home, and most families cannot be there at 3 a.m. The dangerous moments are quiet ones: a fall in the bathroom, a stroke that makes reaching the phone impossible, a breathing problem during sleep, or a day of unusual inactivity after breakfast. The World Health Organization estimates that falls caused about 842,000 deaths worldwide in 2023, about 71% of them among adults aged 60 and older ([WHO, *Falls*](https://www.who.int/news-room/fact-sheets/detail/falls)). The harm is compounded by a **long lie** — remaining on the floor for hours before help arrives.

Existing options each fail somewhere:

- **Cameras** are refused in bedrooms and bathrooms, and feel like surveillance.
- **Wearables and pendants** are forgotten, uncharged, or experienced as a stigma; adherence falls exactly when risk rises.
- **Paid night care** is unaffordable for most solo households.
- **Smart-home motion sensors** know that something moved, not whether the person is breathing, asleep, or on the floor.

CareSignal is for the resident, the adult child living in another city, and the community worker responsible for a block of households. It is designed for the rooms where cameras are not acceptable and the nights when nobody is watching.

## 2. Solution

CareSignal uses **60 GHz mmWave radar** to sense presence, motion, breathing and heart rate without a camera, microphone or wearable. A small hub in the home extracts features locally. Only one-minute aggregates and alerts leave the house.

The interface has one job: turn ambiguous sensor evidence into a next step a non-clinician can act on from a single screen — a design goal the pilot will measure, not a result we claim.

1. **Sense.** Three radar units cover the bedroom, living room and bathroom. The bathroom is the highest-risk room and the one cameras can never cover.
2. **Detect.** A compact fall classifier runs on the hub. Personal baselines learn the resident's usual wake time, sleep time, night bathroom visits, daytime room changes, breathing and heart rate.
3. **Fuse.** Six evidence terms produce an inspectable risk score: fall signature, low activity, breathing deviation, heart-rate deviation, night restlessness and room confinement.
4. **Respond.** The system escalates in order: an in-home voice check, a family notification with a plain-language brief, then a community responder. It stops at the first human response.

**How this differs from existing products.** Non-contact radar care monitoring is not a new category: commercial systems such as Vayyar Care already offer camera-free, audio-free resident monitoring with immediate fall alerts for senior-care facilities ([vayyar.com/care](https://www.vayyar.com/care/)). CareSignal does not claim a new sensing modality or better fall accuracy. Its difference is the **inspectable evidence chain** — fixed, documented fusion weights, per-term contributions and rejected-ADL reasons shown to the caregiver — plus an **escalation path** (voice check → family brief → community responder queue) that stops at the first human response, released as a small open prototype for the Chinese home-care context.

The demo shows six simulated days: a normal day, a night fall with a 25-minute long lie, prolonged daytime inactivity, a nocturnal breathing anomaly, night wandering, and an ADL stress test full of fall-like bending and exercise. The user can play the day at 60×–900×, scrub to any minute, inspect every alert, and acknowledge/escalate it.

## 3. Technical approach and how AI is used

CareSignal deliberately avoids an end-to-end black box. A solo household produces very little labeled data, and a caregiver needs to know why the phone rang.

**3.1 Fall classifier (learned).** A logistic regression over three physically meaningful, non-collinear radar features:

- downward speed (m/s, absolute),
- floor point-cloud ratio,
- post-impact immobility (s).

It was trained on 3,890 synthetic feature vectors from six activity classes (fall, bend, sit down, lie on sofa, walk, pick object), including deliberately ambiguous hard cases: slow falls that resemble kneeling, and fast bends that resemble falls. On a held-out synthetic split of 973 samples it reaches **precision 94.7%, recall 93.1%, F1 93.9% and ROC-AUC 99.5%**. The model is exported as JSON and executed in the browser, so judges can see the exact weights and the exact inference path. The output is never used alone: a fall alert additionally requires two minutes of confirmed immobility, which rejects fall-like ADL.

Height drop and impact are shown to the caregiver for context but are not model inputs; they are strongly collinear with downward speed and made the coefficients harder to interpret.

**3.2 Personal baselines (statistical).** The system learns a 14-day baseline per resident: usual wake/sleep, night bathroom visits, daytime room changes, breathing and heart rate. A 90-minute daytime stretch without a room change, breathing at 24 breaths/min or higher for six consecutive minutes, or a third bathroom visit inside a four-hour night window becomes an alert. Thresholds are relative to the person, not to a population average.

**3.3 Risk fusion (transparent).** Six weighted evidence terms produce a 0–100 score. The UI shows the contribution of every term. Weights are fixed and documented rather than learned from six days of data, because a transparent prior is safer than an overfit one.

**3.4 Narration (optional LLM).** A China-hosted model — Qwen, DeepSeek, GLM or Doubao — converts structured evidence into a short caregiver brief. It never receives raw radar, audio or video. The system prompt forbids diagnosis, requires evidence citations, demands that uncertainty be stated, and restricts the output to a fixed JSON schema. The live demo uses a deterministic offline narration engine built from the same evidence, so it works without a network or API key; `ai/llm_adapter.py` is the production path.

**Model policy.** Only China-hosted models are supported. There are no GPT/OpenAI endpoints. The demo itself performs no external inference.

**3.5 Data and annotations.** `tools/generate_simulated_data.py` generates 8,640 minute-level records with a fixed seed (`20261221`). Ground-truth events are written by the generator, not by the detector, and exported to `ground_truth.csv`. The detector never reads the labels. The Model & Data tab shows the annotation sheet, the confusion matrix and scenario-level scoring.

## 4. Real-world impact

**For the resident:** no wearable to charge, no camera in the bathroom, and a system that asks before it escalates. The radar only reports aggregates; the raw signal never leaves the home.

**For the family:** a short, evidence-backed brief instead of a raw alarm. "Breathing 26 breaths/min vs baseline 14.6, heart rate 103 vs 67, no fall pattern" is actionable; "sensor triggered" is not.

**For the community:** a response queue with severity, evidence and a call script, so one community worker can cover more households without guessing which alert is real. The escalation stops at the first human response, which reduces alarm fatigue.

**Cost and deployment:** mmWave modules are inexpensive compared with night care, and the edge-first design means no continuous video uplink and no per-alert cloud inference. A pilot could start with 5–10 households through an existing community care organization, with a clinical advisor and an ethics review.

**Why AI matters here:** the hard part is not detecting motion; it is separating a fall from a bend, a quiet day from a neurological event, and a bad night's sleep from respiratory distress — with almost no labeled data, on a tiny device, without exposing the resident. A small, interpretable model plus personal baselines is the right shape for that constraint.

## 5. What was added during the hackathon

Everything. The repository was created on 20 December 2026 for ForgeHacks December 2026. It contains no pre-existing code and was not submitted to ForgeHacks Online 2026 in October. Work completed during the event:

- the concept, room-level sensing design and escalation model;
- the simulator, annotation sheet and six scenarios;
- the fall classifier, training script and exported weights;
- the risk-fusion logic, detection rules and offline narration engine;
- the full web prototype, bilingual UI, timeline, alert response view and model/data views;
- the China-hosted LLM adapter, prompt design and safety constraints;
- evaluation on the simulated dataset and the screenshots in this repository.

## 6. Evaluation

On the six simulated days, the detector matched **4/4** labeled events and produced **0** false alerts on the two negative-control days. It rejected **2** fall-like ADL candidates through the immobility guard. The fall classifier's held-out synthetic metrics are reported separately.

These numbers demonstrate a working loop, not generalization. The simulator scripts the minute-level event stream, so the run tests alert plumbing and UI rather than detection accuracy; the classifier is evaluated separately on held-out synthetic features. Six days and four events are far too small for a clinical claim, and no real older adult, radar unit or care organization was involved.

## 7. Privacy, ethics and limitations

- No camera, microphone or wearable; raw radar stays on the home hub.
- Only minute-level aggregates and alerts are uploaded.
- The LLM sees structured evidence only.
- No diagnosis, no medication advice, no replacement for clinicians or emergency services.
- Deployment requires informed consent, data minimization, access audits and a false-alarm response process.
- Single-occupant assumption; pets, fans, metal furniture and visitors can degrade mmWave sensing.
- Breathing and heart rate are phase estimates; unusual chest motion or arrhythmia can make them unreliable.
- The prototype is not a medical device and must not be used for care decisions.

## 8. What's next

1. Record real mmWave sessions in 5–10 homes, including hard negatives (pets, visitors, furniture moves).
2. Run a prospective pilot with a community care organization and a clinical advisor.
3. Measure false-alarm burden and time-to-response, not just model accuracy.
4. Add a caregiver mobile view, weekly trends and a per-home calibration flow.
5. Complete an ethics review and a data-protection impact assessment before any real deployment.
