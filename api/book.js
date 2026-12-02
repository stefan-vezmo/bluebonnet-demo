// =========================================================
// api/book.js — Vercel serverless function (POST /api/book)
// ---------------------------------------------------------
// Receives a booking from the website, re-checks everything (required
// fields, US phone, ZIP inside the service area, slot format, slot not
// taken / not past), recomputes the urgency from the Problem checker
// answers with the same rules as checker.js (the urgency the browser
// sends is only recorded, never trusted), and emails the owner via Resend.
//
// Environment variables (Vercel → Project → Settings → Environment
// Variables; never put real values in the repo):
//   RESEND_API_KEY   required: Resend API key ("re_…")
//   OWNER_EMAIL      required: inbox that receives bookings
//
// Sender is onboarding@resend.dev for now (Resend's shared test sender:
// it can only deliver to the email address of the Resend account owner
// until a domain is verified).
//
// No npm packages: Node 18+ has fetch built in.
// =========================================================

const RESEND_URL = "https://api.resend.com/emails";
const FROM = "Bluebonnet Website <onboarding@resend.dev>";
const PHONE = "(214) 555-0187";

// ---------------------------------------------------------
// CONFIG: must match CONFIG at the top of booking.js
// ---------------------------------------------------------
const CONFIG = {
  timeZone: "America/Chicago",
  days: 3,
  windows: [
    { start: 8, end: 10, label: "8–10 am" },
    { start: 10, end: 12, label: "10–12 pm" },
    { start: 12, end: 14, label: "12–2 pm" },
    { start: 14, end: 16, label: "2–4 pm" },
    { start: 16, end: 18, label: "4–6 pm" },
  ],
  serviceZips: new Set([
    ...Array.from({ length: 54 }, (_, i) => String(75201 + i)),
    "75001", "75006", "75038", "75039", "75061", "75062", "75040", "75041", "75080", "75081",
  ]),
};

// Same hash as booking.js: the same slots are "taken" in the browser and here.
function isTaken(dateISO, start) {
  let h = 5381;
  for (const c of `${dateISO}|${start}`) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0;
  return h % 4 === 0;
}

// ---------------------------------------------------------
// Problem checker questions: must match SYMPTOMS in checker.js
// (ids, option values; labels are used for the email)
// ---------------------------------------------------------
const YNU = { yes: "Yes", no: "No", unsure: "Not sure" };
const VULNERABLE = { q: "Anyone elderly, a baby, or with a health condition at home?", options: { yes: "Yes", no: "No" } };
const SYMPTOMS = {
  noCooling: {
    label: "No cooling",
    questions: {
      outdoorRunning: { q: "Is the outdoor unit running?", options: YNU },
      started: { q: "When did it start?", options: { today: "Today", week: "This week", longer: "Longer" } },
      vulnerable: VULNERABLE,
    },
  },
  noHeat: {
    label: "No heat",
    questions: {
      makingSound: { q: "Is the furnace or heat pump making any sound?", options: YNU },
      below40: { q: "Is it below 40°F outside?", options: YNU },
      vulnerable: VULNERABLE,
    },
  },
  noise: {
    label: "Strange noise",
    questions: {
      kind: { q: "What kind of noise?", options: { banging: "Banging", squealing: "Squealing", buzzing: "Buzzing", clicking: "Clicking" } },
      where: { q: "Indoor or outdoor unit?", options: { indoor: "Indoor unit", outdoor: "Outdoor unit", unsure: "Not sure" } },
    },
  },
  water: {
    label: "Water leaking",
    questions: {
      where: { q: "Where is the water?", options: { indoor: "Indoor unit", ceiling: "Ceiling", outdoor: "Outdoor" } },
      nearElectrical: { q: "Near electrical outlets or the unit’s wiring?", options: YNU },
    },
  },
  thermostat: {
    label: "Thermostat blank",
    questions: {
      batteries: { q: "Does the thermostat use batteries?", options: YNU },
      powerOut: { q: "Did the power go out recently?", options: YNU },
    },
  },
  bill: {
    label: "High energy bill",
    questions: {
      age: { q: "How old is the system?", options: { under10: "Under 10 years", over10: "Over 10 years", unsure: "Not sure" } },
      maintenance: { q: "Last maintenance?", options: { recent: "In the last year", older: "Over a year ago", never: "Never or not sure" } },
    },
  },
};

// ---------------------------------------------------------
// Urgency: the same rules as urgencyFor() in checker.js.
// Without checker answers (the customer picked the problem from the
// list) the urgency is "soon", as on the website.
// ---------------------------------------------------------
function urgencyFor(symptom, a, fromChecker) {
  if (!fromChecker) return { level: "soon", reason: "" };
  if ((symptom === "noCooling" || symptom === "noHeat") && a.vulnerable === "yes") {
    return { level: "emergency", reason: "vulnerable person at home" };
  }
  if (symptom === "noHeat" && a.below40 === "yes") return { level: "emergency", reason: "below 40°F outside" };
  if (symptom === "water" && a.nearElectrical !== "no") {
    return { level: "emergency", reason: a.nearElectrical === "yes" ? "water near electrics" : "water possibly near electrics" };
  }
  if (symptom === "bill") return { level: "routine", reason: "" };
  return { level: "soon", reason: "" };
}
const URGENCY = {
  emergency: { label: "Emergency", subject: "EMERGENCY", when: "same day", color: "#E5484D", ink: "#FFFFFF" },
  soon: { label: "Soon", subject: "SOON", when: "this week", color: "#FF7A2F", ink: "#1A0D04" },
  routine: { label: "Routine", subject: "ROUTINE", when: "when it suits", color: "#2FBF86", ink: "#04261A" },
};

// =========================================================
// Small helpers
// =========================================================
function clean(value, max) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max);
}
function cleanMultiline(value, max) {
  return String(value == null ? "" : value).replace(/\r\n?/g, "\n").trim().slice(0, max);
}
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
// US number: 10 digits (optional leading 1); area code and exchange can't start with 0 or 1
function usPhone(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.length === 11 && d[0] === "1") d = d.slice(1);
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? d : null;
}
const prettyPhone = (d) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;

function reply(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

// ---- Dallas time
function dallasNow() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CONFIG.timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, minutes: (+p.hour % 24) * 60 + +p.minute };
}
const dayUTC = (now, offset) => new Date(Date.UTC(now.y, now.m - 1, now.d + offset));
const fmtUTC = (date, opts) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...opts }).format(date);

// Returns { label } for a valid, open slot, or { error }.
function checkSlot(value) {
  const m = /^(\d{4}-\d{2}-\d{2})\|(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!m) return { error: "Please pick an arrival window." };
  const [, iso, s, e] = m;
  const win = CONFIG.windows.find((w) => w.start === +s && w.end === +e);
  if (!win) return { error: "Please pick an arrival window." };
  const now = dallasNow();
  const offset = [...Array(CONFIG.days).keys()].find((i) => dayUTC(now, i).toISOString().slice(0, 10) === iso);
  if (offset === undefined) return { error: "That arrival window is no longer available. Please pick another." };
  // lenient for today: reject only windows that have already ended
  if (offset === 0 && win.end * 60 <= now.minutes) return { error: "That arrival window has passed. Please pick another." };
  if (isTaken(iso, win.start)) return { error: "That arrival window was just taken. Please pick another." };
  const date = dayUTC(now, offset);
  const day = offset === 0 ? "Today" : offset === 1 ? "Tomorrow" : fmtUTC(date, { weekday: "long" });
  return { label: `${day}, ${fmtUTC(date, { weekday: "short", month: "short", day: "numeric" })} · ${win.label}` };
}

// ---- light rate limit (per IP, in memory: resets when the function instance is recycled)
const RATE = { windowMs: 10 * 60 * 1000, max: 5 };
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < RATE.windowMs);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear(); // keep memory bounded
  return recent.length > RATE.max;
}

// =========================================================
// Email
// =========================================================
function buildEmail(b) {
  const u = URGENCY[b.urgency.level];
  const subject = `${u.subject} – ${b.symptomLabel}${b.urgency.reason ? ", " + b.urgency.reason : ""} – ${b.zip}`;
  const mapsUrl = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(`${b.street}, ${b.zip}`);
  const row = (k, v) =>
    `<tr><td style="padding:10px 0;border-bottom:1px solid #E4DED4;color:#5F6B7A;font-size:14px;width:150px;vertical-align:top">${escapeHtml(k)}</td>` +
    `<td style="padding:10px 0;border-bottom:1px solid #E4DED4;color:#0B1626;font-size:15px;vertical-align:top">${v}</td></tr>`;
  const answers = b.answers.length
    ? b.answers.map((a) => row(a.q, escapeHtml(a.label))).join("")
    : row("Checker", "Not used (picked from the list)");
  const t = b.tracking;
  const small = (k, v) => `<div style="margin:2px 0"><span style="color:#8A93A0">${escapeHtml(k)}:</span> ${escapeHtml(v || "–")}</div>`;

  const html = `<!doctype html><html><body style="margin:0;background:#F6F3EE;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F3EE;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:16px;overflow:hidden">
  <tr><td style="background:${u.color};color:${u.ink};padding:20px 28px">
    <div style="font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;opacity:.85">${escapeHtml(u.label)} · ${escapeHtml(u.when)}</div>
    <div style="font-size:22px;font-weight:800;margin-top:4px">${escapeHtml(b.symptomLabel)}${b.urgency.reason ? " – " + escapeHtml(b.urgency.reason) : ""}</div>
  </td></tr>
  <tr><td style="padding:24px 28px 8px">
    <div style="font-size:22px;font-weight:800;color:#0B1626">${escapeHtml(b.name)}</div>
    <div style="margin-top:8px"><a href="tel:+1${b.phone}" style="display:inline-block;background:#0B1626;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:16px;padding:10px 18px;border-radius:999px">Call ${escapeHtml(prettyPhone(b.phone))}</a></div>
  </td></tr>
  <tr><td style="padding:8px 28px 8px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row("Arrival window", escapeHtml(b.slotLabel))}
      ${row("Address", `<a href="${mapsUrl}" style="color:#0B1626">${escapeHtml(b.street)}, ${escapeHtml(b.zip)}</a>`)}
      ${row("Phone", `<a href="tel:+1${b.phone}" style="color:#0B1626">${escapeHtml(prettyPhone(b.phone))}</a>`)}
      ${row("Email", b.email ? `<a href="mailto:${escapeHtml(b.email)}" style="color:#0B1626">${escapeHtml(b.email)}</a>` : "–")}
      ${row("Text updates", b.consent ? "Yes, consented" : "No")}
    </table>
  </td></tr>
  <tr><td style="padding:16px 28px 0;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#5F6B7A">Problem checker</td></tr>
  <tr><td style="padding:0 28px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${answers}</table></td></tr>
  <tr><td style="padding:16px 28px 0;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#5F6B7A">Notes</td></tr>
  <tr><td style="padding:8px 28px 24px;font-size:15px;color:#0B1626;white-space:pre-wrap">${b.notes ? escapeHtml(b.notes) : "–"}</td></tr>
  <tr><td style="padding:16px 28px 24px;border-top:1px solid #E4DED4;font-size:12px;line-height:1.5;color:#5F6B7A">
    ${small("Page", t.pageUrl)}${small("utm_source", t.utm_source)}${small("utm_medium", t.utm_medium)}${small("utm_campaign", t.utm_campaign)}
    ${small("Submitted (browser)", t.timestamp)}${small("Received (server)", b.receivedAt)}
    ${b.clientUrgency && b.clientUrgency !== b.urgency.level ? small("Urgency shown in the browser", b.clientUrgency) : ""}
  </td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    `${u.label.toUpperCase()} (${u.when}) – ${b.symptomLabel}${b.urgency.reason ? ", " + b.urgency.reason : ""}`,
    "",
    `${b.name} – ${prettyPhone(b.phone)}`,
    `Arrival window: ${b.slotLabel}`,
    `Address: ${b.street}, ${b.zip}`,
    `Email: ${b.email || "–"}`,
    `Text updates: ${b.consent ? "yes" : "no"}`,
    "",
    "Problem checker:",
    ...(b.answers.length ? b.answers.map((a) => `- ${a.q} ${a.label}`) : ["- Not used (picked from the list)"]),
    "",
    `Notes: ${b.notes || "–"}`,
    "",
    `Page: ${t.pageUrl || "–"}`,
    `utm_source: ${t.utm_source || "–"} · utm_medium: ${t.utm_medium || "–"} · utm_campaign: ${t.utm_campaign || "–"}`,
    `Submitted: ${t.timestamp || "–"} · Received: ${b.receivedAt}`,
  ].join("\n");

  return { subject, html, text };
}

// =========================================================
// Handler
// =========================================================
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return reply(res, 405, { ok: false, error: "Method not allowed." });
  }

  let data = req.body;
  if (typeof data === "string") {
    try { data = JSON.parse(data); } catch { data = null; }
  }
  if (!data || typeof data !== "object") return reply(res, 400, { ok: false, error: "Invalid request." });

  // Honeypot: real people never see this field. Bots fill it; pretend it worked.
  if (clean(data.company, 200) !== "") return reply(res, 200, { ok: true, booking: null });

  const ip = clean(String(req.headers["x-forwarded-for"] || "").split(",")[0], 64) || req.socket?.remoteAddress || "unknown";
  if (rateLimited(ip)) {
    return reply(res, 429, { ok: false, error: `Too many bookings from this connection. Please call us at ${PHONE}.` });
  }

  const errors = [];

  // ---- problem + checker answers
  const symptom = SYMPTOMS[data.symptom] ? data.symptom : "";
  if (!symptom) errors.push("Please choose what’s going on.");
  const rawAnswers = data.answers && typeof data.answers === "object" ? data.answers : {};
  const answerValues = {};
  const answers = [];
  let fromChecker = false;
  if (symptom && Object.keys(rawAnswers).length) {
    const qs = SYMPTOMS[symptom].questions;
    const complete = Object.entries(qs).every(([id, def]) => Object.prototype.hasOwnProperty.call(def.options, rawAnswers[id]));
    if (!complete) {
      errors.push("Your Problem checker answers look incomplete. Please run the checker again or pick the problem from the list.");
    } else {
      fromChecker = true;
      for (const [id, def] of Object.entries(qs)) {
        answerValues[id] = rawAnswers[id];
        answers.push({ q: def.q, label: def.options[rawAnswers[id]] });
      }
    }
  }

  // ---- slot
  const slot = checkSlot(data.slot);
  if (slot.error) errors.push(slot.error);

  // ---- address
  const street = clean(data.street, 120);
  const zip = clean(data.zip, 5);
  if (street.length < 5) errors.push("Please enter the street address.");
  if (!/^\d{5}$/.test(zip)) errors.push("Please enter a 5-digit ZIP.");
  else if (!CONFIG.serviceZips.has(zip)) errors.push(`Sorry, we don’t cover that area yet. Call us at ${PHONE} and we’ll recommend someone.`);

  // ---- contact
  const firstName = clean(data.firstName, 60);
  const lastName = clean(data.lastName, 60);
  const phone = usPhone(data.phone);
  const email = clean(data.email, 120);
  const notes = cleanMultiline(data.notes, 1000);
  const consent = data.consent === true;
  if (!firstName) errors.push("Please enter your first name.");
  if (!lastName) errors.push("Please enter your last name.");
  if (!phone) errors.push("Please enter a valid US mobile number.");
  if (email && !isEmail(email)) errors.push("Please check the email address.");

  if (errors.length) return reply(res, 400, { ok: false, error: errors.join(" "), errors });

  // ---- server configured?
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.OWNER_EMAIL;
  if (!apiKey || !to) {
    console.error("Missing RESEND_API_KEY or OWNER_EMAIL environment variable.");
    return reply(res, 500, { ok: false, error: `Online booking isn’t set up yet. Please call us at ${PHONE}.` });
  }

  const tr = data.tracking && typeof data.tracking === "object" ? data.tracking : {};
  const booking = {
    symptomLabel: SYMPTOMS[symptom].label,
    urgency: urgencyFor(symptom, answerValues, fromChecker),
    clientUrgency: clean(data.clientUrgency, 20),
    answers,
    slotLabel: slot.label,
    street, zip,
    name: `${firstName} ${lastName}`,
    phone, email, notes, consent,
    tracking: {
      pageUrl: clean(tr.pageUrl, 500),
      utm_source: clean(tr.utm_source, 100),
      utm_medium: clean(tr.utm_medium, 100),
      utm_campaign: clean(tr.utm_campaign, 100),
      timestamp: clean(tr.timestamp, 40),
    },
    receivedAt: new Date().toISOString(),
  };

  const mail = buildEmail(booking);
  try {
    const r = await fetch(RESEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM,
        to: [to],
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        ...(email ? { reply_to: email } : {}),
      }),
    });
    if (!r.ok) {
      console.error("Resend error", r.status, await r.text().catch(() => ""));
      return reply(res, 502, { ok: false, error: `We couldn’t send your booking. Please call us at ${PHONE}.` });
    }
  } catch (err) {
    console.error("Resend request failed", err);
    return reply(res, 502, { ok: false, error: `We couldn’t send your booking. Please call us at ${PHONE}.` });
  }

  return reply(res, 200, {
    ok: true,
    booking: {
      urgency: booking.urgency.level,
      urgencyLabel: URGENCY[booking.urgency.level].label,
      symptomLabel: booking.symptomLabel,
      slotLabel: booking.slotLabel,
      address: `${street}, ${zip}`,
    },
  });
}
