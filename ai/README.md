# CareSignal narration adapter

This is the **production path** for turning structured evidence into a caregiver brief. The web demo does not call it: the demo uses a deterministic offline narration engine in `prototype/assets/app.js`, so it runs with no network and no API key.

## Supported providers

All are China-hosted. There is no OpenAI/GPT support.

| Provider | Env variable | Default model |
|---|---|---|
| Qwen (DashScope) | `DASHSCOPE_API_KEY` | `qwen2.5-72b-instruct` |
| DeepSeek | `DEEPSEEK_API_KEY` | `deepseek-chat` |
| Zhipu GLM | `ZHIPUAI_API_KEY` | `glm-4.5` |
| Doubao (Volcengine Ark) | `ARK_API_KEY` + `ARK_MODEL` | your Ark endpoint id |

The adapter calls each provider's OpenAI-compatible `/chat/completions` endpoint with `urllib` only — no SDK, no extra dependency.

## Usage

```bash
# Offline template (no key, demonstrates the output contract)
python -I ai/llm_adapter.py --evidence ai/example_evidence.json --mock

# Print the exact system + user prompt
python -I ai/llm_adapter.py --evidence ai/example_evidence.json --print-prompt

# Live call (choose one provider)
export DASHSCOPE_API_KEY=...
python -I ai/llm_adapter.py --evidence ai/example_evidence.json --provider qwen
```

Use `python -I` (isolated mode). The adapter adds its own directory to `sys.path` so `prompts.py` loads correctly.

## What is sent

Only structured evidence: resident profile (age, living situation, conditions), time window, current room/activity, vitals, personal baseline, risk contributions and active alerts. **No raw radar, audio, video or free-text diary.**

## What comes back

```json
{
  "summary": "3-4 plain-language sentences",
  "risk_level": "low | elevated | high",
  "evidence": ["short evidence string"],
  "recommended_action": "one concrete action",
  "disclaimer": "This is a monitoring signal, not a medical diagnosis."
}
```

The adapter validates required keys and falls back to `elevated` if the risk level is malformed. It does not retry silently.

## Safety contract

- Not a doctor; no diagnosis; no medication or dosage.
- Every claim must cite supplied evidence.
- Ambiguity must be stated, with a human check-in recommended.
- The output is a communication aid, not a triage decision.
- A production deployment should log prompts/outputs, rate-limit, and keep a human in the loop.

## Why the demo uses an offline engine

Reliability during judging matters more than showing a live API call. The demo must work on a laptop with no network and no key. The prompt preview in the UI shows exactly what would be sent, and this adapter is the code that would send it.
