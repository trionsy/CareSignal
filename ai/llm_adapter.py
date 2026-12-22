#!/usr/bin/env python3
"""CareSignal — domestic LLM adapter for caregiver narration.

Supported providers (all China-hosted, OpenAI-compatible chat completions):

    qwen      DashScope       env DASHSCOPE_API_KEY       model qwen2.5-72b-instruct
    deepseek  DeepSeek        env DEEPSEEK_API_KEY          model deepseek-chat
    glm       Zhipu           env ZHIPUAI_API_KEY           model glm-4.5
    doubao    Volcengine Ark  env ARK_API_KEY + ARK_MODEL   model = your endpoint id

This adapter intentionally does not support OpenAI/GPT or Google Antigravity.
Only structured evidence is sent; no raw radar, audio or video.

Usage:
    python -I ai/llm_adapter.py --evidence ai/example_evidence.json --provider qwen
    python -I ai/llm_adapter.py --evidence ai/example_evidence.json --mock
    python -I ai/llm_adapter.py --evidence ai/example_evidence.json --print-prompt

The web demo does not call this adapter. It uses the deterministic offline
narration engine in prototype/assets/app.js so the demo works with no network
and no API key. This file is the production path.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prompts import OUTPUT_SCHEMA, SYSTEM_PROMPT, build_user_prompt  # noqa: E402

PROVIDERS = {
    "qwen": {
        "label": "Qwen (DashScope)",
        "url": "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
        "env": "DASHSCOPE_API_KEY",
        "model": "qwen2.5-72b-instruct",
    },
    "deepseek": {
        "label": "DeepSeek",
        "url": "https://api.deepseek.com/chat/completions",
        "env": "DEEPSEEK_API_KEY",
        "model": "deepseek-chat",
    },
    "glm": {
        "label": "Zhipu GLM",
        "url": "https://open.bigmodel.cn/api/paas/v4/chat/completions",
        "env": "ZHIPUAI_API_KEY",
        "model": "glm-4.5",
    },
    "doubao": {
        "label": "Doubao (Volcengine Ark)",
        "url": "https://ark.cn-beijing.volces.com/api/v3/chat/completions",
        "env": "ARK_API_KEY",
        "model_env": "ARK_MODEL",
        "model": "",
    },
}

BLOCKED_HOSTS = ("api.openai.com", "openai.azure.com", "generativelanguage.googleapis.com")


def _ensure_domestic(url: str) -> None:
    if any(host in url for host in BLOCKED_HOSTS):
        raise ValueError(f"Refusing a non-domestic endpoint: {url}")


def pick_provider(requested: str) -> tuple[str, dict]:
    if requested != "auto":
        if requested not in PROVIDERS:
            raise SystemExit(f"Unknown provider '{requested}'. Choose from {', '.join(PROVIDERS)}.")
        return requested, PROVIDERS[requested]
    for name, cfg in PROVIDERS.items():
        if os.environ.get(cfg["env"]):
            return name, cfg
    raise SystemExit(
        "No domestic-model API key found. Set one of: "
        + ", ".join(cfg["env"] for cfg in PROVIDERS.values())
        + ". Or run with --mock."
    )


def _model_for(name: str, cfg: dict, override: str | None) -> str:
    if override:
        return override
    if "model_env" in cfg:
        model = os.environ.get(cfg["model_env"], "")
        if not model:
            raise SystemExit(
                f"{cfg['label']} needs {cfg['model_env']} set to your Ark endpoint id."
            )
        return model
    return cfg["model"]


def call_model(provider: str, evidence: dict, model_override: str | None = None,
               timeout: int = 60) -> dict:
    _, cfg = pick_provider(provider)
    _ensure_domestic(cfg["url"])
    key = os.environ.get(cfg["env"])
    if not key:
        raise SystemExit(f"{cfg['env']} is not set for {cfg['label']}.")
    model = _model_for(provider, cfg, model_override)

    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": build_user_prompt(evidence)},
        ],
        "temperature": 0.2,
        "max_tokens": 900,
        "response_format": {"type": "json_object"},
    }
    req = urllib.request.Request(
        cfg["url"],
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {key}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:1200]
        raise SystemExit(f"{cfg['label']} HTTP {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise SystemExit(f"{cfg['label']} network error: {exc.reason}") from exc

    data = json.loads(raw)
    content = data["choices"][0]["message"]["content"]
    return validate_output(content)


def validate_output(content: str) -> dict:
    text = content.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        lines = [ln for ln in lines if not ln.strip().startswith("```")]
        text = "\n".join(lines).strip()
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end == -1:
        raise SystemExit(f"Model did not return JSON:\n{content[:800]}")
    obj = json.loads(text[start:end + 1])
    for key in OUTPUT_SCHEMA["required"]:
        if key not in obj:
            raise SystemExit(f"Model output missing '{key}':\n{json.dumps(obj, ensure_ascii=False)[:800]}")
    if obj.get("risk_level") not in ("low", "elevated", "high"):
        obj["risk_level"] = "elevated"
    if not isinstance(obj.get("evidence"), list):
        obj["evidence"] = [str(obj.get("evidence", ""))]
    return obj


def template_summary(evidence: dict) -> dict:
    """Deterministic offline fallback. Not an LLM; clearly labelled as such."""
    resident = evidence.get("resident", {})
    current = evidence.get("current", {})
    baseline = evidence.get("personal_baseline", {})
    alerts = evidence.get("active_alerts", []) or []
    risk = evidence.get("risk", {})
    name = resident.get("name", "The resident")
    room = current.get("room", "the home")
    activity = current.get("activity", "resting")
    minutes = current.get("minutes_in_room")
    br = current.get("breathing_rpm")
    hr = current.get("heart_bpm")
    base_br = baseline.get("breath_bpm")
    base_hr = baseline.get("heart_bpm")

    parts = []
    room_text = room if str(room).lower() in ("home", "away") else f"the {str(room).lower()}"
    if minutes is not None:
        parts.append(f"{name} was in {room_text}, {str(activity).lower()}, for {minutes} minutes.")
    else:
        parts.append(f"{name} was in {room_text}.")
    if br is not None:
        parts.append(f"Breathing was {br} rpm versus a baseline of {base_br}; heart rate was {hr} versus {base_hr}.")
    if alerts:
        top = alerts[-1]
        parts.append(
            f"A {top.get('severity', 'warning')} {top.get('type', 'alert')} alert was raised at "
            f"{top.get('time', 'the recorded time')} with {round(float(top.get('confidence', 0)) * 100)}% confidence."
        )
        action = "Confirm the resident is responsive; if not, call the family contact and dispatch the community responder."
    else:
        parts.append("No fall signature and no alert-level anomaly were present.")
        action = "No action needed; keep the next scheduled check-in."
    risk_level = "high" if risk.get("score", 0) >= 60 else "elevated" if risk.get("score", 0) >= 35 else "low"
    return {
        "summary": " ".join(parts[:3]),
        "risk_level": risk_level,
        "evidence": [f"{k}: {v}" for k, v in (current or {}).items()][:8],
        "recommended_action": action,
        "disclaimer": "This is a monitoring signal, not a medical diagnosis. Offline template output.",
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="CareSignal domestic-LLM narration adapter")
    ap.add_argument("--evidence", default="example_evidence.json", help="path to evidence JSON")
    ap.add_argument("--provider", default="auto", choices=["auto", *PROVIDERS])
    ap.add_argument("--model", default=None, help="override the provider model id")
    ap.add_argument("--mock", action="store_true", help="use the offline template instead of a model")
    ap.add_argument("--print-prompt", action="store_true", help="print the prompt and exit")
    ap.add_argument("--timeout", type=int, default=60)
    args = ap.parse_args(argv)

    with open(args.evidence, encoding="utf-8") as fh:
        evidence = json.load(fh)

    if args.print_prompt:
        print(SYSTEM_PROMPT)
        print("\n--- user ---\n")
        print(build_user_prompt(evidence))
        return 0

    if args.mock:
        print(json.dumps(template_summary(evidence), ensure_ascii=False, indent=2))
        return 0

    try:
        provider, cfg = pick_provider(args.provider)
    except SystemExit as exc:
        print(f"[warn] {exc}\n[warn] Falling back to the offline template.", file=sys.stderr)
        print(json.dumps(template_summary(evidence), ensure_ascii=False, indent=2))
        return 0

    print(f"[info] provider={cfg['label']} model={_model_for(provider, cfg, args.model)}", file=sys.stderr)
    result = call_model(provider, evidence, args.model, args.timeout)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
