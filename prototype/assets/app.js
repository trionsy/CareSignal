/* CareSignal — demo application
   All data is simulated. Runs entirely in the browser; no network calls. */

(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const state = {
    lang: "en",
    scenarioId: "fall",
    idx: 128,
    playing: false,
    speed: 240,
    view: "live",
    showGT: true,
    ack: new Set(),
    selectedAlert: null,
  };

  let DB = null;
  let MODEL = null;
  const derived = {};
  let rafId = null;
  let lastTs = 0;
  let lastPaint = 0;

  const STARTS = {
    normal: 390, fall: 128, inactivity: 535, respiratory: 175,
    wandering: 60, adl: 430,
  };

  const SCENARIO_ORDER = ["normal", "fall", "inactivity", "respiratory", "wandering", "adl"];

  const ACT = {
    sleep: ["Sleeping", "睡眠"],
    nap: ["Napping", "午睡"],
    wake: ["Awake in bed", "清醒卧床"],
    wash: ["Washing", "洗漱"],
    breakfast: ["Breakfast", "早餐"],
    cook: ["Cooking", "做饭"],
    dinner: ["Meal", "用餐"],
    rest: ["Resting", "休息"],
    read: ["Reading", "阅读"],
    tv: ["Watching TV", "看电视"],
    walk: ["Walking", "走动"],
    stand: ["Standing still", "静止站立"],
    assist: ["With a carer", "有人陪护"],
    exercise: ["Exercising", "锻炼"],
    bend: ["Bending / reaching", "弯腰取物"],
    lie_sofa: ["Lying on the sofa", "沙发躺卧"],
  };

  const FLOOR = {
    LR: { x: 20, y: 20, w: 300, h: 170, cx: 170, cy: 105 },
    KT: { x: 330, y: 20, w: 170, h: 120, cx: 415, cy: 78 },
    BA: { x: 330, y: 150, w: 170, h: 200, cx: 415, cy: 248 },
    BR: { x: 20, y: 200, w: 210, h: 160, cx: 125, cy: 280 },
    EN: { x: 240, y: 200, w: 80, h: 160, cx: 280, cy: 280 },
  };

  const ROOM_COLORS = {
    BR: "#7fa99e", LR: "#4fa896", KT: "#d0a15a",
    BA: "#7e92a2", EN: "#a99f8c", OUT: "#c9c4b8",
  };

  const t = (en, zh) => (state.lang === "zh" ? zh : en);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pct = (v) => `${Math.round(v)}%`;

  function fmt(min) {
    const m = Math.floor(min);
    const hh = Math.floor(m / 60);
    const mm = m % 60;
    if (hh >= 24) return "24:00";
    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  }

  function confPct(c) {
    const v = Math.min(99.9, Math.max(1, c * 100));
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  }

  function dur(min) {
    const m = Math.max(0, Math.round(min));
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (state.lang === "zh") return h ? `${h} 小时 ${r} 分` : `${r} 分钟`;
    if (h === 0) return `${r} min`;
    return r ? `${h} h ${r} min` : `${h} h`;
  }

  function dateLabel() {
    return state.lang === "zh" ? "2026年12月21日 周一" : "Mon 21 Dec 2026";
  }

  function roomName(code) {
    const r = DB.rooms[code];
    if (!r) return code;
    return state.lang === "zh" ? r.zh : r.en;
  }

  function actName(code) {
    const a = ACT[code] || [code, code];
    return state.lang === "zh" ? a[1] : a[0];
  }

  /* ---------------- data & detection ---------------- */

  function riskScore(f) {
    const raw = -3.6
      + 4.2 * f.fall
      + 2.2 * Math.min(1.5, f.inact)
      + 1.8 * f.breathDev
      + 0.8 * f.hrDev
      + 0.6 * f.wander
      + 0.5 * f.confined;
    return 100 / (1 + Math.exp(-raw));
  }

  function riskContrib(f) {
    return [
      { key: "fall", label: t("Fall signature", "跌倒特征"), value: 4.2 * f.fall },
      { key: "inact", label: t("Low activity", "活动过少"), value: 2.2 * Math.min(1.5, f.inact) },
      { key: "breath", label: t("Breathing vs baseline", "呼吸偏离基线"), value: 1.8 * f.breathDev },
      { key: "hr", label: t("Heart rate vs baseline", "心率偏离基线"), value: 0.8 * f.hrDev },
      { key: "wander", label: t("Night restlessness", "夜间不安"), value: 0.6 * f.wander },
      { key: "confined", label: t("Room confinement", "房间受限"), value: 0.5 * f.confined },
    ];
  }

  function alertTitle(type) {
    switch (type) {
      case "fall": return t("Fall detected in the bathroom", "卫生间检测到跌倒");
      case "inactivity": return t("Prolonged daytime inactivity", "白天长时间无活动");
      case "respiratory": return t("Breathing far above baseline", "呼吸频率明显高于基线");
      case "night_wandering": return t("Repeated night-time wandering", "夜间反复游走");
      default: return type;
    }
  }

  function alertSummary(type, r, extra) {
    if (type === "fall") {
      return t(
        `A radar height drop of ${extra.drop} m, a ${extra.impact} g impact and ${extra.immobile} min without getting up. The immobility guard confirms this is not a bend or a sit-down.`,
        `雷达检测到 ${extra.drop} 米高度骤降、${extra.impact} g 冲击，并且 ${extra.immobile} 分钟未起身。静止校验排除了弯腰或坐下等日常动作。`
      );
    }
    if (type === "inactivity") {
      return t(
        `No room-to-room movement for ${extra.low} minutes during the day. Last seen in the ${roomName(r.room).toLowerCase()}; breathing and heart rate are both above her personal baseline.`,
        `白天已连续 ${extra.low} 分钟没有跨房间活动。最后位置为${roomName(r.room)}；呼吸与心率均高于个人基线。`
      );
    }
    if (type === "respiratory") {
      return t(
        `Breathing stayed at ${r.br} breaths/min for ${extra.run} minutes while asleep, versus a 14-day baseline of ${DB.resident.baseline.breath_bpm} breaths/min. Heart rate is ${r.hr} bpm.`,
        `睡眠中呼吸频率连续 ${extra.run} 分钟维持在 ${r.br} 次/分，而 14 天基线为 ${DB.resident.baseline.breath_bpm} 次/分。心率为 ${r.hr} 次/分。`
      );
    }
    return t(
      `${extra.visits} bathroom visits between 00:00 and 05:00, plus ${extra.wander} minutes moving between the living room and the entry.`,
      `00:00-05:00 间 ${extra.visits} 次起夜，并在客厅与玄关之间走动 ${extra.wander} 分钟。`
    );
  }

  function deriveAll() {
    for (const sc of DB.scenarios) {
      derived[sc.id] = deriveScenario(sc);
    }
  }

  function deriveScenario(sc) {
    const rows = sc.minutes;
    const baseBr = DB.resident.baseline.breath_bpm;
    const baseHr = DB.resident.baseline.heart_bpm;
    const feats = [];
    const alerts = [];
    const baEntries = [];
    let lowRun = 0;
    let brHigh = 0;
    let lastRoom = null;
    let fallCand = null;
    let lowSince = 0;
    let rejected = 0;
    const flags = { fall: false, inactivity: false, respiratory: false, night_wandering: false };

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const daytime = i >= 420 && i < 1320;
      if (r.room !== lastRoom) { lowRun = 0; lastRoom = r.room; }
      lowRun = r.presence && r.motion < 0.045 ? lowRun + 1 : 0;
      brHigh = r.presence && r.br >= 24 ? brHigh + 1 : 0;

      if (i > 0 && r.room === "BA" && rows[i - 1].room !== "BA") baEntries.push(i);
      let recentBa = 0;
      for (let k = baEntries.length - 1; k >= 0; k--) {
        if (baEntries[k] > i - 240) recentBa++; else break;
      }

      const night = i < 300;
      const f = {
        fall: r.fall,
        inact: daytime ? Math.min(1.5, lowRun / 90) : 0,
        breathDev: r.presence ? Math.min(2.5, Math.abs(r.br - baseBr) / 5) : 0,
        hrDev: r.presence ? Math.min(2.5, Math.abs(r.hr - baseHr) / 25) : 0,
        wander: night ? Math.min(1.5, recentBa / 3) : 0,
        confined: r.presence && daytime ? Math.min(1, r.since / 180) : 0,
        lowRun, recentBa,
      };
      f.risk = riskScore(f);
      feats.push(f);

      // Fall: model threshold + 2 min of confirmed immobility (a latch, so a
      // single false frame does not page anyone).
      if (r.fall >= 0.7 && !fallCand) { fallCand = { i, prob: r.fall }; lowSince = 0; }
      if (fallCand && i > fallCand.i) {
        if (r.motion < 0.045) lowSince++; else lowSince = 0;
        if (lowSince >= 2 && !flags.fall) {
          const trace = sc.fall_trace;
          const drop = trace ? "1.22" : "1.2";
          const impact = trace ? "3.4" : "3.1";
          alerts.push(buildAlertAt(sc, "fall", i, {
            drop, impact, immobile: Math.round(lowRun),
          }, f));
          flags.fall = true;
          fallCand = null;
        } else if (i - fallCand.i > 6) {
          rejected++;
          fallCand = null;
        }
      }

      // Inactivity
      if (daytime && lowRun === 90 && !flags.inactivity) {
        alerts.push(buildAlertAt(sc, "inactivity", i, { low: lowRun }, f));
        flags.inactivity = true;
      }

      // Nocturnal respiratory anomaly
      if (brHigh === 6 && !flags.respiratory) {
        alerts.push(buildAlertAt(sc, "respiratory", i, { run: brHigh }, f));
        flags.respiratory = true;
      }

      // Night wandering: third bathroom entry inside a 4-hour window
      if (night && i > 0 && r.room === "BA" && rows[i - 1].room !== "BA"
          && recentBa >= 3 && !flags.night_wandering) {
        alerts.push(buildAlertAt(sc, "night_wandering", i, {
          visits: recentBa, wander: 12,
        }, f));
        flags.night_wandering = true;
      }
    }

    return { feats, alerts, rejected };
  }

  // Build an alert against a specific scenario (state.scenarioId may differ
  // during pre-computation).
  function buildAlertAt(sc, type, i, extra, f) {
    const r = sc.minutes[i];
    let severity = "warning";
    let confidence = 0.85;
    if (type === "fall") {
      severity = "critical";
      confidence = sc.fall_trace
        ? clamp(tracePrediction(sc.fall_trace).probability, 0.7, 0.999)
        : clamp(r.fall, 0.7, 0.99);
    }
    if (type === "inactivity") { severity = "critical"; confidence = 0.88; }
    if (type === "respiratory") confidence = 0.91;
    if (type === "night_wandering") confidence = 0.82;

    const title = alertTitle(type);
    const summary = alertSummary(type, r, extra);
    const evidence = [
      { label: t("Room", "房间"), value: roomName(r.room) },
      { label: t("Motion", "动作"), value: `${r.motion.toFixed(2)}` },
      { label: t("Breathing", "呼吸"), value: `${r.br.toFixed(1)} br/min` },
      { label: t("Heart rate", "心率"), value: `${r.hr.toFixed(0)} bpm` },
      { label: t("Risk score", "风险分"), value: `${Math.round(f.risk)}/100` },
    ];
    if (type === "fall") {
      evidence.unshift({ label: t("Raw-window model", "原始窗口模型"), value: `${confPct(confidence)}%` });
    }
    return {
      id: `${sc.id}-${type}-${i}`, type, i, time: fmt(i), severity, confidence,
      title, summary, evidence, extra, ack: false,
    };
  }

  function currentScenario() {
    return DB.scenarios.find((s) => s.id === state.scenarioId);
  }

  function currentIdx() {
    return clamp(Math.floor(state.idx), 0, 1439);
  }

  function alertsSoFar() {
    return derived[state.scenarioId].alerts.filter((a) => a.i <= currentIdx());
  }

  /* ---------------- boot ---------------- */

  async function boot() {
    try {
      const [dataRes, modelRes] = await Promise.all([
        fetch("data/scenarios.json"),
        fetch("data/fall_model.json"),
      ]);
      if (!dataRes.ok || !modelRes.ok) throw new Error("data files not found");
      DB = await dataRes.json();
      MODEL = await modelRes.json();
    } catch (err) {
      document.body.innerHTML = `<div style="padding:40px;font-family:system-ui">
        <h2>CareSignal</h2><p>Could not load the simulated data. Run a local server from the
        <code>prototype/</code> folder: <code>python -m http.server 8080</code>, then open
        <code>http://localhost:8080</code>.</p><p style="color:#777">${esc(err.message)}</p></div>`;
      return;
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get("lang") === "zh") state.lang = "zh";
    const qScenario = params.get("scenario");
    if (qScenario && DB.scenarios.some((s) => s.id === qScenario)) state.scenarioId = qScenario;
    if (params.get("gt") === "0") state.showGT = false;

    deriveAll();
    applyStaticI18n();
    buildScenarioSelect();
    bindEvents();
    setScenario(state.scenarioId, true);

    if (params.has("t")) state.idx = clamp(Number(params.get("t")) || 0, 0, 1439);
    const qView = params.get("view");
    if (["live", "timeline", "alerts", "model"].includes(qView)) {
      state.view = qView;
      $$(".tab").forEach((b) => b.classList.toggle("active", b.dataset.view === qView));
      $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${qView}`));
    }
    const qAlert = params.get("alert");
    if (qAlert) state.selectedAlert = qAlert;

    renderAll();
    renderModelView();
    requestAnimationFrame(() => {
      drawLiveCharts();
      drawTimeline();
    });
  }

  /* ---------------- i18n ---------------- */

  function applyStaticI18n() {
    document.documentElement.lang = state.lang === "zh" ? "zh-CN" : "en";
    $$("[data-en]").forEach((el) => {
      const value = state.lang === "zh" ? el.dataset.zh : el.dataset.en;
      if (value != null) el.textContent = value;
    });
    $$(".lang-toggle button").forEach((b) => b.classList.toggle("active", b.dataset.lang === state.lang));
  }

  /* ---------------- sidebar ---------------- */

  function buildScenarioSelect() {
    const sel = $("#scenario-select");
    sel.innerHTML = "";
    for (const id of SCENARIO_ORDER) {
      const sc = DB.scenarios.find((s) => s.id === id);
      if (!sc) continue;
      const opt = document.createElement("option");
      opt.value = id;
      opt.textContent = state.lang === "zh" ? sc.name_zh : sc.name_en;
      sel.appendChild(opt);
    }
    sel.value = state.scenarioId;
  }

  function renderResident() {
    const r = DB.resident;
    const b = r.baseline;
    $("#resident-card").innerHTML = `
      <div class="resident-top">
        <div class="avatar">${state.lang === "zh" ? "林" : "L"}</div>
        <div>
          <div class="resident-name">${esc(state.lang === "zh" ? r.name_zh : r.name_en)}</div>
          <div class="resident-meta">${r.age} · ${t("lives alone", "独居")}</div>
        </div>
        <div class="resident-live"><span class="dot-live"></span>${t("LIVE", "在线")}</div>
      </div>
      <div class="tag-row">
        <span class="tag">${t("Hypertension", "高血压")}</span>
        <span class="tag">${t("Mild arthritis", "轻度关节炎")}</span>
        <span class="tag teal">${t("Son nearby by phone", "儿子电话可联系")}</span>
      </div>
      <div class="baseline-grid">
        <div class="baseline-item"><div class="b-label">${t("Breathing baseline", "呼吸基线")}</div><div class="b-value">${b.breath_bpm}<small>br/min</small></div></div>
        <div class="baseline-item"><div class="b-label">${t("Heart baseline", "心率基线")}</div><div class="b-value">${b.heart_bpm}<small>bpm</small></div></div>
        <div class="baseline-item"><div class="b-label">${t("Usual wake", "通常起床")}</div><div class="b-value">${b.usual_wake}</div></div>
        <div class="baseline-item"><div class="b-label">${t("Usual sleep", "通常入睡")}</div><div class="b-value">${b.usual_sleep}</div></div>
      </div>`;
  }

  function renderScenarioPanel() {
    const sc = currentScenario();
    $("#scenario-select").value = sc.id;
    $("#scenario-blurb").textContent = state.lang === "zh" ? sc.blurb_zh : sc.blurb_en;
    $("#scenario-note").textContent = state.lang === "zh"
      ? `场景概要：${sc.narrative_zh}`
      : `Scenario synopsis: ${sc.narrative_en}`;
    const start = STARTS[sc.id] ?? 0;
    $("#time-slider").value = String(currentIdx());
    $("#slider-now").textContent = fmt(currentIdx());
    $("#slider-start").textContent = "00:00";
    $("#slider-end").textContent = "24:00";
    updateScrubFill();
    $("#jump-btn").disabled = false;

    const hasEvent = sc.ground_truth.length > 0;
    $("#jump-btn").innerHTML = hasEvent
      ? `<span>${t("Jump to the key moment", "跳到关键时刻")} · ${fmt(Math.max(0, sc.ground_truth[0].start - 4))}</span>`
      : `<span>${t("Jump to the busiest moment", "跳到最忙时段")} · ${fmt(Math.max(0, start))}</span>`;
  }

  function updateScrubFill() {
    const el = $("#time-slider");
    const p = (Number(el.value) / 1439) * 100;
    el.style.setProperty("--fill", `${p}%`);
  }

  function updatePlayButton() {
    const icon = $(".play-icon");
    const label = $("#play-label");
    if (state.playing) {
      icon.textContent = "❚❚";
      label.textContent = t("Pause", "暂停");
    } else {
      icon.textContent = "▶";
      label.textContent = t("Play the day", "播放全天");
    }
  }

  /* ---------------- live view ---------------- */

  function statusInfo(alerts) {
    const r = currentScenario().minutes[currentIdx()];
    const last = alerts[alerts.length - 1];
    if (last && currentIdx() - last.i < 240) {
      const critical = last.severity === "critical";
      return {
        text: critical ? t("Alert raised", "已触发警报") : t("Attention needed", "需要关注"),
        sub: t(`Last alert ${last.time}`, `最近警报 ${last.time}`),
        dot: critical ? "red" : "warn",
      };
    }
    if (!r.presence) {
      return { text: t("Away from home", "外出中"), sub: t("No presence detected", "未检测到在家"), dot: "" };
    }
    return { text: t("All clear", "一切正常"), sub: t("No alert-level anomaly", "无警报级异常"), dot: "" };
  }

  function renderKpis() {
    const sc = currentScenario();
    const i = currentIdx();
    const r = sc.minutes[i];
    const f = derived[sc.id].feats[i];
    const alerts = alertsSoFar();
    const st = statusInfo(alerts);
    const risk = f.risk;
    const band = risk >= 60 ? "red" : risk >= 35 ? "warn" : "";
    const bandLabel = risk >= 60 ? t("High", "高") : risk >= 35 ? t("Elevated", "偏高") : t("Low", "低");
    const room = r.presence ? roomName(r.room) : t("Away", "外出");
    const since = r.presence ? dur(r.since) : t("no presence", "无人");
    const statusText = r.sleep ? t("Asleep", "睡眠中") : r.presence ? actName(r.act) : t("Out", "外出");

    $("#kpis").innerHTML = `
      <div class="kpi">
        <div class="kpi-label">${t("Status", "状态")}</div>
        <div class="kpi-value"><span class="status-dot ${st.dot}"></span>${st.text}</div>
        <div class="kpi-sub">${st.sub}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${t("Local time", "本地时间")}</div>
        <div class="kpi-value">${fmt(i)} <small>${t("simulated", "模拟")}</small></div>
        <div class="kpi-sub">${dateLabel()}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${t("Risk score", "风险评分")}</div>
        <div class="risk-kpi">
          ${gaugeSVG(risk)}
          <div>
            <div class="gauge-num">${Math.round(risk)}<span style="font-size:11px;color:var(--muted)">/100</span></div>
            <div class="gauge-label">${bandLabel}</div>
          </div>
        </div>
        <div class="kpi-sub">${t("Transparent evidence fusion", "透明证据融合")}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">${t("Presence", "当前位置")}</div>
        <div class="kpi-value">${room}</div>
        <div class="kpi-sub">${statusText} · ${since}</div>
      </div>`;
    $("#risk-pill").textContent = `${Math.round(risk)} · ${bandLabel}`;
    $("#risk-pill").className = `risk-pill ${band}`;
  }

  function gaugeSVG(risk) {
    const color = risk >= 60 ? "#c0392b" : risk >= 35 ? "#c98a1c" : "#0e7c6b";
    return `<svg class="gauge" viewBox="0 0 100 56" aria-hidden="true">
      <path d="M8 50 A42 42 0 0 1 92 50" fill="none" stroke="#e9e5da" stroke-width="8" stroke-linecap="round"/>
      <path d="M8 50 A42 42 0 0 1 92 50" fill="none" stroke="${color}" stroke-width="8"
        stroke-linecap="round" pathLength="100" stroke-dasharray="${clamp(risk, 0, 100)} 100"/>
    </svg>`;
  }

  function renderFloorplan() {
    const sc = currentScenario();
    const i = currentIdx();
    const r = sc.minutes[i];
    const active = r.presence ? r.room : null;
    const rooms = ["LR", "KT", "BA", "BR", "EN"];
    const sensors = [
      { room: "BR", x: 208, y: 348 },
      { room: "LR", x: 298, y: 38 },
      { room: "BA", x: 486, y: 166 },
    ];

    // Trail: unique room centres visited in the last 2 hours.
    const trail = [];
    let last = null;
    for (let k = Math.max(0, i - 120); k <= i; k++) {
      const room = sc.minutes[k].room;
      if (room !== last && FLOOR[room]) {
        trail.push(FLOOR[room]);
        last = room;
      }
    }
    const trailPts = trail.slice(-6).map((p) => `${p.cx},${p.cy}`).join(" ");
    const c = active ? FLOOR[active] : null;
    const jitterX = c ? 10 * Math.sin(i * 0.63 + (active.charCodeAt(0) || 1)) : 0;
    const jitterY = c ? 8 * Math.cos(i * 0.51) : 0;
    const rx = c ? clamp(c.cx + jitterX, c.x + 26, c.x + c.w - 26) : 0;
    const ry = c ? clamp(c.cy + 18 + jitterY, c.y + 56, c.y + c.h - 24) : 0;

    const roomMarkup = rooms.map((code) => {
      const room = FLOOR[code];
      const isActive = active === code;
      const act = isActive ? actName(r.act) : "";
      return `<g>
        <rect class="room ${isActive ? "active" : "dim"}" x="${room.x}" y="${room.y}" width="${room.w}" height="${room.h}" rx="8"/>
        <text class="room-label" x="${room.x + 12}" y="${room.y + 21}" text-anchor="start">${esc(roomName(code))}</text>
        <text class="room-label-en" x="${room.x + 12}" y="${room.y + 34}" text-anchor="start">${code}</text>
        ${isActive ? `<text class="room-act" x="${room.x + 12}" y="${room.y + 48}" text-anchor="start">${esc(act)}</text>` : ""}
      </g>`;
    }).join("");

    const sensorMarkup = sensors.map((s) => {
      const on = active === s.room;
      return `<g class="sensor ${on ? "on" : ""}">
        <circle class="sensor-ring" cx="${s.x}" cy="${s.y}" r="7"></circle>
        <circle class="sensor" cx="${s.x}" cy="${s.y}" r="3.2"></circle>
      </g>`;
    }).join("");

    const outMarkup = !r.presence ? `
      <g>
        <rect x="352" y="300" width="120" height="34" rx="17" fill="#f1eee5" stroke="#d4cebf"/>
        <circle cx="372" cy="317" r="4" fill="#9a968b"/>
        <text x="384" y="321" font-size="11" font-weight="600" fill="#6f746d">${t("Away from home", "外出中")}</text>
      </g>` : "";

    const furnitureMarkup = `<g class="furniture">
      <rect x="62" y="72" width="84" height="30" rx="7"/>
      <circle cx="184" cy="122" r="14"/>
      <rect x="286" y="56" width="7" height="44" rx="2"/>
      <rect x="150" y="292" width="58" height="52" rx="6"/>
      <rect x="402" y="104" width="78" height="17" rx="4"/>
      <circle cx="362" cy="210" r="9"/>
      <rect x="468" y="300" width="26" height="34" rx="3"/>
      <rect x="250" y="322" width="58" height="14" rx="3"/>
    </g>`;

    $("#floorplan").innerHTML = `
      <svg viewBox="0 0 520 380" role="img" aria-label="${t("Floor plan with simulated resident position", "带有模拟老人位置的户型图")}">
        <rect x="8" y="8" width="504" height="364" rx="14" fill="none" stroke="#d4cebf" stroke-width="2"/>
        ${roomMarkup}
        ${furnitureMarkup}
        <line class="door" x1="230" y1="280" x2="240" y2="280"/>
        <line class="door" x1="320" y1="120" x2="330" y2="120"/>
        <line class="door" x1="320" y1="245" x2="330" y2="245"/>
        ${trailPts ? `<polyline class="trail" points="${trailPts}"/>` : ""}
        ${c ? `<circle class="resident-halo" cx="${rx}" cy="${ry}" r="13"/>
               <circle class="resident" cx="${rx}" cy="${ry}" r="6.5"/>` : ""}
        ${sensorMarkup}
        ${outMarkup}
      </svg>`;

    const stateEl = $("#room-state");
    if (r.presence) {
      stateEl.innerHTML = `<div class="rs-main">${esc(roomName(r.room))}</div>
        <div class="rs-sub">${esc(actName(r.act))} · ${dur(r.since)}</div>`;
    } else {
      stateEl.innerHTML = `<div class="rs-main">${t("Out", "外出")}</div>
        <div class="rs-sub">${t("no presence", "无人")}</div>`;
    }
  }

  function renderVitals() {
    const sc = currentScenario();
    const i = currentIdx();
    const r = sc.minutes[i];
    const baseBr = DB.resident.baseline.breath_bpm;
    const baseHr = DB.resident.baseline.heart_bpm;
    const brDelta = r.presence ? r.br - baseBr : 0;
    const hrDelta = r.presence ? r.hr - baseHr : 0;
    const dcls = (d) => (Math.abs(d) < 2 ? "" : d > 0 ? "up" : "down");
    const sleepTag = $("#sleep-tag");
    sleepTag.textContent = r.presence
      ? (r.sleep ? t("ASLEEP", "睡眠") : t("AWAKE", "清醒"))
      : t("NO PRESENCE", "无人");
    sleepTag.className = `tag ${r.presence ? (r.sleep ? "teal" : "") : "warn"}`;

    $("#vital-now").innerHTML = `
      <div class="vital-tile">
        <div class="v-label">${t("Breathing", "呼吸")}</div>
        <div class="v-value">${r.presence ? r.br.toFixed(0) : "—"}<small>br/min</small></div>
        <div class="v-delta ${dcls(brDelta)}">${r.presence ? `${brDelta >= 0 ? "+" : ""}${brDelta.toFixed(1)} ${t("vs baseline", "对比基线")}` : t("no signal", "无信号")}</div>
      </div>
      <div class="vital-tile">
        <div class="v-label">${t("Heart rate", "心率")}</div>
        <div class="v-value">${r.presence ? r.hr.toFixed(0) : "—"}<small>bpm</small></div>
        <div class="v-delta ${dcls(hrDelta)}">${r.presence ? `${hrDelta >= 0 ? "+" : ""}${hrDelta.toFixed(0)} ${t("vs baseline", "对比基线")}` : t("no signal", "无信号")}</div>
      </div>`;

    drawLiveCharts();
  }

  function drawLiveCharts() {
    const br = $("#chart-br");
    const hr = $("#chart-hr");
    if (!br || !hr || !br.clientWidth) return;
    const sc = currentScenario();
    const i = currentIdx();
    const from = Math.max(0, i - 180);
    const rows = sc.minutes;

    const brValues = [];
    const hrValues = [];
    for (let k = from; k <= i; k++) {
      const r = rows[k];
      brValues.push({ x: k, y: r.presence ? r.br : null });
      hrValues.push({ x: k, y: r.presence ? r.hr : null });
    }

    lineChart(br, {
      values: brValues,
      color: "#0e7c6b",
      fill: "rgba(14,124,107,.10)",
      baseline: DB.resident.baseline.breath_bpm,
      yMin: 8, yMax: 32,
      xMin: from, xMax: Math.max(i, from + 10),
      bands: liveBands(from, i, "br"),
      height: 96,
    });
    lineChart(hr, {
      values: hrValues,
      color: "#526a7a",
      fill: "rgba(82,106,122,.08)",
      baseline: DB.resident.baseline.heart_bpm,
      yMin: 50, yMax: 125,
      xMin: from, xMax: Math.max(i, from + 10),
      bands: liveBands(from, i, "hr"),
      height: 96,
    });
  }

  function liveBands(from, to) {
    const sc = currentScenario();
    if (!state.showGT) return [];
    return sc.ground_truth
      .filter((g) => g.end >= from && g.start <= to)
      .map((g) => ({ x0: g.start, x1: g.end }));
  }

  function renderBrief() {
    const sc = currentScenario();
    const i = currentIdx();
    const r = sc.minutes[i];
    const f = derived[sc.id].feats[i];
    const alerts = alertsSoFar();
    const last = alerts[alerts.length - 1];
    const baseBr = DB.resident.baseline.breath_bpm;
    const baseHr = DB.resident.baseline.heart_bpm;
    const near = (a, b) => Math.abs(a - b) < 1.5;
    let recentFall = r.fall;
    for (let k = Math.max(0, i - 5); k <= i; k++) recentFall = Math.max(recentFall, sc.minutes[k].fall);

    let p1 = "";
    if (r.presence) {
      p1 = state.lang === "zh"
        ? `林奶奶目前在${roomName(r.room)}，${actName(r.act).toLowerCase()}，已在该房间停留 ${dur(r.since)}。`
        : `Mrs. Lin is in the ${roomName(r.room).toLowerCase()}, ${actName(r.act).toLowerCase()}. She has been in this room for ${dur(r.since)}.`;
    } else {
      p1 = state.lang === "zh"
        ? `林奶奶目前不在家（模拟外出）。雷达未检测到室内有人。`
        : `Mrs. Lin is out of the apartment (simulated walk). No presence is detected indoors.`;
    }

    let p2 = "";
    if (r.presence) {
      const nearText = state.lang === "zh"
        ? (near(r.br, baseBr) && near(r.hr, baseHr) ? "接近" : "偏离")
        : (near(r.br, baseBr) && near(r.hr, baseHr) ? "close to" : "away from");
      p2 = state.lang === "zh"
        ? `呼吸 ${r.br.toFixed(1)} 次/分、心率 ${r.hr.toFixed(0)} 次/分，${nearText}她 14 天的个人基线（${baseBr} / ${baseHr}）。`
        : `Breathing is ${r.br.toFixed(1)} breaths/min and heart rate ${r.hr.toFixed(0)} bpm — ${nearText} her 14-day baseline (${baseBr} / ${baseHr}).`;
    } else {
      p2 = state.lang === "zh"
        ? `外出期间不采集生命体征，系统只记录离家与返家时间。`
        : `Vital signs are not estimated while she is away; only the leaving and return times are logged.`;
    }

    let p3 = "";
    if (last) {
      const extra = last.extra || {};
      if (last.type === "fall") {
        p3 = state.lang === "zh"
          ? `系统在 ${last.time} 发出严重跌倒警报：雷达检测到 ${extra.drop || "1.2"} 米高度下降、${extra.impact || "3.4"} g 冲击，并且 ${extra.immobile || 25} 分钟没有起身。已通知家属与社区响应员。`
          : `At ${last.time} CareSignal raised a critical fall alert: a ${extra.drop || "1.2"} m height drop, a ${extra.impact || "3.4"} g impact and ${extra.immobile || 25} minutes without getting up. Her son and the community responder were notified.`;
      } else if (last.type === "inactivity") {
        p3 = state.lang === "zh"
          ? `系统在 ${last.time} 发出静止警报：白天连续 ${extra.low || 90} 分钟没有跨房间活动，最后位置为${roomName(r.room)}。双向语音确认未得到回应。`
          : `At ${last.time} CareSignal raised an inactivity alert: ${extra.low || 90} daytime minutes without a room change, last seen in the ${roomName(r.room).toLowerCase()}. The two-way voice check got no response.`;
      } else if (last.type === "respiratory") {
        p3 = state.lang === "zh"
          ? `系统在 ${last.time} 发出呼吸异常提醒：睡眠中呼吸连续 ${extra.run || 6} 分钟高于 24 次/分，最高 ${r.br.toFixed(1)} 次/分。`
          : `At ${last.time} CareSignal flagged a breathing anomaly: ${extra.run || 6} minutes at or above 24 breaths/min during sleep, peaking at ${r.br.toFixed(1)} breaths/min.`;
      } else {
        p3 = state.lang === "zh"
          ? `系统在 ${last.time} 发出夜间游走提醒：4 小时内 ${extra.visits || 3} 次起夜，并在客厅与玄关之间反复走动。`
          : `At ${last.time} CareSignal flagged night wandering: ${extra.visits || 3} bathroom visits inside 4 hours, with repeated walking between the living room and the entry.`;
      }
    } else {
      p3 = state.lang === "zh"
        ? `未见跌倒特征，也没有达到警报级别的异常；当前活动符合她这个时段的学习规律。`
        : `No fall signature and no alert-level anomaly. Her current routine is within the range learned for this time of day.`;
    }

    let p4 = "";
    if (last) {
      p4 = state.lang === "zh"
        ? `建议：先通过双向语音确认意识与回应；若无回应，立即联系家属并派社区响应员上门。不要仅凭雷达数据做医学判断。`
        : `Recommended: use the two-way voice check to confirm she is responsive; if not, call the family contact and dispatch the community responder. Do not make a medical judgement from radar alone.`;
    } else {
      p4 = state.lang === "zh"
        ? `无需干预。下一次例行确认安排在 18:00。`
        : `No action needed. The next scheduled check-in is at 18:00.`;
    }

    $("#brief-body").innerHTML = `
      <div class="brief-lead"><span class="brief-time">${fmt(i)}</span><p>${esc(p1)}</p></div>
      <p>${esc(p2)}</p>
      <p>${esc(p3)}</p>
      <p>${esc(p4)}</p>`;

    const chips = [];
    if (r.presence) {
      chips.push({ text: `${roomName(r.room)} · ${dur(r.since)}`, cls: "" });
      chips.push({ text: `${t("Breathing", "呼吸")} ${r.br.toFixed(1)} / ${baseBr}`, cls: Math.abs(r.br - baseBr) > 3 ? "warm" : "" });
      chips.push({ text: `${t("Heart", "心率")} ${r.hr.toFixed(0)} / ${baseHr}`, cls: Math.abs(r.hr - baseHr) > 12 ? "warm" : "" });
      chips.push({ text: `${t("Minute signal", "分钟信号")} ${recentFall.toFixed(2)}`, cls: recentFall > 0.5 ? "hot" : "" });
      if (f.lowRun > 20) chips.push({ text: `${t("Low motion", "低活动")} ${f.lowRun} min`, cls: f.lowRun > 60 ? "hot" : "warm" });
    } else {
      chips.push({ text: t("No presence", "无人在家"), cls: "" });
    }
    chips.push({ text: `${t("Risk", "风险")} ${Math.round(f.risk)}/100`, cls: f.risk > 60 ? "hot" : f.risk > 35 ? "warm" : "" });
    $("#evidence-chips").innerHTML = chips.map((c) => `<span class="chip ${c.cls}">${esc(c.text)}</span>`).join("");
  }

  function renderRiskBars() {
    const sc = currentScenario();
    const i = currentIdx();
    const f = derived[sc.id].feats[i];
    const rows = riskContrib(f);
    const max = Math.max(0.5, ...rows.map((r) => r.value));
    $("#risk-bars").innerHTML = rows.map((r) => `
      <div class="risk-bar-row ${r.value / max > 0.66 ? "hot" : ""}">
        <span class="rb-label">${esc(r.label)}</span>
        <span class="rb-track"><span class="rb-fill" style="width:${(r.value / max) * 100}%"></span></span>
        <span class="rb-val">${r.value.toFixed(2)}</span>
      </div>`).join("");
  }

  function renderAlertsMini() {
    const alerts = alertsSoFar().slice().reverse();
    const box = $("#alerts-mini");
    if (!alerts.length) {
      box.innerHTML = `<div class="empty-state">
        <div class="es-icon">◌</div>
        <div class="es-title">${t("No alerts so far", "目前没有警报")}</div>
        <div class="es-sub">${t("Play the day or jump to the key moment.", "播放全天或跳到关键时刻。")}</div>
      </div>`;
      return;
    }
    box.innerHTML = alerts.slice(0, 3).map((a) => `
      <button type="button" class="alert-item ${a.severity}" data-alert="${a.id}">
        <span class="bar"></span>
        <span class="ai-body">
          <span class="ai-title"><span class="sev-dot"></span>${esc(a.title)}</span>
          <span class="ai-meta">${esc(a.evidence[0] ? `${a.evidence[0].label} ${a.evidence[0].value}` : "")}</span>
        </span>
        <span class="ai-time">${a.time}</span>
      </button>`).join("");
    $$("[data-alert]", box).forEach((btn) => {
      btn.addEventListener("click", () => openAlert(btn.dataset.alert));
    });
  }

  /* ---------------- timeline view ---------------- */

  function drawTimeline() {
    if (state.view !== "timeline") return;
    const sc = currentScenario();
    const br = $("#timeline-br");
    const hr = $("#timeline-hr");
    const rooms = $("#timeline-rooms");
    if (!br || !br.clientWidth) return;

    const brValues = sc.minutes.map((r) => ({ x: r.t, y: r.presence ? r.br : null }));
    const hrValues = sc.minutes.map((r) => ({ x: r.t, y: r.presence ? r.hr : null }));
    const bands = state.showGT ? sc.ground_truth.map((g) => ({ x0: g.start, x1: g.end })) : [];

    lineChart(br, {
      values: brValues, color: "#0e7c6b", fill: "rgba(14,124,107,.10)",
      baseline: DB.resident.baseline.breath_bpm, yMin: 8, yMax: 32,
      xMin: 0, xMax: 1440, bands, height: 140, now: state.idx,
      ticks: [0, 240, 480, 720, 960, 1200, 1440],
    });
    lineChart(hr, {
      values: hrValues, color: "#526a7a", fill: "rgba(82,106,122,.08)",
      baseline: DB.resident.baseline.heart_bpm, yMin: 50, yMax: 125,
      xMin: 0, xMax: 1440, bands, height: 140, now: state.idx,
      ticks: [0, 240, 480, 720, 960, 1200, 1440],
    });
    drawRoomRibbon(rooms, sc);
    $("#timeline-sub").textContent = `${state.lang === "zh" ? sc.name_zh : sc.name_en} · ${t("24 hours of simulated radar features", "24 小时模拟雷达特征")}`;
    $("#timeline-now").innerHTML = `<span class="status-dot"></span>${t("Playhead", "播放位置")} <b>${fmt(state.idx)}</b> · ${sc.minutes[currentIdx()].presence ? roomName(sc.minutes[currentIdx()].room) : t("Away", "外出")}`;
  }

  function drawRoomRibbon(canvas, sc) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth;
    const h = 132;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const left = 68, right = 10, top = 6, bottom = 20;
    const laneLabel = {
      BR: t("Bedroom", "卧室"), LR: t("Living", "客厅"), KT: t("Kitchen", "厨房"),
      BA: t("Bath", "卫浴"), EN: t("Entry", "玄关"), OUT: t("Away", "外出"),
    };
    const plotW = w - left - right;
    const lanes = ["BR", "LR", "KT", "BA", "EN", "OUT"];
    const laneH = (h - top - bottom) / lanes.length;
    const xOf = (m) => left + (m / 1440) * plotW;

    ctx.font = "9px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    lanes.forEach((lane, idx) => {
      const y = top + idx * laneH;
      ctx.fillStyle = "#faf7ef";
      ctx.fillRect(left, y + 1, plotW, laneH - 2);
      ctx.fillStyle = "#70776f";
      ctx.textAlign = "right";
      ctx.fillText(laneLabel[lane], left - 6, y + laneH / 2);
    });

    // merge consecutive minutes into runs
    let start = 0;
    for (let i = 1; i <= 1440; i++) {
      const room = i < 1440 ? sc.minutes[i].room : null;
      const prev = sc.minutes[start].room;
      if (i === 1440 || room !== prev) {
        const lane = lanes.indexOf(prev);
        if (lane >= 0) {
          const y = top + lane * laneH;
          ctx.fillStyle = ROOM_COLORS[prev] || "#bbb";
          ctx.fillRect(xOf(start), y + 1.5, Math.max(1, xOf(i) - xOf(start)), laneH - 3);
        }
        start = i;
      }
    }

    // hour grid + labels
    ctx.strokeStyle = "rgba(23,32,29,.12)";
    ctx.lineWidth = 1;
    for (let k = 0; k <= 6; k++) {
      const x = xOf(k * 240);
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, h - bottom + 2); ctx.stroke();
      ctx.fillStyle = "#8b918a";
      ctx.textAlign = k === 0 ? "left" : k === 6 ? "right" : "center";
      ctx.fillText(k === 6 ? "24:00" : `${String(k * 4).padStart(2, "0")}:00`, x, h - 10);
    }

    // annotation brackets
    if (state.showGT) {
      sc.ground_truth.forEach((g) => {
        const x0 = xOf(g.start), x1 = xOf(g.end);
        ctx.fillStyle = g.severity === "critical" ? "rgba(209,58,48,.16)" : "rgba(213,133,18,.16)";
        ctx.fillRect(x0, top, Math.max(2, x1 - x0), h - top - bottom);
        ctx.strokeStyle = g.severity === "critical" ? "rgba(209,58,48,.6)" : "rgba(213,133,18,.6)";
        ctx.beginPath(); ctx.moveTo(x0, top); ctx.lineTo(x0, h - bottom); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x1, top); ctx.lineTo(x1, h - bottom); ctx.stroke();
      });
    }

    const nx = xOf(clamp(state.idx, 0, 1439));
    ctx.strokeStyle = "#17201d";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(nx, top); ctx.lineTo(nx, h - bottom); ctx.stroke();
  }

  function renderAnnotationTable() {
    const rows = [];
    for (const id of SCENARIO_ORDER) {
      const sc = DB.scenarios.find((s) => s.id === id);
      if (!sc) continue;
      if (!sc.ground_truth.length) {
        rows.push(`<tr>
          <td>${esc(state.lang === "zh" ? sc.name_zh : sc.name_en)}</td>
          <td class="num">—</td>
          <td><span class="type-chip">${t("negative control", "阴性对照")}</span></td>
          <td>${t("No labeled event", "无标注事件")}</td>
        </tr>`);
        continue;
      }
      sc.ground_truth.forEach((g) => {
        rows.push(`<tr>
          <td>${esc(state.lang === "zh" ? sc.name_zh : sc.name_en)}</td>
          <td class="num">${fmt(g.start)}–${fmt(g.end)}</td>
          <td><span class="type-chip ${g.severity}">${esc(g.type)}</span></td>
          <td>${esc(state.lang === "zh" ? g.label_zh : g.label_en)}</td>
        </tr>`);
      });
    }
    $("#annotation-table").innerHTML = `<table class="data">
      <thead><tr>
        <th>${t("Scenario", "场景")}</th><th>${t("Window", "区间")}</th>
        <th>${t("Type", "类型")}</th><th>${t("Annotation", "标注")}</th>
      </tr></thead><tbody>${rows.join("")}</tbody></table>`;
    const events = DB.scenarios.reduce((n, s) => n + s.ground_truth.length, 0);
    $("#annotation-count").textContent = `${events} ${t("events", "个事件")} · 2 ${t("negative controls", "个阴性对照")}`;
  }

  function evaluate() {
    let tp = 0, fp = 0, fn = 0;
    const rows = [];
    for (const id of SCENARIO_ORDER) {
      const sc = DB.scenarios.find((s) => s.id === id);
      if (!sc) continue;
      const det = derived[id].alerts;
      const gts = sc.ground_truth;
      const usedDet = new Set();
      let matched = 0;
      for (const g of gts) {
        const hit = det.find((a) => !usedDet.has(a.id) && a.type === g.type
          && a.i >= g.start - 10 && a.i <= g.end + 10);
        if (hit) { usedDet.add(hit.id); matched++; tp++; }
        else fn++;
      }
      for (const a of det) if (!usedDet.has(a.id)) fp++;
      let result = "—";
      if (gts.length === 0) result = det.length === 0 ? t("clean (no false alert)", "无误报") : t("false alert", "误报");
      else if (matched === gts.length) result = t("all matched", "全部命中");
      else if (matched === 0) result = t("missed", "漏检");
      else result = t("partially matched", "部分命中");
      rows.push({ sc, gts: gts.length, det: det.length, matched, rejected: derived[id].rejected, result });
    }
    const precision = tp + fp ? tp / (tp + fp) : 1;
    const recall = tp + fn ? tp / (tp + fn) : 1;
    return { tp, fp, fn, precision, recall, rows };
  }

  function renderEvaluation() {
    const ev = evaluate();
    $("#eval-summary").innerHTML = `
      <div class="eval-grid">
        <div class="eval-tile"><div class="e-label">${t("Matched", "命中")}</div><div class="e-value">${ev.tp}/4</div><div class="e-sub">${t("labeled events", "个标注事件")}</div></div>
        <div class="eval-tile"><div class="e-label">${t("False alerts", "误报")}</div><div class="e-value">${ev.fp}</div><div class="e-sub">${t("on 2 clean days", "在 2 个无事件日")}</div></div>
        <div class="eval-tile"><div class="e-label">${t("Precision", "精确率")}</div><div class="e-value">${pct(ev.precision * 100)}</div><div class="e-sub">${t("scenario level", "场景级")}</div></div>
        <div class="eval-tile"><div class="e-label">${t("Recall", "召回率")}</div><div class="e-value">${pct(ev.recall * 100)}</div><div class="e-sub">${t("scenario level", "场景级")}</div></div>
      </div>`;
    $("#eval-table").innerHTML = `<table class="data">
      <thead><tr>
        <th>${t("Scenario", "场景")}</th><th>${t("Labeled", "标注")}</th>
        <th>${t("Detected", "检出")}</th><th>${t("Rejected ADL candidates", "被排除的日常候选")}</th>
        <th>${t("Result", "结果")}</th>
      </tr></thead><tbody>
      ${ev.rows.map((r) => `<tr>
        <td>${esc(state.lang === "zh" ? r.sc.name_zh : r.sc.name_en)}</td>
        <td class="num">${r.gts}</td>
        <td class="num">${r.det}</td>
        <td class="num">${r.rejected || "—"}</td>
        <td>${esc(r.result)}</td>
      </tr>`).join("")}
      </tbody></table>`;
  }

  /* ---------------- alerts view ---------------- */

  function openAlert(id) {
    state.selectedAlert = id;
    switchView("alerts");
    renderAlertsView();
  }

  function renderAlertsView() {
    const alerts = alertsSoFar().slice().reverse();
    const list = $("#alerts-list");
    const detail = $("#alert-detail");
    $("#alerts-count-tag").textContent = `${alerts.length} ${t("today", "今日")}`;
    $("#alerts-count-tag").className = `tag ${alerts.length ? "red" : ""}`;

    if (!alerts.length) {
      list.innerHTML = `<div class="empty-state">
        <div class="es-icon">◌</div>
        <div class="es-title">${t("No alerts yet", "暂无警报")}</div>
        <div class="es-sub">${t("Play the day, or jump to the key moment.", "播放全天，或跳到关键时刻。")}</div>
      </div>`;
      const sc = currentScenario();
      detail.innerHTML = `<div class="empty-state" style="padding:60px 20px">
        <div class="es-icon">◎</div>
        <div class="es-title">${t("Nothing needs a human yet", "暂无需人工介入")}</div>
        <div class="es-sub" style="max-width:420px;margin:6px auto 0">
          ${t("Alert cards appear here with the exact evidence, the model output and the escalation chain. No alert-level anomaly has occurred in the selected window yet.",
              "警报卡会显示完整证据、模型输出与升级链路。当前时间窗内还没有警报级异常。")}
        </div>
      </div>`;
      return;
    }

    if (!state.selectedAlert || !alerts.some((a) => a.id === state.selectedAlert)) {
      state.selectedAlert = alerts[0].id;
    }

    list.innerHTML = alerts.map((a) => `
      <button type="button" class="alert-item ${a.severity} ${a.id === state.selectedAlert ? "selected" : ""}" data-alert="${a.id}">
        <span class="bar"></span>
        <span class="ai-body">
          <span class="ai-title"><span class="sev-dot"></span>${esc(a.title)}</span>
          <span class="ai-meta">${a.time} · ${confPct(a.confidence)}% ${t("confidence", "置信度")}</span>
        </span>
        <span class="ai-time">${a.severity === "critical" ? t("CRITICAL", "严重") : t("WARN", "提醒")}</span>
      </button>`).join("");
    $$("[data-alert]", list).forEach((b) => b.addEventListener("click", () => {
      state.selectedAlert = b.dataset.alert;
      renderAlertsView();
    }));

    const a = alerts.find((x) => x.id === state.selectedAlert) || alerts[0];
    const sc = currentScenario();
    const acknowledged = state.ack.has(a.id);
    const mi = currentIdx();
    const step2 = acknowledged || mi >= a.i + 1;
    const step3 = acknowledged || mi >= a.i + 3;
    const trace = sc.fall_trace && a.type === "fall" ? sc.fall_trace : null;

    let traceHTML = "";
    if (trace) {
      const pred = tracePrediction(trace);
      traceHTML = `<div class="ad-trace">
        <h3>${t("Radar motion trace (simulated, 10 Hz)", "雷达运动轨迹特征（模拟，10 Hz）")}</h3>
        <canvas id="fall-trace" height="110"></canvas>
        <div class="trace-metrics">
          <span class="trace-metric">${t("Height drop (context)", "高度下降（参考）")} <b>${pred.stats.heightDrop.toFixed(2)} m</b></span>
          <span class="trace-metric">${t("Downward speed", "下落速度")} <b>${pred.stats.downSpeed.toFixed(2)} m/s</b></span>
          <span class="trace-metric">${t("Impact (context)", "冲击（参考）")} <b>${pred.stats.impact.toFixed(1)} g</b></span>
          <span class="trace-metric">${t("Floor ratio", "地面占比")} <b>${pred.stats.floor.toFixed(2)}</b></span>
          <span class="trace-metric">${t("Immobility", "静止")} <b>≥${pred.stats.immobility.toFixed(0)} s</b></span>
          <span class="trace-metric">${t("Model P(fall)", "模型跌倒概率")} <b>${Math.min(99.9, pred.probability * 100).toFixed(1)}%</b></span>
        </div>
        <p class="chart-foot">${t("Classifier: logistic regression over 3 features (downward speed, floor ratio, immobility), threshold 0.70, executed in the browser. Height drop and impact are shown for context only.",
          "分类器：3 特征逻辑回归（下落速度、地面占比、静止时长），阈值 0.70，在浏览器内执行。高度下降与冲击仅用于展示。")}</p>
      </div>`;
    }

    const ackLabel = acknowledged
      ? t("Responder dispatched ✓", "已派出响应员 ✓")
      : t("Acknowledge & dispatch responder", "确认并派出响应员");

    detail.innerHTML = `<div class="alert-detail">
      <div class="ad-head">
        <div class="ad-icon ${a.severity === "critical" ? "" : "warning"}">${a.type === "fall" ? "!" : "◔"}</div>
        <div>
          <div class="ad-title">${esc(a.title)}</div>
          <div class="ad-meta">${a.time} · ${dateLabel()} · ${t("alert id", "警报编号")} ${esc(a.id)}</div>
        </div>
        <div class="confidence">
          <div class="c-val">${confPct(a.confidence)}%</div>
          <div class="c-label">${t("confidence", "置信度")}</div>
        </div>
      </div>

      <div class="ad-section">
        <h3>${t("What happened", "发生了什么")}</h3>
        <p class="ad-summary">${esc(a.summary)}</p>
      </div>

      <div class="ad-section">
        <h3>${t("Evidence used", "使用的证据")}</h3>
        <div class="ad-evidence">
          ${a.evidence.map((e) => `<div class="evidence-box">
            <div class="eb-label">${esc(e.label)}</div>
            <div class="eb-value">${esc(e.value)}</div>
          </div>`).join("")}
        </div>
      </div>

      <div class="ad-section">
        <h3>${t("Response chain", "响应链路")}</h3>
        <div class="escalation">
          <div class="esc-step done">
            <div class="es-num">T+0</div>
            <div class="es-title">${t("In-home voice check", "屋内双向语音")}</div>
            <div class="es-sub">${t("Hub asks Mrs. Lin to respond", "网关呼叫林奶奶回应")}</div>
            <span class="es-check">✓</span>
          </div>
          <div class="esc-step ${step2 ? "done" : "active"}">
            <div class="es-num">T+1 ${t("min", "分钟")}</div>
            <div class="es-title">${t("Family notified", "通知家属")}</div>
            <div class="es-sub">${t("App push + phone call to her son", "App 推送并电话通知儿子")}</div>
            ${step2 ? '<span class="es-check">✓</span>' : ""}
          </div>
          <div class="esc-step ${step3 ? "done" : "active"}">
            <div class="es-num">T+3 ${t("min", "分钟")}</div>
            <div class="es-title">${t("Community responder", "社区响应员")}</div>
            <div class="es-sub">${t("8 minutes away · dispatch on no response", "距家 8 分钟 · 无回应即上门")}</div>
            ${step3 ? '<span class="es-check">✓</span>' : ""}
          </div>
        </div>
      </div>

      <div class="ad-actions">
        <button type="button" class="btn btn-teal" id="ack-btn" ${acknowledged ? "disabled" : ""}>${ackLabel}</button>
        <button type="button" class="btn btn-ghost" id="call-btn">${t("Open call script", "查看通话话术")}</button>
      </div>

      ${traceHTML}
    </div>`;

    if (trace) requestAnimationFrame(() => drawFallTrace($("#fall-trace"), trace));
    const ackBtn = $("#ack-btn");
    if (ackBtn) ackBtn.addEventListener("click", () => {
      state.ack.add(a.id);
      toast(t("Response logged. The responder is on the way.", "响应已记录，响应员正在前往。"));
      renderAlertsView();
      renderAlertsMini();
    });
    const callBtn = $("#call-btn");
    if (callBtn) callBtn.addEventListener("click", () => openCallScript(a));
  }

  function openCallScript(a) {
    const text = state.lang === "zh"
      ? `您好，我是 CareSignal 社区看护助手。系统在 ${a.time} 检测到林奶奶可能发生${a.title}。她目前${(a.evidence.find((e) => e.label === "Room" || e.label === "房间")?.value) || "在家中"}。请先确认她是否有回应；如无回应，请立即上门并联系急救。请不要仅凭本信息做医学判断。`
      : `Hello, this is the CareSignal community care assistant. At ${a.time} the system detected a possible ${a.title.toLowerCase()}. She is currently in the ${a.evidence.find((e) => e.label === "Room")?.value || "home"}. Please confirm she responds; if not, attend in person and call emergency services. Do not make a medical judgement from this message alone.`;
    openModal(t("Call script", "通话话术"), `<p class="prompt-note">${t("A short script for the community responder. It never diagnoses.", "给社区响应员的简短话术，不作任何诊断。")}</p>
      <div class="prompt-block">${esc(text)}</div>`);
  }

  /* ---------------- model view ---------------- */

  function renderModelView() {
    const m = MODEL.metrics;
    $("#model-version").textContent = `v${MODEL.version}`;
    $("#model-metrics").innerHTML = `
      <div class="metric-tile"><div class="m-label">${t("Precision", "精确率")}</div><div class="m-value">${(m.precision * 100).toFixed(1)}%</div><div class="e-sub">${t("held-out synthetic", "模拟留出集")}</div></div>
      <div class="metric-tile"><div class="m-label">${t("Recall", "召回率")}</div><div class="m-value">${(m.recall * 100).toFixed(1)}%</div><div class="e-sub">${t("held-out synthetic", "模拟留出集")}</div></div>
      <div class="metric-tile"><div class="m-label">F1</div><div class="m-value">${m.f1.toFixed(3)}</div><div class="e-sub">${m.test_samples} ${t("test frames", "测试样本")}</div></div>
      <div class="metric-tile"><div class="m-label">ROC AUC</div><div class="m-value">${m.roc_auc.toFixed(3)}</div><div class="e-sub">${t("threshold", "阈值")} ${MODEL.threshold}</div></div>`;

    const cm = m.confusion_matrix;
    $("#confusion").innerHTML = `
      <div class="c-cell head"></div><div class="c-cell head">${t("Pred. fall", "预测跌倒")}</div><div class="c-cell head">${t("Pred. not fall", "预测非跌倒")}</div>
      <div class="c-cell head">${t("Actual fall", "实际跌倒")}</div><div class="c-cell tp">${cm[1][1]}</div><div class="c-cell fn">${cm[1][0]}</div>
      <div class="c-cell head">${t("Actual not fall", "实际非跌倒")}</div><div class="c-cell fp">${cm[0][1]}</div><div class="c-cell tn">${cm[0][0]}</div>`;

    const maxW = Math.max(...MODEL.coef.map((c) => Math.abs(c)));
    $("#weights").innerHTML = MODEL.features.map((f, i) => {
      const label = state.lang === "zh" ? MODEL.feature_labels_zh[i] : MODEL.feature_labels_en[i];
      return `<div class="weight-row">
        <span class="w-label">${esc(label)}</span>
        <span class="w-track"><span class="w-fill" style="width:${(Math.abs(MODEL.coef[i]) / maxW) * 100}%"></span></span>
        <span class="w-val">${MODEL.coef[i].toFixed(2)}</span>
      </div>`;
    }).join("");
    $("#model-notes").textContent = state.lang === "zh" ? MODEL.notes_zh : MODEL.notes_en;

    $("#data-card").innerHTML = `
      <div class="data-rows">
        <div class="data-row"><span class="dr-k">${t("Scenarios", "场景")}</span><span class="dr-v">6 (${t("5 days + 1 ADL stress test", "5 个模拟日 + 1 个日常压力测试")})</span></div>
        <div class="data-row"><span class="dr-k">${t("Minute records", "分钟级记录")}</span><span class="dr-v">8,640</span></div>
        <div class="data-row"><span class="dr-k">${t("Labeled events", "标注事件")}</span><span class="dr-v">4</span></div>
        <div class="data-row"><span class="dr-k">${t("Negative controls", "阴性对照")}</span><span class="dr-v">2</span></div>
        <div class="data-row"><span class="dr-k">${t("Sensors", "传感器")}</span><span class="dr-v">${t("3 × 60 GHz mmWave", "3 × 60 GHz 毫米波")}</span></div>
        <div class="data-row"><span class="dr-k">${t("Random seed", "随机种子")}</span><span class="dr-v">20261221</span></div>
        <div class="data-row"><span class="dr-k">${t("Real personal data", "真实个人数据")}</span><span class="dr-v">0</span></div>
      </div>`;

    $("#pipeline").innerHTML = `
      <div class="pipe-step"><div class="ps-kicker">01 · SENSE</div><div class="ps-title">${t("3 mmWave radars", "3 个毫米波雷达")}</div><div class="ps-detail">${t("Presence, point cloud, phase. No camera, no audio.", "存在、点云、相位。无摄像头、无音频。")}</div></div>
      <div class="pipe-step"><div class="ps-kicker">02 · EDGE</div><div class="ps-title">${t("Feature extraction", "特征提取")}</div><div class="ps-detail">${t("1-minute aggregates on the home hub. Raw signals discarded.", "家庭网关生成分钟级聚合，原始信号即弃。")}</div></div>
      <div class="pipe-step"><div class="ps-kicker">03 · DETECT</div><div class="ps-title">${t("Fall model + baselines", "跌倒模型 + 基线")}</div><div class="ps-detail">${t("Logistic classifier + personal ADL and vital baselines.", "逻辑回归分类器 + 个人日常与生命体征基线。")}</div></div>
      <div class="pipe-step"><div class="ps-kicker">04 · FUSE</div><div class="ps-title">${t("Risk fusion", "风险融合")}</div><div class="ps-detail">${t("Six inspectable evidence terms. No black box.", "6 项可检查证据，非黑箱。")}</div></div>
      <div class="pipe-step"><div class="ps-kicker">05 · RESPOND</div><div class="ps-title">${t("Alert + escalation", "警报 + 升级")}</div><div class="ps-detail">${t("Voice check, family, community responder. Stops on first human response.", "语音确认、家属、社区响应员；有人响应即停止。")}</div></div>
      <div class="pipe-step llm"><div class="ps-kicker">06 · NARRATE</div><div class="ps-title">${t("China-hosted LLM (optional)", "国产大模型（可选）")}</div><div class="ps-detail">${t("Qwen / DeepSeek / GLM turns structured evidence into a caregiver brief.", "通义千问 / DeepSeek / 智谱将结构化证据转为家属简报。")}</div></div>`;

    $("#ai-list").innerHTML = state.lang === "zh" ? `
      <li><b>跌倒分类器</b>：3 个具有物理含义的雷达特征，逻辑回归，浏览器内推理。输出概率与特征贡献，便于人工复核。</li>
      <li><b>个人基线</b>：14 天学习起床、入睡、起夜、日间换房次数与生命体征；所有阈值相对于本人，而非人群平均。</li>
      <li><b>风险融合</b>：跌倒、静止、呼吸、心率、夜间不安、房间受限六项加权；权重固定、可审计，避免黑箱。</li>
      <li><b>简报生成（可选）</b>：仅把结构化证据交给国产大模型，不传原始雷达；提示词强制“不诊断、给证据、不确定要说明”。</li>` : `
      <li><b>Fall classifier:</b> three physically meaningful radar features, logistic regression, in-browser inference. Probability and feature contributions stay inspectable.</li>
      <li><b>Personal baselines:</b> 14 days of wake/sleep, night bathroom visits, daytime room changes and vitals. Thresholds are relative to her, not to a population average.</li>
      <li><b>Risk fusion:</b> six weighted evidence terms with fixed, documented weights. Deliberately not a black box.</li>
      <li><b>Narration (optional):</b> only structured evidence goes to a China-hosted LLM; the prompt forbids diagnosis, requires evidence and demands uncertainty be stated.</li>`;

    $("#limits-list").innerHTML = state.lang === "zh" ? `
      <li><span class="x">×</span><span>不是医疗器械，不做诊断、不用药建议，不替代医生或急救。</span></li>
      <li><span class="x">×</span><span>全部为模拟数据；未在真实老人、真实雷达或临床环境中验证。</span></li>
      <li><span class="x">×</span><span>仅 6 个模拟日、4 个标注事件，指标只能说明功能闭环，不能说明泛化能力。</span></li>
      <li><span class="x">×</span><span>毫米波在多住户、宠物、金属家具与风扇环境下可能失真，需要现场标定。</span></li>
      <li><span class="x">×</span><span>呼吸与心率由雷达相位估计，胸廓运动异常、心律失常时可能不可靠。</span></li>
      <li><span class="x">×</span><span>部署前需要知情同意、数据最小化、访问审计与误报处理流程。</span></li>` : `
      <li><span class="x">×</span><span>Not a medical device. No diagnosis, no medication advice, no replacement for clinicians or emergency services.</span></li>
      <li><span class="x">×</span><span>All data is simulated. Not validated on real older adults, real radar hardware or a clinical setting.</span></li>
      <li><span class="x">×</span><span>Six simulated days and four labeled events only. Metrics show a working loop, not generalization.</span></li>
      <li><span class="x">×</span><span>mmWave can degrade with multiple occupants, pets, metal furniture and fans; on-site calibration is required.</span></li>
      <li><span class="x">×</span><span>Breathing and heart rate are phase estimates; unusual chest motion or arrhythmia can make them unreliable.</span></li>
      <li><span class="x">×</span><span>Deployment needs informed consent, data minimization, access audits and a false-alarm response process.</span></li>`;
  }

  /* ---------------- charts ---------------- */

  function setupCanvas(canvas, height) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(120, canvas.clientWidth);
    const h = height;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function lineChart(canvas, opts) {
    if (!canvas || !canvas.clientWidth) return;
    const { ctx, w, h } = setupCanvas(canvas, opts.height || 100);
    const left = 30, right = 8, top = 8, bottom = 18;
    const plotW = w - left - right;
    const plotH = h - top - bottom;
    const { xMin, xMax, yMin, yMax } = opts;
    const xOf = (x) => left + ((x - xMin) / (xMax - xMin)) * plotW;
    const yOf = (y) => top + (1 - (y - yMin) / (yMax - yMin)) * plotH;

    // annotation bands
    (opts.bands || []).forEach((b) => {
      const x0 = Math.max(left, xOf(b.x0));
      const x1 = Math.min(left + plotW, xOf(b.x1));
      if (x1 > x0) {
        ctx.fillStyle = "rgba(209,58,48,.10)";
        ctx.fillRect(x0, top, x1 - x0, plotH);
      }
    });

    // grid
    ctx.strokeStyle = "#e9e5da";
    ctx.lineWidth = 1;
    ctx.font = "9px system-ui, sans-serif";
    ctx.fillStyle = "#8b918a";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let k = 0; k <= 4; k++) {
      const y = top + (k / 4) * plotH;
      const val = yMax - (k / 4) * (yMax - yMin);
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + plotW, y); ctx.stroke();
      ctx.fillText(String(Math.round(val)), left - 5, y);
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const ticks = opts.ticks || [xMin, (xMin + xMax) / 2, xMax];
    ticks.forEach((tk, idx) => {
      const x = left + ((tk - xMin) / (xMax - xMin)) * plotW;
      ctx.strokeStyle = "#efece3";
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + plotH); ctx.stroke();
      ctx.fillStyle = "#8b918a";
      ctx.textAlign = idx === 0 ? "left" : idx === ticks.length - 1 ? "right" : "center";
      ctx.fillText(tk >= 1440 ? "24:00" : fmt(tk), x, h - 14);
    });

    // baseline
    if (opts.baseline != null) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "rgba(112,119,111,.55)";
      ctx.beginPath();
      const y = yOf(opts.baseline);
      ctx.moveTo(left, y); ctx.lineTo(left + plotW, y); ctx.stroke();
      ctx.restore();
    }

    // area + line with gaps
    const values = opts.values || [];
    const segments = [];
    let seg = [];
    for (const p of values) {
      if (p.y == null) { if (seg.length) { segments.push(seg); seg = []; } }
      else seg.push(p);
    }
    if (seg.length) segments.push(seg);

    for (const s of segments) {
      if (s.length < 2) continue;
      const grad = ctx.createLinearGradient(0, top, 0, top + plotH);
      grad.addColorStop(0, opts.fill || "rgba(14,124,107,.12)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.beginPath();
      ctx.moveTo(xOf(s[0].x), yOf(s[0].y));
      for (let k = 1; k < s.length; k++) ctx.lineTo(xOf(s[k].x), yOf(s[k].y));
      ctx.lineTo(xOf(s[s.length - 1].x), top + plotH);
      ctx.lineTo(xOf(s[0].x), top + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(xOf(s[0].x), yOf(s[0].y));
      for (let k = 1; k < s.length; k++) ctx.lineTo(xOf(s[k].x), yOf(s[k].y));
      ctx.strokeStyle = opts.color;
      ctx.lineWidth = 1.7;
      ctx.lineJoin = "round";
      ctx.stroke();
    }

    // current dot
    if (opts.now != null) {
      const nx = xOf(opts.now);
      ctx.strokeStyle = "rgba(23,32,29,.55)";
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(nx, top); ctx.lineTo(nx, top + plotH); ctx.stroke();
    }
    const lastPoint = [...values].reverse().find((p) => p.y != null && p.x <= (opts.now ?? xMax));
    if (lastPoint) {
      ctx.beginPath();
      ctx.arc(xOf(lastPoint.x), yOf(lastPoint.y), 3.2, 0, Math.PI * 2);
      ctx.fillStyle = opts.color;
      ctx.fill();
      ctx.strokeStyle = "#fffdf7";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  function drawFallTrace(canvas, trace) {
    if (!canvas || !canvas.clientWidth) return;
    const { ctx, w, h } = setupCanvas(canvas, 110);
    const left = 30, right = 8, top = 8, bottom = 18;
    const plotW = w - left - right;
    const plotH = h - top - bottom;
    const heights = trace.height_m;
    const hz = trace.hz;
    const n = heights.length;
    const xOf = (i) => left + (i / (n - 1)) * plotW;
    const yOf = (v) => top + (1 - v / 1.7) * plotH;

    ctx.strokeStyle = "#e9e5da";
    ctx.font = "9px system-ui, sans-serif";
    ctx.fillStyle = "#8b918a";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    [0, 0.5, 1.0, 1.5].forEach((v) => {
      const y = yOf(v);
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + plotW, y); ctx.stroke();
      ctx.fillText(`${v.toFixed(1)}m`, left - 5, y);
    });

    // impact shading
    const impactIdx = trace.impact_g.indexOf(Math.max(...trace.impact_g));
    const ix = xOf(impactIdx);
    ctx.fillStyle = "rgba(209,58,48,.10)";
    ctx.fillRect(ix - 4, top, 9, plotH);

    const grad = ctx.createLinearGradient(0, top, 0, top + plotH);
    grad.addColorStop(0, "rgba(14,124,107,.16)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.beginPath();
    ctx.moveTo(xOf(0), yOf(heights[0]));
    for (let i = 1; i < n; i++) ctx.lineTo(xOf(i), yOf(heights[i]));
    ctx.lineTo(xOf(n - 1), top + plotH);
    ctx.lineTo(xOf(0), top + plotH);
    ctx.closePath(); ctx.fillStyle = grad; ctx.fill();

    ctx.beginPath();
    ctx.moveTo(xOf(0), yOf(heights[0]));
    for (let i = 1; i < n; i++) ctx.lineTo(xOf(i), yOf(heights[i]));
    ctx.strokeStyle = "#0e7c6b"; ctx.lineWidth = 1.6; ctx.stroke();

    ctx.fillStyle = "#b3261e";
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    ctx.font = "9px system-ui, sans-serif";
    ctx.fillText(t("impact", "冲击"), ix, top + 2);

    // x labels
    ctx.fillStyle = "#8b918a";
    ctx.textAlign = "left"; ctx.textBaseline = "top";
    ctx.fillText("0s", left, h - 14);
    ctx.textAlign = "right";
    ctx.fillText(`${Math.round(n / hz)}s`, left + plotW, h - 14);
  }

  /* ---------------- model inference ---------------- */

  function traceStats(trace) {
    const h = trace.height_m;
    const v = trace.vertical_velocity_mps;
    const a = trace.impact_g;
    const f = trace.floor_ratio;
    const hz = trace.hz;
    let impactIdx = 0;
    for (let i = 0; i < a.length; i++) if (a[i] > a[impactIdx]) impactIdx = i;
    let preMax = -Infinity;
    for (let i = 0; i < Math.max(1, impactIdx - 2); i++) preMax = Math.max(preMax, h[i]);
    const heightDrop = preMax - h[impactIdx];
    let downSpeed = 0;
    for (let i = 0; i <= impactIdx; i++) downSpeed = Math.min(downSpeed, v[i]);
    let impact = 0;
    for (let i = Math.max(0, impactIdx - 2); i <= Math.min(a.length - 1, impactIdx + 2); i++) impact = Math.max(impact, a[i]);
    let floor = 0;
    for (let i = impactIdx; i < f.length; i++) floor = Math.max(floor, f[i]);
    let immobile = 0;
    for (let i = Math.min(v.length, impactIdx + 5); i < v.length; i++) {
      if (Math.abs(v[i]) < 0.05) immobile++; else break;
    }
    return {
      heightDrop,
      downSpeed: Math.abs(downSpeed),
      impact,
      floor,
      immobility: Math.min(30, immobile / hz),
    };
  }

  function traceFeatures(trace) {
    const s = traceStats(trace);
    return [s.downSpeed, s.floor, s.immobility];
  }

  function tracePrediction(trace) {
    const stats = traceStats(trace);
    const features = traceFeatures(trace);
    let z = MODEL.intercept;
    features.forEach((v, i) => {
      z += MODEL.coef[i] * ((v - MODEL.mean[i]) / MODEL.scale[i]);
    });
    return { features, stats, probability: 1 / (1 + Math.exp(-z)) };
  }

  /* ---------------- modal / toast ---------------- */

  function openModal(title, bodyHTML) {
    $("#modal-title").textContent = title;
    $("#modal-body").innerHTML = bodyHTML;
    $("#modal").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeModal() {
    $("#modal").hidden = true;
    document.body.style.overflow = "";
  }

  function toast(text) {
    const el = $("#toast");
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  function openPromptModal() {
    const sc = currentScenario();
    const i = currentIdx();
    const r = sc.minutes[i];
    const f = derived[sc.id].feats[i];
    const alerts = alertsSoFar().slice(-3).map((a) => ({
      type: a.type, time: a.time, severity: a.severity,
      confidence: Number(a.confidence.toFixed(2)), evidence: a.evidence,
    }));
    const evidence = {
      resident: {
        age: DB.resident.age,
        living_situation: DB.resident.living_situation_en,
        conditions: DB.resident.conditions_en,
      },
      window: { start: fmt(Math.max(0, i - 15)), end: fmt(i) },
      current: {
        room: r.room, activity: r.act, minutes_in_room: r.since,
        breathing_rpm: r.br, heart_bpm: r.hr, asleep: !!r.sleep,
      },
      personal_baseline: DB.resident.baseline,
      risk: {
        score: Math.round(f.risk),
        contributions: riskContrib(f).map((c) => ({ term: c.key, value: Number(c.value.toFixed(2)) })),
      },
      active_alerts: alerts,
      data_provenance: "100% simulated; not a real person",
    };
    const sys = `You are CareSignal's caregiver communication layer.
You are NOT a doctor. Never diagnose, never suggest medication or dosage.
Write 3-4 short sentences for a family member, in plain language.
Rules:
1. Only use the evidence supplied. Do not invent numbers.
2. Cite the specific evidence behind every claim.
3. If the evidence is ambiguous, say so and recommend a human check-in.
4. End with one concrete next action, or "no action needed".
5. If an alert is present, state the alert time and severity.
Return JSON: {"summary": "...", "risk_level": "low|elevated|high",
"evidence": ["..."], "recommended_action": "...", "disclaimer": "..."}`;

    const sysHTML = `<pre class="prompt-block">${esc(sys)}</pre>`;
    const evidenceHTML = `<pre class="prompt-block">${esc(JSON.stringify(evidence, null, 2))}</pre>`;
    openModal(t("LLM prompt preview", "大模型提示词预览"), `
      <p class="prompt-note">${t(
        "In production this request goes to a China-hosted model through ai/llm_adapter.py. The demo's visible brief is generated locally from the same evidence, so it works offline. No raw radar, audio or video is ever sent.",
        "生产环境中，该请求经 ai/llm_adapter.py 发送至国内托管模型。演示中的简报由同一份证据在本地生成，因此可离线运行。任何原始雷达、音频或视频都不会被发送。"
      )}</p>
      <div class="modal-tabs">
        <button type="button" class="active" data-pane="sys">${t("System prompt", "系统提示词")}</button>
        <button type="button" data-pane="ev">${t("Structured evidence", "结构化证据")}</button>
      </div>
      <div id="pane-sys">${sysHTML}</div>
      <div id="pane-ev" hidden>${evidenceHTML}</div>
      <p class="prompt-note" style="margin-top:12px">
        <b>${t("Providers", "模型提供方")}:</b> qwen2.5-72b-instruct (DashScope) ·
        deepseek-chat (DeepSeek) · glm-4.5 (Zhipu). ${t("No GPT endpoints.", "不使用 GPT 接口。")}
      </p>`);

    $$(".modal-tabs button").forEach((b) => b.addEventListener("click", () => {
      $$(".modal-tabs button").forEach((x) => x.classList.toggle("active", x === b));
      $("#pane-sys").hidden = b.dataset.pane !== "sys";
      $("#pane-ev").hidden = b.dataset.pane !== "ev";
    }));
  }

  /* ---------------- orchestration ---------------- */

  function renderAll() {
    renderResident();
    renderScenarioPanel();
    updatePlayButton();
    if (state.view === "live") {
      renderKpis();
      renderFloorplan();
      renderVitals();
      renderBrief();
      renderRiskBars();
      renderAlertsMini();
    } else if (state.view === "timeline") {
      drawTimeline();
      renderAnnotationTable();
      renderEvaluation();
    } else if (state.view === "alerts") {
      renderAlertsView();
    } else if (state.view === "model") {
      renderModelView();
    }
    const n = alertsSoFar().length;
    const count = $("#alert-tab-count");
    count.textContent = String(n);
    count.classList.toggle("show", n > 0);
  }

  function renderTick() {
    if (state.view === "live") {
      renderKpis();
      renderFloorplan();
      renderVitals();
      renderBrief();
      renderRiskBars();
      renderAlertsMini();
    } else if (state.view === "timeline") {
      drawTimeline();
    } else if (state.view === "alerts") {
      renderAlertsView();
    }
    const n = alertsSoFar().length;
    const count = $("#alert-tab-count");
    count.textContent = String(n);
    count.classList.toggle("show", n > 0);
    $("#time-slider").value = String(currentIdx());
    $("#slider-now").textContent = fmt(currentIdx());
    updateScrubFill();
  }

  function setScenario(id, silent = false) {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    state.scenarioId = id;
    state.idx = STARTS[id] ?? 0;
    state.playing = false;
    state.selectedAlert = null;
    state.ack.clear();
    if (!silent) {
      buildScenarioSelect();
      renderAll();
      if (state.view === "timeline") requestAnimationFrame(drawTimeline);
    } else {
      buildScenarioSelect();
      renderAll();
    }
  }

  function switchView(view) {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    state.view = view;
    $$(".tab").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${view}`));
    state.playing = false;
    updatePlayButton();
    renderAll();
    requestAnimationFrame(() => {
      if (view === "live") drawLiveCharts();
      if (view === "timeline") { drawTimeline(); renderAnnotationTable(); renderEvaluation(); }
      if (view === "alerts") renderAlertsView();
    });
  }

  function playLoop(ts) {
    if (!state.playing) { rafId = null; return; }
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.25, (ts - lastTs) / 1000);
    lastTs = ts;
    state.idx = Math.min(1439, state.idx + (state.speed / 60) * dt);
    if (ts - lastPaint > 90) {
      lastPaint = ts;
      renderTick();
    }
    if (state.idx >= 1439) {
      state.playing = false;
      updatePlayButton();
      renderTick();
      rafId = null;
      return;
    }
    rafId = requestAnimationFrame(playLoop);
  }

  function togglePlay() {
    state.playing = !state.playing;
    lastTs = 0;
    updatePlayButton();
    if (state.playing) {
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
      if (state.idx >= 1439) state.idx = 0;
      rafId = requestAnimationFrame(playLoop);
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  /* ---------------- events ---------------- */

  function bindEvents() {
    $$(".tab").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));

    $$(".lang-toggle button").forEach((b) => b.addEventListener("click", () => {
      if (state.lang === b.dataset.lang) return;
      state.lang = b.dataset.lang;
      deriveAll();
      applyStaticI18n();
      buildScenarioSelect();
      renderAll();
      requestAnimationFrame(() => {
        if (state.view === "live") drawLiveCharts();
        if (state.view === "timeline") drawTimeline();
      });
    }));

    $("#scenario-select").addEventListener("change", (e) => setScenario(e.target.value));

    $("#play-btn").addEventListener("click", togglePlay);

    $$(".speed-group button").forEach((b) => b.addEventListener("click", () => {
      state.speed = Number(b.dataset.speed);
      $$(".speed-group button").forEach((x) => x.classList.toggle("active", x === b));
    }));

    $("#time-slider").addEventListener("input", (e) => {
      state.playing = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
      state.idx = Number(e.target.value);
      updatePlayButton();
      renderTick();
      if (state.view === "timeline") drawTimeline();
    });

    $("#jump-btn").addEventListener("click", () => {
      const sc = currentScenario();
      state.playing = false;
      state.idx = sc.ground_truth.length
        ? Math.max(0, sc.ground_truth[0].start - 4)
        : STARTS[sc.id] || 0;
      updatePlayButton();
      renderTick();
      if (state.view === "timeline") drawTimeline();
      toast(t("Jumped to the key window. Press play.", "已跳到关键时段，按播放继续。"));
    });

    $("#gt-toggle").addEventListener("change", (e) => {
      state.showGT = e.target.checked;
      drawTimeline();
      if (state.view === "live") drawLiveCharts();
    });

    $("#prompt-btn").addEventListener("click", openPromptModal);

    $("#modal-close").addEventListener("click", closeModal);
    $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeModal();
      if (e.key === " " && $("#modal").hidden
          && !["INPUT", "SELECT", "BUTTON", "TEXTAREA"].includes(document.activeElement.tagName)) {
        e.preventDefault();
        togglePlay();
      }
    });

    $$("[data-goto]").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.goto)));

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.view === "live") drawLiveCharts();
        if (state.view === "timeline") drawTimeline();
      }, 120);
    });
  }

  boot();
})();
