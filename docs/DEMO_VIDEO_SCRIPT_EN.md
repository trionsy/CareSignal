# CareSignal — 3-minute demo video script

**Hard limit: 3:00.** Target 2:50. Public on YouTube or Vimeo.

The video must show the problem, the working product, how AI is used, and the impact. It must also make clear that all data is simulated.

---

## Recording setup

- 1920×1080, 30 fps, browser at 100% zoom, clean Chrome profile (no bookmarks bar, no extensions, no notifications).
- Run `python -m http.server 8080` inside `prototype/`, then open `http://localhost:8080`.
- Use a large cursor and slow, deliberate clicks. Do not scroll too fast.
- Record system audio + voice-over separately if possible; keep the UI silent.
- Do not show personal data, other tabs, or the operating system user name.
- Put a permanent lower-third: **“Simulated data · not a medical device.”**

Useful deterministic states if a live take misbehaves:

- `/?scenario=fall&t=128&view=live` — 02:08, before the fall
- `/?scenario=fall&t=141&view=alerts` — the alert and evidence
- `/?scenario=fall&t=141&view=timeline` — annotations and scoring
- `/?view=model` — architecture and model card

---

## Shot list

### 0:00–0:22 — The 3 a.m. problem

**Screen:** Live view, fall scenario, time 02:08. Slowly move the cursor over the floor plan, then the “Alert raised” KPI.

**VO:**
> “At 3 a.m., a fall in the bathroom is a race against time. For millions of older adults who live alone, nobody is on the night shift. Cameras are refused in the bathroom. Wearables get forgotten or uncharged. And a long lie on the floor is what turns a fall into a permanent loss of independence.”

**Caption:** `The dangerous moments are quiet.`

---

### 0:22–0:42 — The idea

**Screen:** Point to the privacy card, then the floor plan and the “No camera · No wearable” line.

**VO:**
> “CareSignal is a non-contact care layer for solo households. Three 60-gigahertz radar units — one per room — sense presence, motion, breathing and heart rate. No camera. No microphone. No wearable. The raw signal never leaves the home; only one-minute aggregates and alerts go out.”

**Caption:** `Radar, not cameras. Edge-first.`

---

### 0:42–1:05 — A normal day, then the fall

**Screen:** Click **60×**, click **Play the day**. Let the clock run from 02:08. At 02:17 the floor plan shows the bathroom; at 02:20 the alert appears. Pause.

**VO:**
> “This is a simulated night. Mrs. Lin gets up at 02:16. The radar sees a 1.2-meter height drop, a 3.4 g impact, and then no upright movement. At 02:20 — two minutes after the fall — CareSignal raises a critical alert.”

**Caption:** `02:17 fall · 02:20 alert · simulated`

---

### 1:05–1:40 — Evidence, not a black box

**Screen:** Click **Open response view**. Point to confidence, evidence boxes, then the radar motion trace chart and the model metrics. Then click **Acknowledge & dispatch responder**.

**VO:**
> “The family does not get a vague alarm. They get the evidence: the fall probability, the room, the breathing and heart rate, and the radar motion trace that triggered the alert. The classifier is a three-feature logistic regression — downward speed, floor ratio and post-impact immobility — chosen because a caregiver can inspect it. A two-minute immobility guard rejects bends and sit-downs. One click dispatches the community responder, and the escalation stops at the first human response.”

**Caption:** `Inspectable AI · immobility guard · human in the loop`

---

### 1:40–2:02 — The day, and the labels

**Screen:** Click **Day timeline**. Toggle **Show ground-truth annotations** off and on. Hover over the annotation sheet and the scoring table.

**VO:**
> “The same pipeline covers prolonged inactivity, breathing anomalies and night wandering. Every simulated day is annotated by the generator, and the detector never sees those labels. On six simulated days it matches all four labeled events, raises no false alerts on the two control days, and rejects two fall-like ADL candidates. That checks the plumbing, not the detector — and it is not a clinical claim.”

**Caption:** `6 simulated days · 4 labeled events · 2 negative controls`

---

### 2:02–2:32 — Architecture and domestic AI

**Screen:** Click **Model & data**. Move across the six architecture steps, then the model card and data card.

**VO:**
> “Detection and scoring run on the home hub; the alert relay and the optional narration are the only cloud steps. The fall model is exported as JSON and runs in the browser. A personal baseline learns her usual routine, and six weighted evidence terms produce a risk score that can be audited. Narration is optional: only structured evidence goes to a China-hosted model — Qwen, DeepSeek, GLM or Doubao. No GPT endpoints, and no raw signal ever leaves the home.”

**Caption:** `Edge inference · interpretable fusion · China-hosted LLMs only`

---

### 2:32–2:50 — Impact and next step

**Screen:** Back to Live, alert state. Slowly zoom out / hold on the floor plan and the family brief.

**VO:**
> “CareSignal is built for the rooms cameras cannot enter and the nights nobody is watching. The next step is a pilot with five to ten households through a community care organization, with a clinical advisor and an ethics review. Because aging in place should not depend on someone happening to call.”

**Caption:** `Simulated prototype · pilot next · not a medical device`

**End card (2:50–3:00):** CareSignal · 安邻智护 · GitHub link · “All data simulated.”

---

## Word count and pacing

The voice-over above is about 410 words. At a calm 145–150 words per minute it lands around 2:45–2:55. Rehearse once with a timer; if you run long, cut the sentence about the two control days, not the safety disclaimer.

## Things that must appear

- [ ] The words “simulated data” on screen and in the voice-over
- [ ] A real interaction with the working app (play, alert, acknowledge)
- [ ] The AI explanation (classifier + guard + baselines)
- [ ] The privacy promise (no camera, raw data stays home)
- [ ] The impact / next step
- [ ] The GitHub URL in the description or end card

## Do not

- Do not claim clinical validation, diagnosis, or real deployment.
- Do not show real names, faces, addresses or personal data.
- Do not use copyrighted music.
- Do not exceed 3:00. YouTube will not trim it for the judges.
