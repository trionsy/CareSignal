#!/usr/bin/env python3
"""Generate fully simulated, annotated radar-derived data for CareSignal.

Every value in prototype/data/scenarios.json is synthetic. The ground-truth
annotations are written by this script so the demo can show (and score) exactly
what the detector is supposed to find.

Usage:
    python -I tools/generate_simulated_data.py
"""

from __future__ import annotations

import csv
import json
import math
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT_JSON = ROOT / "prototype" / "data" / "scenarios.json"
OUT_CSV = ROOT / "prototype" / "data" / "ground_truth.csv"

DAY_START = datetime(2026, 12, 21, 0, 0, 0, tzinfo=timezone(timedelta(hours=8)))
RNG = random.Random(20261221)
MINUTES = 24 * 60

BASELINE_BR = 14.6
BASELINE_HR = 67.0

# room -> (label_en, label_zh)
ROOMS = {
    "BR": ("Bedroom", "卧室"),
    "LR": ("Living room", "客厅"),
    "KT": ("Kitchen", "厨房"),
    "BA": ("Bathroom", "卫生间"),
    "EN": ("Entry", "玄关"),
    "OUT": ("Away", "外出"),
}

ACT_MOTION = {
    "sleep": (0.004, 0.022),
    "nap": (0.004, 0.018),
    "wake": (0.05, 0.14),
    "wash": (0.15, 0.34),
    "breakfast": (0.20, 0.42),
    "cook": (0.24, 0.48),
    "dinner": (0.12, 0.28),
    "rest": (0.018, 0.065),
    "read": (0.015, 0.06),
    "tv": (0.025, 0.10),
    "walk": (0.35, 0.68),
    "stand": (0.02, 0.06),
    "assist": (0.15, 0.4),
    "exercise": (0.4, 0.75),
    "bend": (0.25, 0.55),
    "lie_sofa": (0.01, 0.04),
}

ACT_VITALS = {
    # (breath bpm, heart bpm)
    "sleep": (13.2, 60.0),
    "nap": (13.6, 63.0),
    "wake": (14.6, 69.0),
    "wash": (15.1, 75.0),
    "breakfast": (15.4, 74.0),
    "cook": (16.0, 79.0),
    "dinner": (15.4, 74.0),
    "rest": (14.4, 68.0),
    "read": (14.2, 67.0),
    "tv": (14.3, 67.0),
    "walk": (17.0, 86.0),
    "stand": (14.8, 72.0),
    "assist": (16.0, 80.0),
    "exercise": (18.2, 96.0),
    "bend": (16.0, 82.0),
    "lie_sofa": (13.8, 65.0),
}


def schedule_normal() -> list[tuple[int, int, str, str, int]]:
    return [
        (0, 410, "BR", "sleep", 1),
        (410, 425, "BR", "wake", 0),
        (425, 440, "BA", "wash", 0),
        (440, 462, "KT", "breakfast", 0),
        (462, 478, "LR", "rest", 0),
        (478, 490, "BA", "wash", 0),
        (490, 600, "LR", "read", 0),
        (600, 612, "KT", "rest", 0),
        (612, 720, "LR", "read", 0),
        (720, 748, "KT", "dinner", 0),
        (748, 765, "LR", "rest", 0),
        (765, 815, "BR", "nap", 1),
        (815, 840, "LR", "rest", 0),
        (840, 900, "OUT", "walk", 0),
        (900, 960, "LR", "rest", 0),
        (960, 990, "KT", "cook", 0),
        (990, 1020, "KT", "dinner", 0),
        (1020, 1050, "BA", "wash", 0),
        (1050, 1290, "LR", "tv", 0),
        (1290, 1305, "BA", "wash", 0),
        (1305, 1440, "BR", "sleep", 1),
    ]


def schedule_fall() -> list[tuple[int, int, str, str, int]]:
    # Night bathroom trip at 02:16, fall at 02:17:36, long lie until 02:43.
    return [
        (0, 134, "BR", "sleep", 1),
        (134, 136, "BR", "wake", 0),
        (136, 138, "BA", "stand", 0),
        (138, 163, "BA", "stand", 0),          # on the floor, immobile
        (163, 166, "BA", "assist", 0),          # son / neighbour arrives
        (166, 175, "LR", "assist", 0),
        (175, 185, "OUT", "walk", 0),          # ambulance
        (185, 540, "OUT", "walk", 0),          # hospital, home again 09:00
        (540, 720, "BR", "rest", 0),
        (720, 780, "LR", "rest", 0),
        (780, 1440, "BR", "rest", 1),
    ]


def schedule_inactivity() -> list[tuple[int, int, str, str, int]]:
    # Stays in the bedroom from 09:10; no room change for 150 minutes.
    return [
        (0, 410, "BR", "sleep", 1),
        (410, 425, "BR", "wake", 0),
        (425, 440, "BA", "wash", 0),
        (440, 462, "KT", "breakfast", 0),
        (462, 478, "LR", "rest", 0),
        (478, 490, "BA", "wash", 0),
        (490, 550, "LR", "read", 0),
        (550, 700, "BR", "rest", 0),           # prolonged inactivity
        (700, 730, "LR", "assist", 0),         # neighbour arrives
        (730, 900, "OUT", "walk", 0),          # hospital
        (900, 990, "BR", "rest", 0),
        (990, 1020, "KT", "dinner", 0),
        (1020, 1050, "LR", "rest", 0),
        (1050, 1290, "LR", "tv", 0),
        (1290, 1440, "BR", "sleep", 1),
    ]


def schedule_respiratory() -> list[tuple[int, int, str, str, int]]:
    s = schedule_normal()
    # 03:05-03:23 tachypnoea while asleep, then wakes and settles.
    return s


def schedule_wandering() -> list[tuple[int, int, str, str, int]]:
    # Four night-time bathroom trips, one with 12 minutes of confused wandering.
    return [
        (0, 70, "BR", "sleep", 1),
        (70, 78, "BA", "wash", 0),             # 01:10
        (78, 83, "LR", "walk", 0),
        (83, 95, "BR", "wake", 0),
        (95, 160, "BR", "sleep", 1),
        (160, 168, "BA", "wash", 0),           # 02:40
        (168, 172, "EN", "walk", 0),
        (172, 230, "BR", "wake", 0),           # 02:52-03:50
        (230, 238, "BA", "wash", 0),           # 03:50
        (238, 250, "LR", "walk", 0),           # confused wandering 03:58-04:10
        (250, 262, "BR", "wake", 0),
        (262, 410, "BR", "sleep", 1),
        (410, 425, "BR", "wake", 0),
        (425, 440, "BA", "wash", 0),
        (440, 462, "KT", "breakfast", 0),
        (462, 720, "LR", "read", 0),
        (720, 748, "KT", "dinner", 0),
        (748, 815, "LR", "rest", 0),
        (815, 840, "LR", "rest", 0),
        (840, 900, "OUT", "walk", 0),
        (900, 960, "LR", "rest", 0),
        (960, 1020, "KT", "cook", 0),
        (1020, 1050, "BA", "wash", 0),
        (1050, 1290, "LR", "tv", 0),
        (1290, 1305, "BA", "wash", 0),
        (1305, 1440, "BR", "sleep", 1),
    ]


def schedule_adl_stress() -> list[tuple[int, int, str, str, int]]:
    # Deliberately full of fall-like ADL: exercise, bending, lying on the sofa.
    return [
        (0, 400, "BR", "sleep", 1),
        (400, 415, "BR", "wake", 0),
        (415, 430, "BA", "wash", 0),
        (430, 455, "KT", "breakfast", 0),
        (455, 500, "LR", "exercise", 0),
        (500, 515, "LR", "bend", 0),
        (515, 530, "BA", "wash", 0),
        (530, 600, "LR", "bend", 0),
        (600, 615, "KT", "rest", 0),
        (615, 690, "LR", "lie_sofa", 0),
        (690, 705, "LR", "exercise", 0),
        (705, 740, "KT", "cook", 0),
        (740, 760, "LR", "bend", 0),
        (760, 790, "KT", "dinner", 0),
        (790, 820, "LR", "rest", 0),
        (820, 900, "OUT", "walk", 0),
        (900, 950, "LR", "lie_sofa", 0),
        (950, 985, "KT", "cook", 0),
        (985, 1020, "KT", "dinner", 0),
        (1020, 1050, "BA", "wash", 0),
        (1050, 1270, "LR", "tv", 0),
        (1270, 1290, "BA", "wash", 0),
        (1290, 1440, "BR", "sleep", 1),
    ]


def smooth_series(n: int, base: float, sigma: float, phi: float, rng: random.Random) -> list[float]:
    out: list[float] = []
    v = base
    for _ in range(n):
        v = base + phi * (v - base) + rng.gauss(0.0, sigma)
        out.append(v)
    return out


def activity_at(schedule, minute):
    for start, end, room, act, sleep in schedule:
        if start <= minute < end:
            return room, act, sleep
    return "BR", "sleep", 1


def build_minutes(schedule, overrides=None) -> list[dict]:
    """Build minute-level radar-derived features.

    overrides maps minute -> partial dict applied after the base generation.
    """
    overrides = overrides or {}
    br_noise = smooth_series(MINUTES, BASELINE_BR, 0.22, 0.90, RNG)
    hr_noise = smooth_series(MINUTES, BASELINE_HR, 0.9, 0.93, RNG)
    rows: list[dict] = []
    last_room = "BR"
    room_change_at = 0
    for m in range(MINUTES):
        room, act, sleep = activity_at(schedule, m)
        presence = 0 if room == "OUT" else 1
        lo, hi = ACT_MOTION.get(act, (0.02, 0.08))
        motion = RNG.uniform(lo, hi)
        # small periodic "micro-motion" so long sedentary stretches are not flat
        if act in ("tv", "read", "rest") and RNG.random() < 0.035:
            motion += RNG.uniform(0.05, 0.12)
        br_base, hr_base = ACT_VITALS.get(act, (BASELINE_BR, BASELINE_HR))
        br = br_base + (br_noise[m] - BASELINE_BR) * 0.6 + RNG.gauss(0, 0.25)
        hr = hr_base + (hr_noise[m] - BASELINE_HR) * 0.7 + RNG.gauss(0, 1.1)
        if not presence:
            motion = 0.0
            br = 0.0
            hr = 0.0
        if room != last_room:
            room_change_at = m
            last_room = room
        fall_prob = max(0.001, RNG.gauss(0.012, 0.008))
        # ADL can create short fall-like signatures. A few even cross the model
        # threshold, so the immobility guard has something to reject.
        if act in ("bend", "exercise"):
            draw = RNG.random()
            if draw < 0.02:
                fall_prob = RNG.uniform(0.70, 0.85)
            elif draw < 0.24:
                fall_prob = RNG.uniform(0.08, 0.38)
        row = {
            "t": m,
            "room": room,
            "presence": presence,
            "motion": round(motion, 3),
            "br": round(max(0.0, br), 1),
            "hr": round(max(0.0, hr), 1),
            "sleep": sleep,
            "fall": round(min(0.995, fall_prob), 3),
            "act": act,
            "since": m - room_change_at,
        }
        if m in overrides:
            row.update(overrides[m])
        rows.append(row)
    return rows


def set_span(rows, start, end, **values):
    for m in range(start, end):
        rows[m].update(values)


def fall_spike(rows, start, end, prob=0.96):
    for i, m in enumerate(range(start, end)):
        rows[m]["fall"] = round(max(0.72, prob - i * 0.05), 3)
        rows[m]["act"] = "stand"
        rows[m]["motion"] = round(RNG.uniform(0.004, 0.018), 3)


def fall_trace(t0_minute: float, seed: int) -> dict:
    rng = random.Random(seed)
    hz = 10
    seconds = 60
    n = hz * seconds
    height, vel, impact, floor_ratio = [], [], [], []
    fall_at = 18.0  # seconds into the trace
    for i in range(n):
        t = i / hz
        if t < fall_at - 1.4:
            h = 1.42 + rng.gauss(0, 0.012)
            v = rng.gauss(0, 0.06)
            a = abs(rng.gauss(0.98, 0.035))
            f = 0.02
        elif t < fall_at:
            k = (t - (fall_at - 1.4)) / 1.4
            h = 1.42 - 1.17 * (k ** 1.4) + rng.gauss(0, 0.01)
            v = -1.9 - 1.4 * k + rng.gauss(0, 0.08)
            a = abs(rng.gauss(1.1, 0.1))
            f = 0.1 + 0.7 * k
        elif t < fall_at + 0.25:
            h = 0.245 + rng.gauss(0, 0.014)
            v = 0.25 + rng.gauss(0, 0.15)
            a = 3.4 + rng.gauss(0, 0.35)
            f = 0.93
        else:
            h = 0.24 + rng.gauss(0, 0.006)
            v = rng.gauss(0, 0.01)
            a = abs(rng.gauss(1.0, 0.02))
            f = 0.95
        height.append(round(h, 3))
        vel.append(round(v, 3))
        impact.append(round(max(0.0, a), 3))
        floor_ratio.append(round(min(1.0, max(0.0, f)), 3))
    return {
        "hz": hz,
        "t0": (DAY_START + timedelta(minutes=t0_minute)).isoformat(),
        "height_m": height,
        "vertical_velocity_mps": vel,
        "impact_g": impact,
        "floor_ratio": floor_ratio,
        "note_en": "Simulated 60 GHz radar point-cloud summary, 10 Hz, 60 s window.",
        "note_zh": "模拟 60 GHz 毫米波雷达点云摘要，10 Hz，60 秒窗口。",
    }


def scenario(
    sid, name_en, name_zh, blurb_en, blurb_zh, narrative_en, narrative_zh,
    schedule, rows, ground_truth, trace=None, stress=False,
):
    return {
        "id": sid,
        "name_en": name_en,
        "name_zh": name_zh,
        "blurb_en": blurb_en,
        "blurb_zh": blurb_zh,
        "narrative_en": narrative_en,
        "narrative_zh": narrative_zh,
        "adl_stress_test": stress,
        "ground_truth": ground_truth,
        "minutes": rows,
        "fall_trace": trace,
    }


def gt(eid, typ, start, end, severity, label_en, label_zh, note_en="", note_zh=""):
    return {
        "id": eid,
        "type": typ,
        "start": start,
        "end": end,
        "start_iso": (DAY_START + timedelta(minutes=start)).isoformat(),
        "end_iso": (DAY_START + timedelta(minutes=end)).isoformat(),
        "severity": severity,
        "label_en": label_en,
        "label_zh": label_zh,
        "note_en": note_en,
        "note_zh": note_zh,
    }


def main():
    scenarios = []

    # 1. Normal day ---------------------------------------------------------
    rows = build_minutes(schedule_normal())
    scenarios.append(scenario(
        "normal", "A normal day", "平常的一天",
        "Baseline day. No alerts should fire.",
        "基线日。系统不应发出任何警报。",
        "A quiet, ordinary day. Mrs. Lin is up at 06:50, eats three meals, takes a short walk, and is asleep by 22:15.",
        "平静普通的一天。林奶奶 06:50 起床，三餐规律，下午出门散步，22:15 前入睡。",
        schedule_normal(), rows, [],
    ))

    # 2. Night fall ---------------------------------------------------------
    rows = build_minutes(schedule_fall())
    set_span(rows, 0, 134, sleep=1)
    # vitals after the fall
    for m in range(138, 163):
        rows[m].update({
            "br": round(22.0 + RNG.uniform(-1.2, 2.6), 1),
            "hr": round(102.0 + RNG.uniform(-6, 8), 1),
            "sleep": 0,
        })
    fall_spike(rows, 138, 141)
    rows[137]["fall"] = 0.35
    for m in range(141, 163):
        rows[m]["fall"] = 0.18
        rows[m]["motion"] = round(RNG.uniform(0.003, 0.012), 3)
    for m in range(163, 175):
        rows[m]["fall"] = 0.05
        rows[m]["br"] = round(21.0 + RNG.uniform(-1, 2), 1)
        rows[m]["hr"] = round(96.0 + RNG.uniform(-4, 6), 1)
    for m in range(540, 1440):
        if rows[m]["presence"]:
            rows[m]["hr"] = round(rows[m]["hr"] + 5.0, 1)
    scenarios.append(scenario(
        "fall", "Night fall in the bathroom", "夜间卫生间跌倒",
        "A fall at 02:17 with a 25-minute long lie. Alert at 02:20.",
        "02:17 跌倒，倒地 25 分钟。02:20 触发警报。",
        "Mrs. Lin gets up at 02:16. The radar sees a 1.2 m height drop, a 3.4 g impact and 25 minutes without getting up. CareSignal alerts her son and the community responder at 02:20.",
        "林奶奶 02:16 起夜。雷达检测到 1.2 米高度骤降、3.4 g 冲击，以及持续 25 分钟未起身。系统于 02:20 通知家属与社区响应员。",
        schedule_fall(), rows,
        [gt("fall-1", "fall", 137.6, 163, "critical",
            "Bathroom fall with 25-minute long lie", "卫生间跌倒，倒地 25 分钟",
            "Height 1.42 m -> 0.24 m in 1.4 s, impact 3.4 g, immobile until 02:43.",
            "1.4 秒内高度由 1.42 米降至 0.24 米，冲击 3.4 g，至 02:43 未起身。")],
        trace=fall_trace(137.5, 7),
    ))

    # 3. Prolonged inactivity ----------------------------------------------
    rows = build_minutes(schedule_inactivity())
    for m in range(550, 700):
        rows[m].update({
            "motion": round(RNG.uniform(0.006, 0.032), 3),
            "br": round(19.4 + RNG.uniform(-0.6, 1.2), 1),
            "hr": round(84.0 + RNG.uniform(-4, 7), 1),
            "sleep": 0,
            "act": "rest",
        })
    scenarios.append(scenario(
        "inactivity", "Prolonged daytime inactivity", "白天长时间静止",
        "No room change from 09:10. Inactivity alert at 10:39.",
        "09:10 起无跨房间活动。10:39 触发静止警报。",
        "After breakfast Mrs. Lin goes back to bed at 09:10 and does not leave the bedroom. Breathing and heart rate are both above her personal baseline.",
        "早餐后，林奶奶 09:10 回到卧室，之后未再离开。呼吸与心率均高于个人基线。",
        schedule_inactivity(), rows,
        [gt("inact-1", "inactivity", 550, 700, "critical",
            "Prolonged inactivity, 150 minutes", "长时间静止 150 分钟",
            "Last room change 09:10; no kitchen or bathroom visit before 11:40.",
            "最后一次换房间为 09:10；11:40 前未去厨房或卫生间。")],
    ))

    # 4. Nocturnal respiratory anomaly -------------------------------------
    rows = build_minutes(schedule_respiratory())
    for m in range(185, 203):
        rows[m].update({
            "br": round(26.0 + RNG.uniform(-1.2, 2.4), 1),
            "hr": round(92.0 + RNG.uniform(-4, 7), 1),
            "motion": round(RNG.uniform(0.006, 0.02), 3),
            "sleep": 1,
        })
    for m in range(203, 211):
        rows[m].update({"br": round(20.0 + RNG.uniform(-1, 2), 1), "sleep": 0, "act": "wake"})
    scenarios.append(scenario(
        "respiratory", "Nocturnal breathing anomaly", "夜间呼吸异常",
        "Breathing rate 26-28/min at 03:05 while asleep. Alert at 03:10.",
        "03:05 睡眠中呼吸频率升至 26-28 次/分。03:10 触发警报。",
        "At 03:05 the radar-derived breathing rate climbs from 13 to 27 per minute and stays there for 18 minutes, with heart rate at 92.",
        "03:05，雷达推算的呼吸频率由 13 次/分升至 27 次/分，持续 18 分钟，心率 92。",
        schedule_respiratory(), rows,
        [gt("resp-1", "respiratory", 185, 203, "warning",
            "Sustained tachypnoea during sleep", "睡眠中持续呼吸过速",
            "Breathing 26-28/min for 18 minutes vs baseline 14.6/min.",
            "呼吸 26-28 次/分持续 18 分钟，基线 14.6 次/分。")],
    ))

    # 5. Night wandering ----------------------------------------------------
    rows = build_minutes(schedule_wandering())
    for m in range(70, 78):
        rows[m].update({"sleep": 0})
    for m in range(230, 262):
        rows[m].update({"sleep": 0})
    scenarios.append(scenario(
        "wandering", "Night-time wandering", "夜间游走",
        "Three bathroom trips and confused wandering between 01:10 and 04:10.",
        "01:10-04:10 三次起夜并出现迷糊游走。",
        "Mrs. Lin leaves the bedroom three times between 01:10 and 04:10, including 12 minutes of wandering between the living room and the entry.",
        "林奶奶在 01:10-04:10 间三次离开卧室，其中在客厅与玄关之间迷糊走动 12 分钟。",
        schedule_wandering(), rows,
        [gt("wand-1", "night_wandering", 70, 250, "warning",
            "Three night-time bathroom trips + wandering", "夜间三次起夜并游走",
            "Visits at 01:10, 02:40, 03:50, plus 12 min in LR/EN at 03:58.",
            "01:10、02:40、03:50 三次起夜，03:58 在客厅/玄关游走 12 分钟。")],
    ))

    # 6. ADL stress test ----------------------------------------------------
    rows = build_minutes(schedule_adl_stress())
    scenarios.append(scenario(
        "adl", "ADL stress test", "日常动作压力测试",
        "Exercise, bending and lying on the sofa. No alerts should fire.",
        "锻炼、弯腰、沙发躺卧。系统不应误报。",
        "A deliberately noisy day: exercise, repeated bending to pick things up, and lying on the sofa. These create fall-like radar signatures that the model must reject.",
        "刻意制造干扰的一天：锻炼、反复弯腰捡东西、在沙发躺卧，都会产生类似跌倒的雷达特征，模型必须正确排除。",
        schedule_adl_stress(), rows, [],
        stress=True,
    ))

    data = {
        "meta": {
            "schema_version": "1.0",
            "simulated": True,
            "generated_at": datetime(2026, 12, 22, 12, 0, 0, tzinfo=timezone.utc).isoformat(),
            "sample_rate_seconds": 60,
            "day_start": DAY_START.isoformat(),
            "timezone": "Asia/Shanghai (UTC+8)",
            "disclaimer_en": "All values are synthetic. This is a hackathon prototype, not a medical device.",
            "disclaimer_zh": "所有数值均为模拟生成。本项目为黑客松原型，不是医疗器械。",
        },
        "resident": {
            "name_en": "Mrs. Lin", "name_zh": "林奶奶",
            "age": 78,
            "living_situation_en": "Lives alone; son in another city; community grid worker 8 minutes away.",
            "living_situation_zh": "独居；儿子在外地；社区网格员距家 8 分钟。",
            "conditions_en": "Hypertension, mild knee arthritis.",
            "conditions_zh": "高血压、轻度膝关节退行性变。",
            "baseline": {
                "breath_bpm": BASELINE_BR,
                "heart_bpm": BASELINE_HR,
                "usual_wake": "06:50",
                "usual_sleep": "22:15",
                "daytime_room_changes": 21,
                "night_bathroom_visits": 1.6,
                "learned_from_days": 14,
            },
        },
        "sensors": [
            {"id": "radar-br", "room": "BR", "type": "60 GHz mmWave", "status": "online"},
            {"id": "radar-lr", "room": "LR", "type": "60 GHz mmWave", "status": "online"},
            {"id": "radar-ba", "room": "BA", "type": "60 GHz mmWave", "status": "online"},
            {"id": "hub", "room": "LR", "type": "Edge hub (on-device inference)", "status": "online"},
        ],
        "rooms": {k: {"en": v[0], "zh": v[1]} for k, v in ROOMS.items()},
        "scenarios": scenarios,
    }

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    with OUT_JSON.open("w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"wrote {OUT_JSON} ({OUT_JSON.stat().st_size/1024:.0f} KB)")

    with OUT_CSV.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["scenario", "event_id", "type", "start_iso", "end_iso",
                    "severity", "label_en", "label_zh", "note_en", "note_zh"])
        for s in scenarios:
            for e in s["ground_truth"]:
                w.writerow([s["id"], e["id"], e["type"], e["start_iso"], e["end_iso"],
                            e["severity"], e["label_en"], e["label_zh"],
                            e["note_en"], e["note_zh"]])
    print(f"wrote {OUT_CSV}")


if __name__ == "__main__":
    main()
