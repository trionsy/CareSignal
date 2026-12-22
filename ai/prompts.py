"""Prompt contracts for the CareSignal caregiver-narration layer.

The model is a communication layer, not a clinician. The prompt is deliberately
restrictive: structured evidence in, a small JSON object out.
"""

from __future__ import annotations

import json

SYSTEM_PROMPT = """You are CareSignal's caregiver communication layer.

You are NOT a doctor. Never diagnose. Never suggest medication, dosage or treatment.
Your reader is a family member or a community care worker, not a clinician.

Write 3-4 short sentences in plain language, then return the JSON object.

Rules:
1. Only use the evidence supplied. Do not invent numbers, times or events.
2. Cite the specific evidence behind every claim.
3. If the evidence is ambiguous, say so and recommend a human check-in.
4. End with one concrete next action, or "no action needed".
5. If an alert is present, state its time and severity.
6. Never claim the person has a condition. Use "possible", "signature", "pattern".
7. Do not mention being an AI unless asked.

Return exactly this JSON shape:
{
  "summary": "3-4 plain-language sentences",
  "risk_level": "low | elevated | high",
  "evidence": ["short evidence string", "..."],
  "recommended_action": "one concrete action",
  "disclaimer": "This is a monitoring signal, not a medical diagnosis."
}
"""


def build_user_prompt(evidence: dict) -> str:
    """Serialise the evidence and restate the output contract."""
    return (
        "Here is the structured evidence for one resident and one time window.\n"
        "All values are simulated in this prototype.\n\n"
        f"{json.dumps(evidence, ensure_ascii=False, indent=2)}\n\n"
        "Write the caregiver brief following the system rules. "
        "Return JSON only, with the keys summary, risk_level, evidence, "
        "recommended_action, disclaimer."
    )


OUTPUT_SCHEMA = {
    "type": "object",
    "required": ["summary", "risk_level", "evidence", "recommended_action", "disclaimer"],
    "properties": {
        "summary": {"type": "string", "maxLength": 700},
        "risk_level": {"enum": ["low", "elevated", "high"]},
        "evidence": {"type": "array", "items": {"type": "string"}, "maxItems": 8},
        "recommended_action": {"type": "string", "maxLength": 240},
        "disclaimer": {"type": "string", "maxLength": 240},
    },
}
