// Jx CRM: a personal CRM for a job search and the people around it.
// Runs in two places with the same code:
//  - as a Claude artifact: data in the artifact database, Claude for writing, Gmail and Notion connectors
//  - on the web (Vercel): data in this browser, Claude through /api/ai, starts with made-up sample data
import { demoData } from "./demo.js";

/* ---------------- constants ---------------- */
const STAGES = [
  { k: "wishlist", n: "Wishlist", c: "var(--muted)" },
  { k: "applied", n: "Applied", c: "var(--m1)" },
  { k: "screening", n: "Screening", c: "var(--m3)" },
  { k: "interview", n: "Interview", c: "var(--m2)" },
  { k: "offer", n: "Offer", c: "var(--good)" },
  { k: "rejected", n: "Rejected", c: "var(--muted)" },
  { k: "closed", n: "Closed", c: "var(--muted)" },
];
const SN = Object.fromEntries(STAGES.map(s => [s.k, s.n]));
const SC = Object.fromEntries(STAGES.map(s => [s.k, s.c]));
const ACTIVE = ["applied", "screening", "interview", "offer"];
const MOVED = ["screening", "interview", "offer"];
const NUDGE = 11; // days without a reply before a follow-up is due
const KINDS = ["Recruiter", "Hiring manager", "Founder", "Network", "Referral", "Mentor"];
const DOC_KINDS = ["CV", "Cover letter", "Portfolio", "Other"];
const CV_TEMPLATES = ["Clean Slash Timeline", "Cream + Electric Blue Editorial", "Grey Grid + Asterisk", "Table Grid", "White + Red Micro-accent", "Taupe Corporate Grid", "Soft Mint Minimal", "Acid Yellow Cards", "Lime Band Timeline", "Designer (company palette)", "Generic one-page"];
const CADENCE = [[0, "No reminder"], [7, "Every week"], [14, "Every 2 weeks"], [30, "Every month"], [60, "Every 2 months"], [90, "Every quarter"], [180, "Every 6 months"]];
const NOTION_DS = "collection://ae2f095f-c992-4f8a-8773-3b61e224add6";
const LS = "jxcrm.v2";

const S = {
  mode: "web", apps: {}, contacts: {}, meta: {}, db: null, mcp: null, sample: null, ai: false, ready: false,
  q: "", filter: "all", layout: "board", sort: "applied", pq: "", ptag: "", drawer: null, sync: null,
};

/* ---------------- helpers ---------------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const pd = s => { if (!s) return null; const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return y ? new Date(y, m - 1, d) : null; };
const since = (a, b = new Date()) => { const x = pd(a); if (!x) return null; const t = new Date(b.getFullYear(), b.getMonth(), b.getDate()); return Math.round((t - x) / 864e5); };
const plus = (s, n) => { const d = pd(s) || new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const fmt = s => { const d = pd(s); return d ? d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : ""; };
const rel = s => { const n = since(s); if (n == null) return ""; if (n === 0) return "today"; if (n === 1) return "yesterday"; if (n === -1) return "tomorrow"; if (n < 0) return "in " + -n + " days"; if (n < 14) return n + " days ago"; return fmt(s); };
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const okUrl = u => /^https:\/\//i.test(u || "");
const hue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const initials = s => String(s || "?").replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";
const av = (name, cls = "") => `<span class="av ${cls}" style="--h:${hue(name)}" aria-hidden="true">${esc(initials(name))}</span>`;
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const apps = () => Object.entries(S.apps).map(([id, a]) => ({ id, ...a }));
const people = () => Object.entries(S.contacts).map(([id, c]) => ({ id, ...c }));
/* documents sent with an application: exact CV / cover letter version.
   a.docs = [{id, kind, version, template, fileName, url, sent, notes,
              primary, fileId, fileSize, fileType}]
   Attached files live in IndexedDB (see file store below), never in the
   record itself, so localStorage stays small. */
const docsOf = a => (Array.isArray(a?.docs) ? a.docs : []).filter(d => d && typeof d === "object");
const primaryDoc = (a, kind = "CV") => docsOf(a).find(d => d.kind === kind && d.primary) || docsOf(a).find(d => d.kind === kind) || null;
const cvLabel = a => { const d = primaryDoc(a); return d ? (d.version || d.template || d.fileName || "") : ""; };
const docText = a => docsOf(a).map(d => [d.kind, d.version, d.template, d.fileName].join(" ")).join(" ");
const fmtSize = n => !n ? "" : n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB";
const asObj = p => { if (p == null) return null; if (typeof p === "string") { try { return JSON.parse(p); } catch { return null; } } return p; };
const payloadOf = r => { const p = asObj(r && r.payload); if (p) return p; for (const b of (r && r.content) || []) if (b.type === "text") { const o = asObj(b.text); if (o) return o; } return null; };

const I = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4.5 4.5L19 7"/></svg>',
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>',
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  pipeline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/></svg>',
  people: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.6.8 2.6 2.5 3 5.2"/></svg>',
  insights: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6 8.5-6"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/></svg>',
  data: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2" y="6" width="20" height="13" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 15h10"/></svg>',
  go: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
};

/* ---------------- toast with undo ---------------- */
let toastT;
function toast(text, undo) {
  const t = $("#toast");
  t.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button">Undo</button>' : ""}`;
  if (undo) t.querySelector("button").onclick = () => { undo(); t.classList.remove("on"); };
  t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), undo ? 6000 : 3000);
}

/* ---------------- storage ---------------- */
const plainObj = v => !!v && typeof v === "object" && !Array.isArray(v);
function corruptKey() { try { return Object.keys(localStorage).find(k => k.startsWith(LS + ".corrupt.")) || ""; } catch { return ""; } }
function webLoad() {
  let raw = null;
  try { raw = localStorage.getItem(LS); } catch { return null; }
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    if (plainObj(j) && plainObj(j.apps) && plainObj(j.contacts || {}) && plainObj(j.meta || {}))
      return { apps: j.apps, contacts: j.contacts || {}, meta: j.meta || {} };
    throw new Error("unexpected shape");
  } catch {
    // Keep the unreadable payload. Copy it aside before anything can
    // overwrite it, and tell the user instead of starting over in silence.
    try {
      const key = LS + ".corrupt." + new Date().toISOString().replace(/[:.]/g, "-");
      if (!corruptKey()) localStorage.setItem(key, raw);
    } catch {}
    S.storageWarning = "Your saved CRM data could not be read, so nothing was loaded. A copy of the unreadable data is kept in this browser. Open Data and sync to download it before you start again.";
    return { apps: {}, contacts: {}, meta: {}, corrupt: true };
  }
}
let saveWarnedAt = 0;
function webSave() {
  try {
    localStorage.setItem(LS, JSON.stringify({ apps: S.apps, contacts: S.contacts, meta: S.meta }));
    if (S.saveError) { S.saveError = ""; if (S.ready) render(); }
    return true;
  } catch (e) {
    S.saveError = "Changes could not be saved in this browser (" + (e && e.name === "QuotaExceededError" ? "storage is full" : "storage is unavailable") + "). Download a backup from Data and sync now, or this session will be lost when you close the tab.";
    if (Date.now() - saveWarnedAt > 15000) { saveWarnedAt = Date.now(); toast("Could not save in this browser. Download a backup."); }
    if (S.ready) render();
    return false;
  }
}
/* Attached document files (the exact CV PDF you sent) live in IndexedDB
   in this browser. The record only keeps the file id, name and size.
   Backups embed the files as base64 so a restore brings them back. */
const FILE_MAX = 10_000_000;
let fileDbP = null;
function fileDb() {
  if (!fileDbP) fileDbP = new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error("no indexeddb"));
    const r = indexedDB.open("jxcrm-files", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }).catch(e => { fileDbP = null; throw e; });
  return fileDbP;
}
async function fileOp(mode, fn) {
  const db = await fileDb();
  return new Promise((res, rej) => {
    const tx = db.transaction("files", mode), rq = fn(tx.objectStore("files"));
    tx.oncomplete = () => res(rq && rq.result);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}
const filePut = (id, blob) => fileOp("readwrite", s => s.put(blob, id));
const fileGet = id => fileOp("readonly", s => s.get(id));
const fileDel = id => fileOp("readwrite", s => s.delete(id)).catch(() => {});
async function fileClear() { try { await fileOp("readwrite", s => s.clear()); } catch {} }
async function blobToB64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer()); let bin = "";
  for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode(...buf.subarray(i, i + 32768));
  return btoa(bin);
}
function b64ToBlob(b64, type) {
  const bin = atob(b64), buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return new Blob([buf], { type: type || "application/octet-stream" });
}
const bucket = col => (col === "apps" ? S.apps : S.contacts);
async function save(col, id, obj, quiet) {
  obj.updated = new Date().toISOString();
  bucket(col)[id] = obj;
  if (!quiet) render();
  if (S.db) { try { await S.db.doc(col + "/" + id).set(obj); } catch (e) { toast("Could not save: " + (e.message || e.code || e)); } }
  else webSave();
}
async function saveMany(col, map) {
  const ids = Object.keys(map); if (!ids.length) return;
  for (const id of ids) { map[id].updated = new Date().toISOString(); bucket(col)[id] = map[id]; }
  render();
  if (!S.db) return webSave();
  let n = 0;
  for (const id of ids) { try { await S.db.doc(col + "/" + id).set(map[id]); } catch { toast("Saving stopped at " + n + " of " + ids.length); break; } n++; }
}
async function remove(col, id) {
  const old = bucket(col)[id]; if (!old) return;
  delete bucket(col)[id]; render();
  if (S.db) { try { await S.db.doc(col + "/" + id).delete(); } catch (e) { toast("Could not delete: " + (e.message || e)); } } else webSave();
  // Attached files go too, but only once the undo window has passed.
  const fids = docsOf(old).map(d => d.fileId).filter(Boolean);
  if (fids.length) setTimeout(() => { if (!bucket(col)[id]) fids.forEach(fileDel); }, 7000);
  toast((col === "apps" ? old.company : old.name) + " deleted", () => save(col, id, old));
}
async function saveMeta(patch) {
  S.meta = { ...S.meta, ...patch }; render();
  if (S.db) { try { await S.db.doc("meta/prefs").set(S.meta); } catch (e) { toast("Could not save settings: " + (e.message || e.code || e)); } } else webSave();
}

/* ---------------- Claude ---------------- */
const ME = () => S.meta.about || "a job seeker in Germany applying for Founder's Associate, product, GTM, marketing and business development roles, with an engineering master's degree and hands-on product, performance marketing and B2B partnership experience";
async function aiText(prompt, onText) {
  if (S.sample) { const r = await S.sample(prompt, { modelTier: "default", onText: onText ? ({ text }) => onText(text) : undefined }); return r.text; }
  const r = await fetch("/api/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const wait = r.headers.get("retry-after"); throw new Error((j.error || "Claude is not available right now") + (wait ? ` (retry in about ${wait}s)` : "")); }
  if (!j.text || !String(j.text).trim()) throw new Error("Claude sent an empty reply. Try again.");
  return j.text;
}
async function aiJSON(prompt) {
  if (S.sample) return S.sample.json(prompt, { modelTier: "default" });
  const t = await aiText(prompt + "\n\nReply with one JSON value only, no code fences.");
  const m = t.match(/[\[{][\s\S]*[\]}]/); if (!m) throw new Error("Claude's answer was not JSON");
  return JSON.parse(m[0]);
}
const aiErr = e => e && e.code === "rate_limited" ? "Claude is busy. Try again in a minute." : e && e.code === "not_granted" ? "Claude access was not allowed for this page." : (e && (e.message || e.code)) || String(e);

/* ---------------- fit score (keyword overlap, on this device) ---------------- */
const STOP = new Set("about across also amongst another around based because been being both build building candidate company could daily deliver drive each ensure every excellent experience from good great have help highly ideal including into join just know like looking make more most must need offer other ours over part people plus position preferred required responsibilities role same should skills some strong such take team teams than that their them then there these they this those through tool tools very want well were what when where which while will with within work working would years your yourself".split(" "));
const SKILLS = ["sql", "python", "excel", "figma", "notion", "hubspot", "salesforce", "crm", "seo", "sem", "ppc", "google ads", "meta ads", "analytics", "ga4", "a/b testing", "product management", "roadmap", "user research", "go-to-market", "gtm", "b2b", "b2c", "saas", "partnerships", "business development", "sales", "negotiation", "stakeholder management", "project management", "agile", "scrum", "jira", "marketing", "performance marketing", "content", "social media", "growth", "pricing", "market research", "fundraising", "financial modeling", "operations", "automation", "ai", "llm", "data analysis", "dashboards", "tableau", "power bi", "german", "english", "communication", "presentation", "strategy", "consulting", "startup", "venture", "e-commerce", "events", "brand", "copywriting", "lead generation", "account management", "customer success", "kpis", "okrs", "budget", "engineering", "manufacturing", "supply chain", "logistics", "fintech", "healthtech", "investor relations", "hiring", "recruiting"];
function keywords(text) {
  const t = " " + String(text || "").toLowerCase().replace(/[^a-z0-9äöüß+#/\- ]/g, " ").replace(/\s+/g, " ") + " ";
  const found = new Set(SKILLS.filter(k => t.includes(" " + k + " ")));
  const freq = {};
  t.split(" ").forEach(w => { if (w.length > 3 && !STOP.has(w) && !/^\d+$/.test(w)) freq[w] = (freq[w] || 0) + 1; });
  Object.entries(freq).filter(([w, n]) => n >= 2 && ![...found].some(k => k.includes(w))).sort((a, b) => b[1] - a[1]).slice(0, 10).forEach(([w]) => found.add(w));
  return [...found].slice(0, 24);
}
function fitOf(a) {
  if (!a.jd || !S.meta.profile) return null;
  const want = keywords(a.jd); if (want.length < 3) return null;
  const mine = " " + String(S.meta.profile).toLowerCase().replace(/\s+/g, " ") + " ";
  const hit = want.filter(k => mine.includes(k.length < 5 ? " " + k : k));
  return { score: Math.round(hit.length / want.length * 100), hit, miss: want.filter(k => !hit.includes(k)) };
}

/* ---------------- tasks, birthdays, streak ---------------- */
function allTasks() {
  const L = [];
  for (const a of apps()) for (const t of a.tasks || []) L.push({ col: "apps", id: a.id, name: a.company, t });
  for (const c of people()) for (const t of c.tasks || []) L.push({ col: "contacts", id: c.id, name: c.name, t });
  return L;
}
const openTasks = () => allTasks().filter(x => !x.t.done).sort((p, q) => (p.t.due || "9").localeCompare(q.t.due || "9"));
function taskState(t) { if (!t.due) return null; const n = since(t.due); return n > 0 ? { k: "late", t: n + "d overdue" } : n === 0 ? { k: "due", t: "Today" } : { k: "ok", t: rel(t.due) }; }
function birthdayIn(c) {
  const b = pd(c.birthday); if (!b) return null;
  const now = new Date(), t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let n = new Date(t.getFullYear(), b.getMonth(), b.getDate()); if (n < t) n = new Date(t.getFullYear() + 1, b.getMonth(), b.getDate());
  return Math.round((n - t) / 864e5);
}
function streak() {
  const m = activityByDay(); let n = 0; const d = new Date();
  if (!m[ymd(d)]) d.setDate(d.getDate() - 1);
  while (m[ymd(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
const DEFAULT_TEMPLATES = [
  { n: "Follow-up after applying", s: "{role} application, quick follow-up", b: "Hi {first},\n\nI applied for the {role} role at {company} on {applied} and wanted to check where things stand. I'm still very interested, and happy to share anything that helps your decision.\n\nBest,\n{me}" },
  { n: "Thank you after an interview", s: "Thank you, {role} conversation", b: "Hi {first},\n\nThank you for the conversation today. I enjoyed learning how {company} works, and it made me more excited about the {role} role.\n\nLooking forward to the next steps.\n\nBest,\n{me}" },
  { n: "Ask for a referral", s: "A quick question about {company}", b: "Hi {first},\n\nI'm applying for the {role} role at {company}. Would you be open to referring me, or pointing me to the right person? Completely fine if not.\n\nThanks a lot,\n{me}" },
  { n: "Coffee chat request", s: "15 minutes to learn about {company}?", b: "Hi {first},\n\nI'm exploring roles in {company}'s space and would love 15 minutes to hear how you got there and what you'd do differently. Any time next week works for me.\n\nBest,\n{me}" },
];
const templates = () => (Array.isArray(S.meta.templates) && S.meta.templates.length ? S.meta.templates : DEFAULT_TEMPLATES);
function fillTemplate(tp, r, isApp) {
  const link = isApp && r.contactId && S.contacts[r.contactId];
  const who = isApp ? (r.contact || (link && link.name) || "") : r.name;
  const v = { first: (who || "").split(" ")[0] || "there", company: r.company || "your team", role: isApp ? (r.role || "open") : "", applied: fmt(r.applied) || "recently", me: S.meta.name || (S.mode === "claude" ? "Jx" : "") };
  const f = x => String(x || "").replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m);
  return { subject: f(tp.s), body: f(tp.b) };
}

/* ---------------- derived state ---------------- */
function nextFor(a) {
  if (!ACTIVE.includes(a.stage)) return null;
  const t = today();
  if (a.stage === "interview" && !(a.interview && a.interview >= t)) return { k: "due", d: t, t: "Set interview date" };
  if (a.interview && a.interview >= t) return { k: a.interview === t ? "due" : "ok", d: a.interview, t: a.interview === t ? "Interview today" : "Interview " + rel(a.interview) };
  if (a.followUp) { const n = since(a.followUp); if (n > 0) return { k: "late", d: a.followUp, t: `Follow-up ${n}d overdue` }; if (n === 0) return { k: "due", d: a.followUp, t: "Follow up today" }; return { k: "ok", d: a.followUp, t: "Follow up " + rel(a.followUp) }; }
  const last = a.lastTouch || a.applied, n = since(last);
  if (a.stage === "applied" && n != null && n >= NUDGE) return { k: "late", d: plus(last, NUDGE), t: `${n} days, no reply` };
  if (a.stage === "screening" && /assessment|questionnaire|video|screen|due/i.test(a.notes || "")) return { k: "due", d: t, t: "Task waiting" };
  return null;
}
function nextTouch(c) { if (c.next) return c.next; if (c.every && c.last) return plus(c.last, +c.every); return ""; }
function personDue(c) {
  const bd = birthdayIn(c);
  if (bd != null && bd <= 7) return { k: bd === 0 ? "due" : "ok", d: plus(today(), bd), t: bd === 0 ? "Birthday today" : bd === 1 ? "Birthday tomorrow" : "Birthday in " + bd + " days" };
  const d = nextTouch(c); if (!d) return null; const n = since(d);
  if (n > 0) return { k: "late", d, t: `${n}d overdue` }; if (n === 0) return { k: "due", d, t: "Today" }; if (n >= -7) return { k: "ok", d, t: rel(d) }; return null;
}
function warmth(c) { const every = +c.every || 30, n = since(c.last); if (n == null) return 0.1; return Math.max(0.08, Math.min(1, 1 - n / (every * 2))); }
function activityByDay() {
  const m = {};
  for (const a of apps()) for (const l of a.log || []) m[l.d] = (m[l.d] || 0) + 1;
  for (const c of people()) for (const l of c.log || []) m[l.d] = (m[l.d] || 0) + 1;
  return m;
}
function weekStart(d = new Date()) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return ymd(x); }

/* ---------------- motion (Apple HIG: purposeful, brief, interruptible, optional) ---------------- */
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const vtName = id => "c-" + String(id).replace(/[^a-zA-Z0-9_-]/g, "_");
function withTransition(fn) {
  if (!document.startViewTransition || reduceMotion()) { fn(); return; }
  document.startViewTransition(fn);
}

/* ---------------- theme ---------------- */
const THEME_KEY = "jxcrm.theme";
const getTheme = () => { try { return localStorage.getItem(THEME_KEY) || "system"; } catch { return "system"; } };
function setTheme(t) {
  if (t === "system") document.documentElement.removeAttribute("data-theme"); else document.documentElement.dataset.theme = t;
  try { localStorage.setItem(THEME_KEY, t); } catch {}
  document.querySelectorAll("[data-theme-set]").forEach(b => b.setAttribute("aria-pressed", b.dataset.themeSet === t));
}
const themeSeg = () => `<div class="seg sq" role="group" aria-label="Theme">${[["system", "System"], ["light", "Light"], ["dark", "Dark"]].map(([k, n]) => `<button type="button" class="sq" data-theme-set="${k}" aria-pressed="${getTheme() === k}">${n}</button>`).join("")}</div>`;

/* ---------------- shell ---------------- */
const VIEWS = [["today", "Today"], ["pipeline", "Pipeline"], ["people", "People"], ["insights", "Insights"]];
const view = () => { const h = location.hash.slice(1); return VIEWS.some(v => v[0] === h) ? h : "today"; };
function shell() {
  document.body.innerHTML = `
  <div class="shell">
    <aside class="side">
      <div class="logo"><b>J</b>Jx CRM</div>
      <nav class="nav" aria-label="Main">${VIEWS.map(([k, n]) => `<a href="#${k}" data-v="${k}">${I[k]}<span>${n}</span><span class="n" hidden></span></a>`).join("")}</nav>
      <div class="spacer"></div>
      <a class="btn ghost" href="#" data-act="data" style="justify-content:flex-start">${I.data}Data and sync</a>
      <a class="btn ghost" href="#" data-act="keys" style="justify-content:flex-start">${I.key}Shortcuts</a>
      <div class="themebox">${themeSeg()}</div>
      <p class="mini" id="modeNote"></p>
    </aside>
    <div class="main">
      <div class="top">
        <button class="search" type="button" data-act="palette">${I.search}<span>Search or jump to…</span><kbd>⌘K</kbd></button>
        <span class="sp"></span>
        <button class="btn hide-m" type="button" data-act="sync" id="syncBtn" hidden>${I.mail}Sync Gmail</button>
        <button class="btn pri" type="button" data-act="add">${I.plus}<span>Add</span></button>
      </div>
      <div id="banner"></div>
      <main id="view" tabindex="-1"><p class="empty">Loading…</p></main>
    </div>
  </div>
  <nav class="tabbar" aria-label="Main">
    ${VIEWS.slice(0, 2).map(([k, n]) => `<a href="#${k}" data-v="${k}">${I[k]}${n}</a>`).join("")}
    <button type="button" class="plus" data-act="add" aria-label="Add"><span>${I.plus}</span></button>
    ${VIEWS.slice(2).map(([k, n]) => `<a href="#${k}" data-v="${k}">${I[k]}${n}</a>`).join("")}
  </nav>
  <div id="drawerRoot"></div><div id="modalRoot"></div>
  <div class="toast" id="toast" role="status" aria-live="polite"></div>`;
}

function render() {
  if (!S.ready) return;
  const v = view();
  const vw = $("#view"); if (vw) { vw.classList.toggle("intro", !!S.intro && !reduceMotion()); if (S.intro) { S.intro = false; clearTimeout(S.introT); S.introT = setTimeout(() => vw.classList.remove("intro"), 900); } }
  document.querySelectorAll("[data-v]").forEach(a => a.dataset.v === v ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  const due = apps().filter(a => { const x = nextFor(a); return x && x.k !== "ok"; }).length + people().filter(c => { const x = personDue(c); return x && x.k !== "ok"; }).length + openTasks().filter(x => x.t.due && x.t.due <= today()).length;
  document.querySelectorAll('.nav [data-v="today"] .n').forEach(n => { n.hidden = !due; n.textContent = due; });
  $("#syncBtn").hidden = !(S.mcp && S.sample);
  $("#modeNote").textContent = S.mode === "claude" ? "Synced to your Claude account." : "Saved in this browser. Nothing leaves your device unless you use Claude.";
  const backupDue = S.mode === "web" && !S.meta.demo && apps().length + people().length > 0 &&
    (!S.meta.lastBackup || since(S.meta.lastBackup) >= 30);
  $("#banner").innerHTML =
    (S.saveError ? `<div class="banner warn" role="alert"><span><b>Not saved.</b> ${esc(S.saveError)}</span><button class="btn pri" type="button" data-act="data">Data and sync</button></div>` : "") +
    (S.storageWarning ? `<div class="banner warn" role="alert"><span><b>Saved data problem.</b> ${esc(S.storageWarning)}</span><button class="btn pri" type="button" data-act="data">Data and sync</button></div>` : "") +
    (S.mode === "web" && S.meta.demo ? `<div class="banner"><span><b>Sample data.</b> Every company and person here is made up. Click around, drag cards, press ⌘K. Nothing here is your real pipeline.</span><button class="btn pri" type="button" data-act="fresh">Start my own CRM</button><button class="btn" type="button" data-act="data">Import data</button></div>`
      : backupDue ? `<div class="banner"><span><b>${S.meta.lastBackup ? "Last backup was " + esc(rel(S.meta.lastBackup)) + "." : "No backup yet."}</b> Your CRM lives only in this browser. A backup file is the way back if this browser is cleared.</span><button class="btn pri" type="button" data-act="export">Download a backup</button></div>` : "");
  ({ today: vToday, pipeline: vPipe, people: vPeople, insights: vInsights })[v]();
  if (S.drawer) drawRefresh();
}

/* ---------------- Today ---------------- */
function vToday() {
  const A = apps(), act = A.filter(a => ACTIVE.includes(a.stage));
  const todo = act.map(a => ({ a, x: nextFor(a) })).filter(o => o.x && o.x.k !== "ok").sort((p, q) => (p.x.k === "late" ? 0 : 1) - (q.x.k === "late" ? 0 : 1) || p.x.d.localeCompare(q.x.d));
  const soon = act.map(a => ({ a, x: nextFor(a) })).filter(o => o.x && o.x.k === "ok").sort((p, q) => p.x.d.localeCompare(q.x.d)).slice(0, 6);
  const ppl = people().map(c => ({ c, x: personDue(c) })).filter(o => o.x).sort((p, q) => p.x.d.localeCompare(q.x.d)).slice(0, 6);
  const ws = weekStart(), lws = plus(ws, -7);
  const thisW = A.filter(a => a.applied && a.applied >= ws).length, lastW = A.filter(a => a.applied && a.applied >= lws && a.applied < ws).length;
  const sent = A.filter(a => a.stage !== "wishlist" && a.applied), replied = sent.filter(a => a.stage !== "applied");
  const goal = +S.meta.goal || 10, pct = Math.min(100, Math.round(thisW / goal * 100));
  const h = new Date().getHours(), hi = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  const name = S.meta.name ? ", " + S.meta.name : S.mode === "claude" ? ", Jx" : "";
  const tasks = openTasks(), tDue = tasks.filter(x => x.t.due && x.t.due <= today()).length, st = streak();
  const nTodo = todo.length + ppl.filter(o => o.x.k !== "ok").length + tDue;
  if (!A.length && !people().length) {
    $("#view").innerHTML = `<div class="head"><div><div class="eyebrow">${esc(new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }))}</div><h1>${hi}${esc(name)}. Let's set up your CRM.</h1><p>Bring in what you already track, or add your first application.</p></div></div>
    <div class="grid g2"><div class="panel stack"><div class="sec"><h2>Import</h2></div>${S.mcp ? `<button class="btn pri" type="button" data-act="notion">Import from my Notion tracker</button>` : ""}<button class="btn" type="button" data-act="data">Import a CSV or backup file</button></div>
    <div class="panel stack"><div class="sec"><h2>Start fresh</h2></div><button class="btn" type="button" data-act="add">Add an application</button><button class="btn" type="button" data-act="newperson">Add a person</button></div></div>`;
    return;
  }
  $("#view").innerHTML = `
  <div class="head"><div><div class="eyebrow">${esc(new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }))}</div>
    <h1>${hi}${esc(name)}.<br>${nTodo ? plural(nTodo, "thing") + " need" + (nTodo === 1 ? "s" : "") + " you today." : "You're all caught up."}</h1></div></div>
  <div class="stats">
    <div class="stat"><b>${act.length}</b><span>open applications</span></div>
    <div class="stat ${nTodo ? "hot" : ""}"><b>${nTodo}</b><span>to do today</span></div>
    <div class="stat"><b>${thisW}</b><span>sent this week</span>${lastW || thisW ? `<em class="${thisW >= lastW ? "up" : "down"}">${thisW >= lastW ? "+" : "−"}${Math.abs(thisW - lastW)} vs last week</em>` : ""}</div>
    <div class="stat"><b class="num">${sent.length ? Math.round(replied.length / sent.length * 100) + "%" : "n/a"}</b><span>got a reply</span></div>
  </div>
  <div class="grid g-today">
    <div class="stack">
      <section class="panel"><div class="sec"><h2>Focus</h2><small>overdue first</small></div>
        ${todo.length || ppl.some(o => o.x.k !== "ok") ? `<div class="list">${todo.map(o => item(o.a, o.x)).join("")}${ppl.filter(o => o.x.k !== "ok").map(o => personItem(o.c, o.x)).join("")}</div>` : `<div class="empty"><b>Nothing urgent.</b>A good moment to reach out to someone new.</div>`}
      </section>
      <section class="panel"><div class="sec"><h2>Tasks</h2><small>${tasks.length ? plural(tasks.length, "open task") + (tDue ? ", " + tDue + " due" : "") : "add tasks from any application or person"}</small></div>
        ${tasks.length ? `<div class="list">${tasks.slice(0, 8).map(taskRow).join("")}</div>${tasks.length > 8 ? `<p class="note">${tasks.length - 8} more in their records.</p>` : ""}` : `<div class="empty"><b>No open tasks.</b>Open an application and use the Tasks tab for things like "send portfolio" or "prepare case study".</div>`}
      </section>
      <section class="panel"><div class="sec"><h2>Coming up</h2><small>dates ahead</small></div>
        ${soon.length ? `<div class="list">${soon.map(o => item(o.a, o.x)).join("")}</div>` : `<div class="empty">No dates in the next weeks.</div>`}
      </section>
    </div>
    <div class="stack">
      <section class="panel"><div class="sec"><h2>Weekly goal</h2><small>since Monday</small></div>
        <div class="goal"><div class="ring" style="--p:${pct}"><i>${thisW}</i></div><div><b>${thisW} of ${goal} applications</b><p>${thisW >= goal ? "Goal reached. Spend the rest of the week on follow-ups and people." : plural(goal - thisW, "more application") + " to hit your goal."}</p><button class="btn sm" type="button" data-act="goal">Change goal</button></div></div>
      </section>
      <section class="panel"><div class="sec"><h2>Activity</h2><small>last 16 weeks${st ? ` · ${st}-day streak` : ""}</small></div>${heatmap()}</section>
      <section class="panel"><div class="sec"><h2>Keep in touch</h2><small><a href="#people">All people</a></small></div>
        ${ppl.filter(o => o.x.k === "ok").length ? `<div class="list">${ppl.filter(o => o.x.k === "ok").map(o => personItem(o.c, o.x)).join("")}</div>` : `<div class="empty">Set a reminder on a person to see them here.</div>`}
      </section>
    </div>
  </div>`;
}
function item(a, x) { return `<button class="item" type="button" data-app="${esc(a.id)}">${av(a.company)}<span><span class="t">${esc(a.company)}</span><span class="s">${esc(a.role || "Role not named")}</span></span><span class="end">${pill(x)}</span></button>`; }
function personItem(c, x) { return `<button class="item" type="button" data-person="${esc(c.id)}">${av(c.name, "round")}<span><span class="t">${esc(c.name)}</span><span class="s">${esc([c.title, c.company].filter(Boolean).join(" · "))}</span></span><span class="end">${pill(/^Birthday/.test(x.t) ? x : { ...x, t: x.k === "ok" ? "Reach out " + x.t : "Reach out · " + x.t })}</span></button>`; }
function taskRow(x, inDrawer) {
  const s = x.t.done ? null : taskState(x.t), body = `<span class="t">${esc(x.t.t)}</span><span class="s">${esc(x.name)}</span>`;
  return `<div class="item task ${x.t.done ? "done" : ""}"><button type="button" class="tick" role="checkbox" aria-checked="${!!x.t.done}" aria-label="Done: ${esc(x.t.t)}" data-task="${x.col}|${esc(x.id)}|${esc(x.t.id)}">${I.check}</button>${inDrawer ? `<span class="tbody">${body}</span>` : `<button type="button" class="tbody" ${x.col === "apps" ? `data-app="${esc(x.id)}"` : `data-person="${esc(x.id)}"`} data-open-tab="tasks">${body}</button>`}<span class="end">${pill(s)}</span></div>`;
}
const pill = x => x ? `<span class="pill ${x.k}">${esc(x.t)}</span>` : "";
function heatmap() {
  const m = activityByDay(), end = new Date(), start = new Date(end); start.setDate(end.getDate() - 7 * 16 + 1 - ((end.getDay() + 6) % 7) + 6);
  const s0 = new Date(start); s0.setDate(s0.getDate() - ((s0.getDay() + 6) % 7));
  const cells = []; let total = 0;
  for (let d = new Date(s0); d <= end; d.setDate(d.getDate() + 1)) { const k = ymd(d), n = m[k] || 0; total += n; cells.push(`<i data-l="${n === 0 ? 0 : n < 2 ? 1 : n < 4 ? 2 : n < 6 ? 3 : 4}" title="${esc(fmt(k) + ": " + plural(n, "action"))}"></i>`); }
  return `<div class="heat" role="img" aria-label="${plural(total, "action")} in the last 16 weeks">${cells.join("")}</div><div class="heat-legend">${plural(total, "action")} logged <span style="flex:1"></span>Less ${[0, 1, 2, 3, 4].map(l => `<i class="" style="background:${l ? `color-mix(in srgb,var(--accent) ${[0, 30, 55, 80, 100][l]}%,var(--raise))` : "var(--raise)"}"></i>`).join("")} More</div>`;
}

/* ---------------- Pipeline ---------------- */
function filtered() {
  const q = S.q.toLowerCase();
  return apps().filter(a => (!q || [a.company, a.role, a.contact, a.location, a.notes, a.source, a.tags, docText(a)].join(" ").toLowerCase().includes(q)) &&
    (S.filter === "all" || (S.filter === "due" ? (nextFor(a) && nextFor(a).k !== "ok") : S.filter === "high" ? a.priority === "High" : true)));
}
function vPipe() {
  const A = filtered(), closed = S.layout === "table" || S.showClosed;
  const cols = STAGES.filter(s => (closed || !["rejected", "closed"].includes(s.k)) && (s.k !== "wishlist" || A.some(a => a.stage === "wishlist")));
  const open = A.filter(a => ACTIVE.includes(a.stage)).length, shut = A.filter(a => ["rejected", "closed"].includes(a.stage)).length;
  const sortBy = { applied: (p, q) => (q.applied || "").localeCompare(p.applied || ""), company: (p, q) => p.company.localeCompare(q.company), stage: (p, q) => STAGES.findIndex(s => s.k === p.stage) - STAGES.findIndex(s => s.k === q.stage), fit: (p, q) => ((fitOf(q) || {}).score ?? -1) - ((fitOf(p) || {}).score ?? -1), excite: (p, q) => (+q.excite || 0) - (+p.excite || 0) }[S.sort];
  $("#view").innerHTML = `
  <div class="head"><div><h1>Pipeline</h1><p>${plural(open, "open application")}${shut ? `, ${shut} closed` : ""}. Drag a card to move it, or open it for the details.</p></div>
    <div class="seg" role="group" aria-label="Layout" style="width:auto">${["board", "table"].map(l => `<button type="button" data-layout="${l}" aria-pressed="${S.layout === l}">${l === "board" ? "Board" : "Table"}</button>`).join("")}</div></div>
  <div class="chipbar">
    <input id="q" type="search" placeholder="Filter…" value="${esc(S.q)}" aria-label="Filter applications">
    ${[["all", "All"], ["due", "Needs action"], ["high", "High priority"]].map(([k, n]) => `<button class="chip" type="button" data-filter="${k}" aria-pressed="${S.filter === k}">${n}</button>`).join("")}
    ${S.layout === "board" ? `<button class="chip" type="button" data-act="closed" aria-pressed="${!!S.showClosed}">Show closed</button>` : ""}
  </div>
  ${S.layout === "board" ? `<div class="board" id="board">${cols.map(s => { const L = A.filter(a => a.stage === s.k).sort(sortBy || ((p, q) => 0)); return `<div class="col" data-stage="${s.k}" style="--c:${s.c}"><h3>${s.n}<span>${L.length}</span></h3>${L.slice(0, 60).map(card).join("")}${L.length > 60 ? `<p class="more">${L.length - 60} more, use the filter</p>` : ""}${!L.length ? `<p class="more">Drop here</p>` : ""}</div>`; }).join("")}</div>`
    : `<div class="panel scroll"><table><thead><tr>${[["company", "Company"], ["stage", "Stage"], ["applied", "Applied"], ["fit", "Fit"], ["excite", "Excitement"]].map(([k, n]) => `<th scope="col"${k === "excite" ? ' class="hm"' : ""} aria-sort="${S.sort === k ? "descending" : "none"}"><button type="button" data-sort="${k}" aria-label="Sort by ${n}">${n}${S.sort === k ? " ↓" : ""}</button></th>`).join("")}<th scope="col" class="hm">CV sent</th><th scope="col" class="hm">Next</th><th scope="col" class="hm">Source</th></tr></thead><tbody>
      ${A.sort(sortBy).map(a => `<tr class="click" tabindex="0" data-app="${esc(a.id)}" aria-label="Open ${esc(a.company)}${a.role ? ", " + esc(a.role) : ""}"><td><div style="display:flex;gap:10px;align-items:center">${av(a.company)}<div><b>${esc(a.company)}</b><div class="note">${esc(a.role)}</div></div></div></td><td><span class="pill dot" style="--c:${SC[a.stage]}">${esc(SN[a.stage])}</span></td><td>${esc(fmt(a.applied))}</td><td class="num">${fitOf(a) ? fitOf(a).score + "%" : '<span class="note">n/a</span>'}</td><td class="hm">${a.excite ? dots(+a.excite) : '<span class="note">n/a</span>'}</td><td class="hm">${cvLabel(a) ? esc(cvLabel(a)) : '<span class="note">not logged</span>'}</td><td class="hm">${pill(nextFor(a))}</td><td class="hm">${esc(a.source)}</td></tr>`).join("") || `<tr><td colspan="8" class="empty">Nothing matches.</td></tr>`}</tbody></table></div>`}`;
  const q = $("#q"); q.oninput = () => { S.q = q.value; const p = q.selectionStart; vPipe(); const n = $("#q"); n.focus(); n.setSelectionRange(p, p); };
  if (S.layout === "board") dnd();
}
function card(a) {
  const x = nextFor(a), d = since(a.applied);
  return `<div class="card" role="button" tabindex="0" data-app="${esc(a.id)}"${S.movingId ? ` style="view-transition-name:${S.movingId === a.id ? "moving-card" : vtName(a.id)}"` : ""} aria-label="${esc(a.company + ", " + (a.role || ""))}"><div class="row">${av(a.company)}<div><div class="t">${esc(a.company)}</div></div></div><div class="s">${esc(a.role || "Role not named")}</div><div class="meta">${a.priority === "High" ? '<span class="pill hi">High</span>' : ""}${d != null ? `<span>${d === 0 ? "today" : d + "d"}</span>` : ""}${a.contact ? `<span>· ${esc(a.contact.split(" ")[0])}</span>` : ""}${pill(x)}${cvLabel(a) ? `<span class="pill cv" title="CV version sent">${I.doc}CV · ${esc(cvLabel(a))}</span>` : ""}${(f => f ? `<span class="pill fit" title="Keyword fit with your profile">Fit ${f.score}%</span>` : "")(fitOf(a))}</div></div>`;
}
const dots = n => `<span class="dots" role="img" aria-label="Excitement ${n} of 5">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</span>`;
// pointer-based drag and drop: works with mouse, pen and touch (long press)
function dnd() {
  const board = $("#board"); if (!board) return;
  let drag = null;
  board.addEventListener("pointerdown", e => {
    const c = e.target.closest(".card"); if (!c || e.button) return;
    const start = { x: e.clientX, y: e.clientY, t: Date.now() };
    drag = { c, start, on: false, id: c.dataset.app, timer: e.pointerType === "touch" ? setTimeout(() => begin(e), 260) : null };
  });
  const begin = e => {
    if (!drag || drag.on) return; drag.on = true;
    const r = drag.c.getBoundingClientRect(), g = drag.c.cloneNode(true);
    g.classList.add("ghost-card"); g.style.width = r.width + "px"; g.style.left = r.left + "px"; g.style.top = r.top + "px";
    drag.g = g; drag.dx = (e.clientX ?? drag.start.x) - r.left; drag.dy = (e.clientY ?? drag.start.y) - r.top;
    document.body.append(g); drag.c.classList.add("drag"); navigator.vibrate?.(8);
  };
  const move = e => {
    if (!drag) return;
    if (!drag.on) { if (Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) > 6) { if (e.pointerType === "touch") { clearTimeout(drag.timer); drag = null; return; } begin(e); } else return; }
    e.preventDefault();
    drag.g.style.left = e.clientX - drag.dx + "px"; drag.g.style.top = e.clientY - drag.dy + "px";
    const col = document.elementsFromPoint(e.clientX, e.clientY).find(el => el.classList?.contains("col"));
    board.querySelectorAll(".col.over").forEach(x => x !== col && x.classList.remove("over")); col?.classList.add("over"); drag.col = col;
    const br = board.getBoundingClientRect(); if (e.clientX > br.right - 40) board.scrollLeft += 12; if (e.clientX < br.left + 40) board.scrollLeft -= 12;
  };
  const up = () => {
    if (!drag) return; clearTimeout(drag.timer);
    const d = drag; drag = null;
    if (!d.on) { openApp(d.id); return; }
    d.g.remove(); d.c.classList.remove("drag"); board.querySelectorAll(".col.over").forEach(x => x.classList.remove("over"));
    const to = d.col?.dataset.stage; if (to && S.apps[d.id] && S.apps[d.id].stage !== to) moveStage(d.id, to);
  };
  board.addEventListener("pointermove", move, { passive: false });
  const cancel = () => { if (drag) { clearTimeout(drag.timer); drag.g?.remove(); drag.c.classList.remove("drag"); drag = null; } };
  if (dnd.off) dnd.off();
  addEventListener("pointerup", up); addEventListener("pointercancel", cancel);
  dnd.off = () => { removeEventListener("pointerup", up); removeEventListener("pointercancel", cancel); };
  board.addEventListener("contextmenu", e => { if (e.target.closest(".card")) e.preventDefault(); });
  board.addEventListener("keydown", e => { const c = e.target.closest(".card"); if (c && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openApp(c.dataset.app); } });
}
function moveStage(id, to) {
  const old = S.apps[id], o = { ...old, log: [...(old.log || [])] };
  const el = document.querySelector(`.card[data-app="${CSS.escape(id)}"]`);
  if (el && document.startViewTransition && !reduceMotion()) {
    document.querySelectorAll(".board .card").forEach(c => { c.style.viewTransitionName = vtName(c.dataset.app); });
    el.style.viewTransitionName = "moving-card"; S.movingId = id;
    o.stage = to; if (MOVED.includes(to)) o.everScreen = true;
    if (["interview", "offer"].includes(to)) o.everInterview = true;
    if (to === "offer") o.everOffer = true;
    if (to !== "wishlist" && !o.applied) o.applied = today();
    o.log.push({ d: today(), t: `Moved to ${SN[to]}`, k: "stage" }); o.lastTouch = today();
    const vtr = document.startViewTransition(() => { save("apps", id, o, true); render(); });
    vtr.finished.finally(() => { S.movingId = null; document.querySelectorAll(".board .card").forEach(c => { c.style.viewTransitionName = ""; }); });
    toast(`${old.company} moved to ${SN[to]}`, () => save("apps", id, old));
    return;
  }
  o.stage = to; if (MOVED.includes(to)) o.everScreen = true;
  if (["interview", "offer"].includes(to)) o.everInterview = true;
  if (to === "offer") o.everOffer = true;
  if (to !== "wishlist" && !o.applied) o.applied = today();
  o.log.push({ d: today(), t: `Moved to ${SN[to]}`, k: "stage" }); o.lastTouch = today();
  save("apps", id, o);
  toast(`${old.company} moved to ${SN[to]}`, () => save("apps", id, old));
}

/* ---------------- People ---------------- */
function vPeople() {
  const q = (S.pq || "").toLowerCase();
  const tagsOf = c => String(c.tags || "").split(",").map(t => t.trim()).filter(Boolean);
  const allTags = [...new Set(people().flatMap(tagsOf))].sort();
  if (S.ptag && !allTags.includes(S.ptag)) S.ptag = "";
  const L = people().filter(c => (!q || [c.name, c.company, c.title, c.kind, c.email, c.notes, c.tags].join(" ").toLowerCase().includes(q)) && (!S.ptag || tagsOf(c).includes(S.ptag)))
    .sort((a, b) => (nextTouch(a) || "9").localeCompare(nextTouch(b) || "9") || a.name.localeCompare(b.name));
  const appsBy = {}; apps().forEach(a => { if (a.contactId) appsBy[a.contactId] = (appsBy[a.contactId] || 0) + 1; });
  $("#view").innerHTML = `
  <div class="head"><div><h1>People</h1><p>The recruiters, hiring managers and friends who move your search forward. Pick how often to keep in touch, and they come back to Today when it's time.</p></div><button class="btn pri" type="button" data-act="newperson">${I.plus}New person</button></div>
  <div class="chipbar"><input id="pq" type="search" placeholder="Filter people…" value="${esc(S.pq || "")}" aria-label="Filter people">${allTags.length ? `<button class="chip" type="button" data-ptag="" aria-pressed="${!S.ptag}">Everyone</button>${allTags.map(t => `<button class="chip" type="button" data-ptag="${esc(t)}" aria-pressed="${S.ptag === t}">${esc(t)}</button>`).join("")}` : ""}</div>
  ${L.length ? `<div class="people">${L.map(c => { const w = warmth(c), x = personDue(c); return `<button class="person" type="button" data-person="${esc(c.id)}">
    <span class="row">${av(c.name, "round lg")}<span><span class="t">${esc(c.name)}</span><br><span class="s">${esc([c.title, c.company].filter(Boolean).join(" · "))}</span></span></span>
    <span class="warm" title="Relationship warmth" style="--c:${w > .6 ? "var(--good)" : w > .3 ? "var(--m3)" : "var(--warn)"}"><i style="width:${Math.round(w * 100)}%"></i></span>
    ${tagsOf(c).length ? `<span class="tags">${tagsOf(c).map(t => `<span class="pill">${esc(t)}</span>`).join("")}</span>` : ""}<span class="foot"><span>${esc(c.kind || "")}${appsBy[c.id] ? " · " + plural(appsBy[c.id], "application") : ""}</span><span>${x ? pill(x) : c.last ? "Talked " + esc(rel(c.last)) : ""}</span></span></button>`; }).join("")}</div>`
    : `<div class="panel empty"><b>No people yet.</b>Add the recruiter from your last interview, or a friend who works somewhere you like.</div>`}`;
  const i = $("#pq"); i.oninput = () => { S.pq = i.value; const p = i.selectionStart; vPeople(); const n = $("#pq"); n.focus(); n.setSelectionRange(p, p); };
}

/* ---------------- Insights ---------------- */
function vInsights() {
  // Definitions (also shown in the UI, keep the two in sync):
  // sent = applied date set and stage is not Wishlist.
  // past first step = reached Screening, Interview or Offer at any point
  //   (everScreen flag, set when a card moves; older records fall back to
  //   their current stage).
  // interview / offer = reached that stage at any point (everInterview /
  //   everOffer flags; older records fall back to current stage and log).
  // silent = still in Applied 11+ days after applying, with no stage change.
  // rejection time = applied date to the rejection date found in the
  //   timeline or notes; records without that date are left out.
  const A = apps().filter(a => a.stage !== "wishlist" && a.applied), n = A.length;
  const pastOf = a => MOVED.includes(a.stage) || a.everScreen;
  const ivOf = a => ["interview", "offer"].includes(a.stage) || a.everInterview ||
    (a.log || []).some(l => /interview/i.test(l.t) && !/no interview/i.test(l.t));
  const ofOf = a => a.stage === "offer" || a.everOffer;
  const past = A.filter(pastOf).length, iv = A.filter(ivOf).length, of = A.filter(ofOf).length;
  const rej = A.filter(a => a.stage === "rejected"), silent = A.filter(a => a.stage === "applied" && since(a.applied) >= NUDGE);
  const times = rej.map(a => { const l = (a.log || []).filter(l => /reject/i.test(l.t)).pop(); const m = (a.notes || "").match(/(\d{4}-\d{2}-\d{2}): Rejection/); const d = l ? l.d : m && m[1]; return d ? since(a.applied, pd(d)) : null; }).filter(x => x != null && x >= 0).sort((a, b) => a - b);
  const med = times.length ? (times.length % 2 ? times[(times.length - 1) / 2] : Math.round((times[times.length / 2 - 1] + times[times.length / 2]) / 2)) : null;
  // Last 10 calendar weeks, including weeks with no applications.
  const wk = {}; A.forEach(a => { const k = weekStart(pd(a.applied)); wk[k] = (wk[k] || 0) + 1; });
  const weeks = Array.from({ length: 10 }, (_, i) => { const k = plus(weekStart(), (i - 9) * 7); return [k, wk[k] || 0]; });
  // Each role counts in one family only: the first pattern that matches.
  const FAMS = [["Founder's Associate", /founder|entrepreneur in residence|chief of staff/i], ["Product", /product (manager|owner|designer)|\bpm\b|product$/i], ["Marketing and GTM", /marketing|gtm|growth|brand|social|content|events/i], ["Sales and BizDev", /business development|sales|bdr|sdr|partner|commercial|revenue/i], ["Project and Ops", /project|operations|coordinator|process|office/i], ["Consulting and Analyst", /consult|analyst|strategy|innovation|venture/i]];
  const famCount = {};
  for (const a of A) { const f = FAMS.find(([, r]) => r.test(a.role || "")); if (!f) continue; famCount[f[0]] = famCount[f[0]] || [0, 0]; famCount[f[0]][0]++; if (pastOf(a)) famCount[f[0]][1]++; }
  const fam = Object.entries(famCount).map(([l, [sent, moved]]) => [l, sent, moved]).sort((a, b) => b[2] / b[1] - a[2] / a[1]);
  const src = {}; A.forEach(a => { const k = a.source || "Not set"; src[k] = src[k] || [0, 0]; src[k][0]++; if (pastOf(a)) src[k][1]++; });
  const srcs = Object.entries(src).sort((a, b) => b[1][0] - a[1][0]).slice(0, 6);
  // Reply rate by the primary CV version logged as sent.
  const cvs = {}; A.forEach(a => { const k = cvLabel(a) || "No CV logged"; cvs[k] = cvs[k] || [0, 0]; cvs[k][0]++; if (pastOf(a)) cvs[k][1]++; });
  const cvRows = Object.entries(cvs).map(([l, [sent, moved]]) => [l, sent, moved])
    .sort((a, b) => (a[0] === "No CV logged") - (b[0] === "No CV logged") || b[2] / b[1] - a[2] / a[1] || b[1] - a[1]).slice(0, 8);
  const cvLogged = A.filter(a => cvLabel(a)).length;
  const best = fam.find(f => f[1] >= 3);
  const bar = (l, v, max, c, right) => `<div class="bar"><span>${esc(l)}</span><span class="tr"><i data-w="${max ? Math.max(3, v / max * 100) : 0}" style="--c:${c || "var(--m1)"}"></i></span><b>${right ?? v}</b></div>`;
  $("#view").innerHTML = `
  <div class="head"><div><h1>${n ? `${Math.round(past / n * 100)}% of your applications get past the first step.` : "Insights show up after your first applications."}</h1>
    <p>${n ? [`${plural(rej.length, "rejection")} so far, ${silent.length} still silent after ${NUDGE} days.`, med != null ? `A no usually arrives ${med} days after you apply (median of ${plural(times.length, "dated rejection")}).` : "", best ? `${best[0]} roles answer you best (${best[2]} of ${best[1]} moved on).` : "", n < 10 ? "Small numbers, so treat the percentages as rough." : ""].filter(Boolean).join(" ") : "Add applications with an applied date and this page fills in."}</p></div></div>
  <div class="stats"><div class="stat"><b>${n}</b><span>sent</span></div><div class="stat"><b>${past}</b><span>past first step</span></div><div class="stat"><b>${iv}</b><span>reached interview</span></div><div class="stat"><b>${of}</b><span>reached offer</span></div></div>
  <div class="grid g2">
    <section class="panel"><div class="sec"><h2>Funnel</h2><small>all applications, all time. Each step counts everyone who ever reached it.</small></div><div class="funnel">${[["Applied", n, "var(--m1)"], ["Past first step", past, "var(--m3)"], ["Interview", iv, "var(--m2)"], ["Offer", of, "var(--good)"]].map(([l, v, c], i) => `<div class="fstep" style="--c:${c};margin-inline:${i * 4}%"><span>${l}</span><span>${v} <small>${n && i ? Math.round(v / n * 100) + "% of sent" : ""}</small></span></div>`).join("")}</div></section>
    <section class="panel"><div class="sec"><h2>Applications per week</h2><small>last 10 calendar weeks, by applied date. Empty weeks count.</small></div><div class="bars">${n ? weeks.map(([k, v]) => bar("Week of " + fmt(k), v, Math.max(1, ...weeks.map(w => w[1])))).join("") : '<p class="empty">No data yet.</p>'}</div></section>
    <section class="panel"><div class="sec"><h2>What gets replies</h2><small>by role family</small></div><div class="bars">${fam.map(([l, sent, moved]) => bar(l, moved, sent, "var(--accent)", `${moved}/${sent} · ${Math.round(moved / sent * 100)}%`)).join("") || '<p class="empty">No data yet.</p>'}</div><p class="note">Share of sent applications in each family that reached screening or beyond. Each role counts in one family only.</p></section>
    <section class="panel"><div class="sec"><h2>Where you apply</h2><small>sent, and how many moved on</small></div><div class="bars">${srcs.map(([l, [sent, moved]]) => bar(l, sent, n, "var(--m2)", `${sent} sent · ${moved} moved`)).join("") || '<p class="empty">No data yet.</p>'}</div></section>
    <section class="panel"><div class="sec"><h2>Which CV gets replies</h2><small>by CV version sent · ${cvLogged} of ${n} logged</small></div><div class="bars">${cvRows.map(([l, sent, moved]) => bar(l, moved, sent, "var(--good)", `${moved}/${sent} · ${Math.round(moved / sent * 100)}%`)).join("") || '<p class="empty">No data yet.</p>'}</div><p class="note">Share of applications sent with each CV version that reached screening or beyond. Log the exact version on the Documents tab of each application. Small numbers, so read it as a signal.</p></section>
  </div>
  <section class="panel defs"><div class="sec"><h2>How these numbers are counted</h2></div>
    <ul>
      <li><b>Sent</b> means an applied date is set and the stage is not Wishlist.</li>
      <li><b>Past first step</b> means the application reached Screening, Interview or Offer at some point, even if it was rejected later.</li>
      <li><b>Reached interview / offer</b> counts the furthest stage ever reached, not only the current stage.</li>
      <li><b>Silent</b> means still in Applied ${NUDGE} or more days after applying, with no stage change since.</li>
      <li><b>Rejection time</b> uses the rejection date in the timeline or notes. Rejections without a date are left out of the median.</li>
      <li><b>CV version</b> is the primary CV logged as sent on the Documents tab. Applications without one count under No CV logged.</li>
    </ul></section>`;
  requestAnimationFrame(() => document.querySelectorAll(".bar i[data-w]").forEach(i => i.style.width = i.dataset.w + "%"));
}
/* ---------------- drawer ---------------- */
function openApp(id, pre) { S.drawer = { type: "app", id: id || null, tab: "details", pre: pre || null, ai: null }; drawOpen(); }
function openPerson(id, pre) { S.drawer = { type: "person", id: id || null, tab: "details", pre: pre || null, ai: null }; drawOpen(); }
function drawClose() {
  const d = $(".drawer"), s = $(".scrim"); S.drawer = null;
  if (!d) return; d.classList.remove("on"); s.classList.remove("on"); setTimeout(() => { $("#drawerRoot").innerHTML = ""; }, 260);
  S.lastFocus?.focus?.();
}
function drawOpen() {
  S.lastFocus = document.activeElement;
  $("#drawerRoot").innerHTML = `<div class="scrim" data-act="closedrawer"></div><aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="dTitle"></aside>`;
  drawRefresh(true);
  requestAnimationFrame(() => { $(".scrim").classList.add("on"); $(".drawer").classList.add("on"); $(".drawer [data-focus]")?.focus(); });
}
function drawRefresh(first) {
  const D = S.drawer, el = $(".drawer"); if (!D || !el) return;
  if (!first && el.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return; // don't wipe a field being typed in
  const isApp = D.type === "app", rec = D.id ? (isApp ? S.apps[D.id] : S.contacts[D.id]) : (D.pre || (isApp ? { stage: "applied", applied: today() } : { kind: "Network", every: 30, last: today() }));
  if (D.id && !rec) { drawClose(); return; }
  const title = isApp ? (rec.company || "New application") : (rec.name || "New person");
  const sub = isApp ? (rec.role || "") : [rec.title, rec.company].filter(Boolean).join(" · ");
  const tabs = D.id ? (isApp ? [["details", "Details"], ["docs", "Documents"], ["fit", "Fit"], ["tasks", "Tasks"], ["timeline", "Timeline"], ["claude", "Write"]] : [["details", "Details"], ["tasks", "Tasks"], ["timeline", "Timeline"], ["claude", "Write"]]) : [["details", "Details"]];
  el.innerHTML = `
  <div class="dh">${av(title, isApp ? "lg" : "round lg")}<div><h2 id="dTitle">${esc(title)}</h2><div class="s">${esc(sub)}</div></div><button class="btn ghost x" type="button" data-act="closedrawer" aria-label="Close">${I.x}</button></div>
  ${isApp && D.id ? `<div style="padding:0 24px 14px;display:grid;gap:10px"><div class="stages" role="group" aria-label="Stage">${STAGES.map(s => `<button type="button" data-stage-set="${s.k}" style="--c:${s.c}" aria-pressed="${rec.stage === s.k}">${s.n}</button>`).join("")}</div>${rec.interview && rec.interview >= today() ? `<div><button class="btn sm" type="button" data-act="icsone">${I.cal}Add interview to calendar</button></div>` : ""}</div>` : ""}
  ${!isApp && D.id ? `<div style="padding:0 24px 14px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm pri" type="button" data-act="contacted">Talked today</button>${rec.email ? `<a class="btn sm" href="mailto:${esc(rec.email)}">${I.mail}Email</a>` : ""}${okUrl(rec.linkedin) ? `<a class="btn sm" href="${esc(rec.linkedin)}" target="_blank" rel="noopener">LinkedIn</a>` : ""}</div>` : ""}
  <div class="tabs" role="tablist" aria-label="Record sections">${tabs.map(([k, n]) => `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-selected="${D.tab === k}" aria-controls="dBody">${n}</button>`).join("")}</div>
  <div class="db" id="dBody" role="tabpanel" aria-labelledby="tab-${D.tab}">${D.tab === "details" ? (isApp ? appForm(rec) : personForm(rec)) : D.tab === "timeline" ? timeline(rec) : D.tab === "docs" ? docsTab(rec) : D.tab === "fit" ? fitTab(rec) : D.tab === "tasks" ? tasksTab(rec) : claudeTab(rec, isApp)}</div>
  <div class="df">${D.id ? `<button class="btn ghost" type="button" data-act="delete">Delete</button>` : ""}<span class="sp"></span>${D.tab === "details" ? `<button class="btn" type="button" data-act="closedrawer">Cancel</button><button class="btn pri" type="submit" form="dForm">Save</button>` : `<button class="btn" type="button" data-act="closedrawer">Done</button>`}</div>`;
  const f = $("#dForm"); if (f) f.onsubmit = e => { e.preventDefault(); isApp ? saveApp(f) : savePerson(f); };
}
const fld = (k, label, v, type = "text", extra = "") => `<label class="f">${label}<input name="${k}" type="${type}" value="${esc(v || "")}" ${extra}></label>`;
function appForm(a) {
  const ppl = people().sort((p, q) => p.name.localeCompare(q.name));
  return `<form id="dForm" class="stack" style="gap:12px">
    <div class="f2">${fld("company", "Company", a.company, "text", "required data-focus")}${fld("role", "Role", a.role)}</div>
    ${!S.drawer.id ? `<label class="f">Stage<select name="stage">${STAGES.map(s => `<option value="${s.k}" ${a.stage === s.k ? "selected" : ""}>${s.n}</option>`).join("")}</select></label>` : ""}
    <div class="f2">${fld("applied", "Applied on", a.applied, "date")}<label class="f">Priority<select name="priority">${["", "High", "Medium", "Low"].map(p => `<option ${a.priority === p ? "selected" : ""} value="${p}">${p || "None"}</option>`).join("")}</select></label>
    ${fld("followUp", "Next follow-up", a.followUp, "date")}${fld("interview", "Interview", a.interview, "date")}
    <label class="f">Contact<input name="contact" list="pplList" value="${esc(a.contact || "")}" placeholder="Name"></label>${fld("contactEmail", "Contact email", a.contactEmail, "email")}
    ${fld("source", "Source", a.source, "text", 'list="srcList"')}${fld("location", "Location", a.location)}
    ${fld("salary", "Salary", a.salary)}${fld("url", "Job link", a.url, "url", 'placeholder="https://"')}
    <label class="f">Excitement<select name="excite">${[["", "Not set"], ["1", "1 · Low"], ["2", "2"], ["3", "3 · Interested"], ["4", "4"], ["5", "5 · Dream job"]].map(([v, n]) => `<option value="${v}" ${String(a.excite || "") === v ? "selected" : ""}>${n}</option>`).join("")}</select></label>${fld("tags", "Tags", a.tags, "text", 'placeholder="remote, startup"')}</div>
    ${!S.drawer.id ? `<div class="f2"><label class="f">CV version sent<input name="cvVersion" list="cvVersionsNew" placeholder="Designer v2 · company palette"></label><label class="f">CV template<input name="cvTemplate" list="cvTemplatesNew" placeholder="Clean Slash Timeline"></label></div>
    <datalist id="cvVersionsNew">${[...new Set(apps().flatMap(x => docsOf(x).map(d => d.version).filter(Boolean)))].map(v => `<option value="${esc(v)}">`).join("")}</datalist>
    <datalist id="cvTemplatesNew">${CV_TEMPLATES.map(v => `<option value="${esc(v)}">`).join("")}</datalist>`
    : `<div class="docsum"><span>${I.doc}</span><span><b>${cvLabel(a) ? "CV sent: " + esc(cvLabel(a)) : "No CV version logged"}</b><small>${docsOf(a).length ? plural(docsOf(a).length, "document") + " on file" : "Log the exact version you sent"}</small></span><button class="btn sm" type="button" data-open-tab="docs">Documents</button></div>`}
    <label class="f">Notes<textarea name="notes" placeholder="What matters about this one?">${esc(a.notes || "")}</textarea></label>
    <label class="f">Job description<textarea name="jd" placeholder="Paste the job post. It powers the fit score and Claude's prep." style="min-height:90px">${esc(a.jd || "")}</textarea></label>
    ${a.notion && okUrl(a.notion) ? `<a class="note" href="${esc(a.notion)}" target="_blank" rel="noopener">Open in Notion</a>` : ""}
    <datalist id="pplList">${ppl.map(p => `<option value="${esc(p.name)}">${esc(p.company || "")}</option>`).join("")}</datalist>
    <datalist id="srcList">${["LinkedIn", "Indeed", "Company Website", "Xing", "Referral", "Recruiter", "join.com"].map(s => `<option value="${s}">`).join("")}</datalist></form>`;
}
function personForm(c) {
  const linked = S.drawer.id ? apps().filter(a => a.contactId === S.drawer.id) : [];
  return `<form id="dForm" class="stack" style="gap:12px">
    <div class="f2">${fld("name", "Name", c.name, "text", "required data-focus")}${fld("company", "Company", c.company)}${fld("title", "Title", c.title)}
    <label class="f">Type<select name="kind">${KINDS.map(k => `<option ${c.kind === k ? "selected" : ""}>${k}</option>`).join("")}</select></label>
    ${fld("email", "Email", c.email, "email")}${fld("linkedin", "LinkedIn", c.linkedin, "url", 'placeholder="https://linkedin.com/in/…"')}
    ${fld("birthday", "Birthday", c.birthday, "date")}${fld("tags", "Tags", c.tags, "text", 'placeholder="berlin, founders, alumni"')}
    ${fld("last", "Last talked", c.last, "date")}<label class="f">Keep in touch<select name="every">${CADENCE.map(([v, n]) => `<option value="${v}" ${+(c.every || 0) === v ? "selected" : ""}>${n}</option>`).join("")}</select></label></div>
    <label class="f">Notes<textarea name="notes" placeholder="How you met, what they care about, what you promised">${esc(c.notes || "")}</textarea></label>
    ${linked.length ? `<div><div class="sec"><h2 style="font-size:16px">Applications</h2></div><div class="list">${linked.map(a => item(a, nextFor(a))).join("")}</div></div>` : ""}</form>`;
}
function docsTab(a) {
  const D = S.drawer, L = docsOf(a).slice().sort((p, q) => (q.primary - p.primary) || (q.sent || "").localeCompare(p.sent || ""));
  const cv = primaryDoc(a), cl = primaryDoc(a, "Cover letter");
  const editing = D.docEdit ? L.find(d => d.id === D.docEdit) : null;
  const versions = [...new Set(apps().flatMap(x => docsOf(x).map(d => d.version).filter(Boolean)))].sort();
  const row = d => `<div class="docrow">
    <span class="docic">${I.doc}</span>
    <div class="docmain"><div class="t">${esc(d.version || d.fileName || d.kind)} ${d.primary ? '<span class="pill ok">sent</span>' : ""}</div>
    <div class="s">${esc([d.kind, d.template, d.fileName && d.fileName !== d.version ? d.fileName : "", d.sent ? "sent " + fmt(d.sent) : "", d.fileSize ? fmtSize(d.fileSize) : ""].filter(Boolean).join(" · "))}</div>
    ${d.notes ? `<div class="s">${esc(d.notes)}</div>` : ""}
    <div class="docacts">
      ${d.fileId ? `<button class="btn sm" type="button" data-doc-act="download" data-doc="${esc(d.id)}">Download file</button>` : ""}
      ${okUrl(d.url) ? `<a class="btn sm" href="${esc(d.url)}" target="_blank" rel="noopener">Open link</a>` : ""}
      ${!d.primary ? `<button class="btn sm" type="button" data-doc-act="primary" data-doc="${esc(d.id)}">Mark as sent</button>` : ""}
      <button class="btn sm ghost" type="button" data-doc-act="edit" data-doc="${esc(d.id)}">Edit</button>
      <button class="btn sm ghost" type="button" data-doc-act="remove" data-doc="${esc(d.id)}">Remove</button>
    </div></div></div>`;
  return `<div class="stats" style="grid-template-columns:repeat(3,minmax(0,1fr));margin:0">
      <div class="stat"><span>CV sent</span><b style="font-size:15px;line-height:1.3">${cv ? esc(cv.version || cv.template || cv.fileName) : "Not logged"}</b></div>
      <div class="stat"><span>cover letter</span><b style="font-size:15px;line-height:1.3">${cl ? esc(cl.version || cl.fileName || "Logged") : "Not logged"}</b></div>
      <div class="stat"><span>documents</span><b>${L.length}</b></div></div>
    ${L.length ? `<div class="list">${L.map(row).join("")}</div>` : `<div class="empty"><b>No documents logged yet.</b>Add the exact CV version you sent, so before an interview you can pull up precisely what they read, and Insights can show which version gets replies.</div>`}
    <form id="docForm" class="stack" style="gap:12px">
      <div class="sec"><h2>${editing ? "Edit document" : "Log a document"}</h2><small>version, template and the file itself</small></div>
      <div class="f2"><label class="f">Type<select name="kind">${DOC_KINDS.map(k => `<option ${editing && editing.kind === k ? "selected" : ""}>${k}</option>`).join("")}</select></label>
      <label class="f">Version<input name="version" list="cvVersions" value="${esc(editing?.version || "")}" placeholder="Designer v2 · company palette" data-focus></label>
      <label class="f">Template / design<input name="template" list="cvTemplates" value="${esc(editing?.template || "")}" placeholder="Clean Slash Timeline"></label>
      ${fld("sent", "Sent on", editing?.sent || a.applied || today(), "date")}
      ${fld("url", "Link (optional)", editing?.url || "", "url", 'placeholder="https://…"')}
      <label class="f">Attach the file (optional, max 10 MB)<input name="file" type="file" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,application/pdf"></label></div>
      <label class="f">Notes<textarea name="notes" placeholder="What was tailored for this one? Page 2 strategy, keywords added, photo or no photo…">${esc(editing?.notes || "")}</textarea></label>
      <label class="checkrow"><input type="checkbox" name="primary" ${!editing || editing.primary ? "checked" : ""}> This is the version I actually sent</label>
      <div style="display:flex;gap:8px">${editing ? `<button class="btn" type="button" data-doc-act="cancel">Cancel</button>` : ""}<span class="sp" style="flex:1"></span><button class="btn pri" type="submit">${editing ? "Save document" : "Log document"}</button></div>
      <p class="note" style="margin:0">Attached files stay in this browser and are included in your backup file. Nothing is uploaded.</p>
      <datalist id="cvVersions">${versions.map(v => `<option value="${esc(v)}">`).join("")}</datalist>
      <datalist id="cvTemplates">${CV_TEMPLATES.map(v => `<option value="${esc(v)}">`).join("")}</datalist>
    </form>`;
}
async function saveDoc(f) {
  const D = S.drawer, a = S.apps[D.id]; if (!a) return;
  const fd = new FormData(f), file = fd.get("file");
  const kind = DOC_KINDS.includes(fd.get("kind")) ? fd.get("kind") : "CV";
  let version = String(fd.get("version") || "").trim().slice(0, 200);
  if (file && file.size > FILE_MAX) return toast("That file is over 10 MB. Log the version without attaching it.");
  if (!version && !(file && file.name)) return toast("Name the version, like Designer v2, or attach the file");
  if (!version) version = file.name.replace(/\.[^.]+$/, "");
  const old = D.docEdit ? docsOf(a).find(d => d.id === D.docEdit) : null;
  const doc = { ...(old || {}), id: old?.id || uid("d_"), kind, version,
    template: String(fd.get("template") || "").trim().slice(0, 200),
    sent: String(fd.get("sent") || ""), url: okUrl(fd.get("url")) ? String(fd.get("url")).slice(0, 500) : "",
    notes: String(fd.get("notes") || "").trim().slice(0, 2000), primary: !!fd.get("primary") };
  let fileNote = "";
  if (file && file.size) {
    const fid = old?.fileId || uid("f_");
    try { await filePut(fid, file); doc.fileId = fid; doc.fileName = file.name; doc.fileSize = file.size; doc.fileType = file.type; }
    catch { fileNote = " The file could not be stored in this browser, so only the version was logged."; doc.fileName = file.name; }
  }
  let docs = docsOf(a).filter(d => d.id !== doc.id);
  if (doc.primary) docs = docs.map(d => d.kind === kind ? { ...d, primary: false } : d);
  if (!docs.some(d => d.kind === kind && d.primary)) doc.primary = true;
  docs.push(doc);
  const o = { ...a, docs, log: [...(a.log || []), { d: doc.sent || today(), t: (old ? "Updated " : "Sent ") + kind + ": " + version }] };
  D.docEdit = null;
  await save("apps", D.id, o); drawRefresh(true);
  toast(kind + " version logged: " + version + fileNote);
}
async function docAct(action, docId) {
  const D = S.drawer, a = S.apps[D.id]; if (!a) return;
  if (action === "cancel") { D.docEdit = null; drawRefresh(true); return; }
  const doc = docsOf(a).find(d => d.id === docId); if (!doc) return;
  if (action === "edit") { D.docEdit = docId; drawRefresh(true); $("#docForm [data-focus]")?.focus(); return; }
  if (action === "download") {
    try {
      const blob = await fileGet(doc.fileId);
      if (!blob) return toast("That file is not in this browser. Restore it from a backup.");
      const u = URL.createObjectURL(blob), el = document.createElement("a");
      el.href = u; el.download = doc.fileName || (doc.version || "document") + ".pdf";
      document.body.append(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
    } catch { toast("Could not read that file in this browser"); }
    return;
  }
  if (action === "primary") {
    const docs = docsOf(a).map(d => d.kind === doc.kind ? { ...d, primary: d.id === docId } : d);
    await save("apps", D.id, { ...a, docs }); drawRefresh(true);
    toast(doc.kind + " sent is now: " + (doc.version || doc.fileName));
    return;
  }
  if (action === "remove") {
    const before = a;
    let docs = docsOf(a).filter(d => d.id !== docId);
    if (doc.primary && !docs.some(d => d.kind === doc.kind && d.primary)) {
      const next = docs.find(d => d.kind === doc.kind);
      if (next) docs = docs.map(d => d.id === next.id ? { ...d, primary: true } : d);
    }
    if (D.docEdit === docId) D.docEdit = null;
    await save("apps", D.id, { ...a, docs }); drawRefresh(true);
    if (doc.fileId) setTimeout(() => { const cur = S.apps[D.id]; if (!cur || !docsOf(cur).some(d => d.fileId === doc.fileId)) fileDel(doc.fileId); }, 7000);
    toast("Document removed", async () => { await save("apps", D.id, before); if (S.drawer) drawRefresh(true); });
  }
}
function fitTab(a) {
  if (!S.meta.profile) return `<div class="empty"><b>Add your profile to see a fit score.</b>Paste your CV or list your skills once. Every job post is then compared with it on this device.<div style="margin-top:12px"><button class="btn pri" type="button" data-act="profile">Add your profile</button></div></div>`;
  if (!a.jd) return `<div class="empty"><b>No job description yet.</b>Paste the job post on the Details tab and the fit score appears here and on the card.</div>`;
  const f = fitOf(a);
  if (!f) return `<div class="empty"><b>Not enough to compare.</b>This job description is too short to pull keywords from.</div>`;
  return `<div class="stats" style="grid-template-columns:repeat(3,minmax(0,1fr));margin:0"><div class="stat"><span>fit score</span><b>${f.score}%</b></div><div class="stat"><span>keywords you match</span><b>${f.hit.length}</b></div><div class="stat"><span>keywords to address</span><b>${f.miss.length}</b></div></div>
  <div><div class="sec"><h2>You match</h2><small>found in your profile</small></div><div class="kw">${f.hit.map(k => `<span class="pill ok">${esc(k)}</span>`).join("") || '<span class="note">None yet.</span>'}</div></div>
  <div><div class="sec"><h2>Missing from your profile</h2><small>use them in your CV or cover letter if they are true for you</small></div><div class="kw">${f.miss.map(k => `<span class="pill late">${esc(k)}</span>`).join("") || '<span class="note">Nothing missing.</span>'}</div></div>
  <p class="note" style="margin:0">Keyword overlap between this job post and your profile, computed on this device. <button class="linkbtn" type="button" data-act="profile">Edit your profile</button>${S.ai ? ' or ask Claude for a <button class="linkbtn" type="button" data-open-tab="claude" data-ai="fit">fit read</button>.' : "."}</p>`;
}
function tasksTab(r) {
  const D = S.drawer, col = D.type === "app" ? "apps" : "contacts";
  const L = (r.tasks || []).slice().sort((p, q) => (p.done - q.done) || (p.due || "9").localeCompare(q.due || "9"));
  return `<form class="logrow" id="taskForm"><input name="t" placeholder="Add a task, like send portfolio" aria-label="New task" data-focus required><input name="due" type="date" aria-label="Due date" style="width:auto"><button class="btn pri" type="submit">Add</button></form>
  <div class="list">${L.map(t => taskRow({ col, id: D.id, name: t.done ? "Done" : t.due ? "Due " + fmt(t.due) : "No date", t }, true)).join("") || '<p class="empty">No tasks yet.</p>'}</div>`;
}
function timeline(r) {
  const L = (r.log || []).slice().reverse();
  return `<form class="logrow" id="logForm"><input name="t" placeholder="Log a call, email or note…" aria-label="New timeline entry" data-focus><button class="btn pri" type="submit">Add</button></form>
  <div class="timeline">${L.map(l => `<div class="tl"><i class="k-${esc(l.k || "note")}"></i><div><b>${esc(l.t)}</b><small>${esc(fmt(l.d))} · ${esc(rel(l.d))}</small></div></div>`).join("") || '<p class="empty">Nothing logged yet.</p>'}</div>`;
}
const PROMPTS = {
  app: [["follow", "Follow-up email", "A short nudge that asks about next steps"], ["prep", "Interview prep", "Likely questions, your angles, questions to ask"], ["thanks", "Thank-you note", "Send within a day of an interview"], ["research", "Company brief", "What they do and why the role exists"], ["fit", "Fit read", "Your strengths, gaps and how to pitch them"], ["cover", "Cover letter", "A short, specific letter from the job post"]],
  person: [["checkin", "Check-in message", "A warm note that isn't asking for anything"], ["ask", "Referral ask", "Ask for an intro, politely and specifically"], ["prep", "Meeting prep", "What to ask and remember before you talk"]],
};
function claudeTab(r, isApp) {
  const D = S.drawer;
  const tpl = `<div><div class="sec"><h2>Templates</h2><small>fill in from this record, no AI needed · <button class="linkbtn" type="button" data-act="templates">Edit templates</button></small></div><div class="chipbar" style="margin:0">${templates().map((t, i) => `<button class="chip" type="button" data-tpl="${i}">${esc(t.n)}</button>`).join("")}</div></div>`;
  const out = D.ai ? `<div class="ai ${D.ai.wait ? "wait" : ""}" id="aiOut">${esc(D.ai.text)}</div>${D.ai.wait ? "" : `<div class="aiacts"><button class="btn sm" type="button" data-act="copyai">Copy</button>${D.ai.mail ? (S.mcp && D.ai.to ? `<button class="btn sm" type="button" data-act="gmaildraft">${I.mail}Save as Gmail draft</button>` : D.ai.to ? `<a class="btn sm" href="mailto:${esc(D.ai.to)}?subject=${encodeURIComponent(D.ai.subject || "")}&body=${encodeURIComponent(D.ai.body || "")}">${I.mail}Open in mail app</a>` : "") : ""}${D.ai.tpl == null ? `<button class="btn sm ghost" type="button" data-ai="${esc(D.ai.kind)}">Try again</button>` : ""}</div>${D.ai.mail && !D.ai.to ? '<p class="note">Add a contact email on Details to send it from here.</p>' : ""}`}` : "";
  if (!S.ai) return `${tpl}${out}<div class="empty"><b>Claude isn't connected here.</b>${S.mode === "web" ? "Templates still work. The site owner can turn Claude on with Vercel AI Gateway." : ""}</div>`;
  if (D.ai && D.ai.tpl != null) return `${tpl}${out}<div class="sec" style="margin:6px 0 0"><h2>Claude</h2></div><div class="aipick">${PROMPTS[isApp ? "app" : "person"].map(([k, n, s]) => `<button type="button" data-ai="${k}"><b>${n}</b><span>${s}</span></button>`).join("")}</div>`;
  return `${tpl}<div class="sec" style="margin:6px 0 0"><h2>Claude</h2><small>writes from this record and its timeline</small></div><div class="aipick">${PROMPTS[isApp ? "app" : "person"].map(([k, n, s]) => `<button type="button" data-ai="${k}"><b>${n}</b><span>${s}</span></button>`).join("")}</div>
  ${D.ai ? `<div class="ai ${D.ai.wait ? "wait" : ""}" id="aiOut">${esc(D.ai.text)}</div>${D.ai.wait ? "" : `<div class="aiacts"><button class="btn sm" type="button" data-act="copyai">Copy</button>${D.ai.mail ? (S.mcp && D.ai.to ? `<button class="btn sm" type="button" data-act="gmaildraft">${I.mail}Save as Gmail draft</button>` : D.ai.to ? `<a class="btn sm" href="mailto:${esc(D.ai.to)}?subject=${encodeURIComponent(D.ai.subject || "")}&body=${encodeURIComponent(D.ai.body || "")}">${I.mail}Open in mail app</a>` : "") : ""}<button class="btn sm ghost" type="button" data-ai="${esc(D.ai.kind)}">Try again</button></div>${D.ai.mail && !D.ai.to ? '<p class="note">Add a contact email on Details to send it from here.</p>' : ""}`}` : `<p class="note">Claude writes from this record and its timeline. Nothing is sent without you.</p>`}`;
}
async function runAI(kind) {
  const D = S.drawer, isApp = D.type === "app", r = isApp ? S.apps[D.id] : S.contacts[D.id]; if (!r) return;
  const link = isApp && r.contactId && S.contacts[r.contactId];
  const ctx = isApp ? `${r.jd ? "Job post: " + String(r.jd).slice(0, 6000) + "\n" : ""}${S.meta.profile && ["fit", "cover", "prep"].includes(kind) ? "My profile: " + String(S.meta.profile).slice(0, 5000) + "\n" : ""}Company: ${r.company}\nRole: ${r.role}\nStage: ${SN[r.stage]}\nApplied: ${r.applied}\nContact: ${r.contact} ${r.contactEmail || (link && link.email) || ""}\nCV version sent: ${cvLabel(r) || "not logged"}${primaryDoc(r, "Cover letter") ? "\nCover letter: " + (primaryDoc(r, "Cover letter").version || "logged") : ""}\nNotes: ${r.notes}\nTimeline: ${(r.log || []).map(l => l.d + " " + l.t).join("; ")}`
    : `Name: ${r.name}\nTitle: ${r.title}\nCompany: ${r.company}\nRelationship: ${r.kind}\nLast talked: ${r.last}\nNotes: ${r.notes}\nTimeline: ${(r.log || []).map(l => l.d + " " + l.t).join("; ")}`;
  const mail = ["follow", "thanks", "checkin", "ask"].includes(kind);
  const ask = {
    follow: "Write a follow-up email about this application. Mention the role by name, give one concrete reason they fit, and ask one clear question about next steps. Under 110 words.",
    thanks: "Write a thank-you email after an interview for this role. Reference something specific from the notes if there is anything, restate interest in one line. Under 100 words.",
    checkin: "Write a warm check-in message to this person that asks for nothing. Reference what you know about them. Under 80 words.",
    ask: "Write a message asking this person for a referral or an intro, specific about the kind of role, easy to say no to. Under 110 words.",
    prep: isApp ? "Prepare for an interview. Give: what the company likely does and why this role exists (say when unsure), the five questions they will most likely ask with a one-line angle for each drawn from the background, and three sharp questions to ask them." : "Prepare for a conversation with this person: three things to remember, three good questions, and one way to be useful to them.",
    fit: "Compare the job post with my profile. Give: overall fit in one line, three strengths to lead with, the two biggest gaps and an honest way to address each, and the one sentence I should open my application with. Plain and specific.",
    cover: "Write a cover letter for this role from the job post and my profile. 180 to 230 words, specific, no clichés, no made-up facts about me. End with a confident one-line close.",
    research: "Write a short brief on this company: what it likely does, business model, stage, why this role exists, and what to check before applying. Say clearly what you are unsure about.",
  }[kind];
  const to = isApp ? (r.contactEmail || (link && link.email) || "") : (r.email || "");
  D.ai = { kind, wait: true, text: "Claude is writing…", mail, to }; drawRefresh(true);
  const base = `You help ${ME()}. Today is ${today()}. Warm, direct and confident, no flattery, no placeholders in brackets (if a name is unknown, greet the team). English, unless the company or person is clearly German-speaking, then German.\n\n${ask}\n\n${ctx}`;
  try {
    if (mail) { const j = await aiJSON(base + '\n\nReply as JSON {"subject":"","body":""}.'); Object.assign(D.ai, { wait: false, subject: j.subject, body: j.body, text: "Subject: " + j.subject + "\n\n" + j.body }); }
    else { const t = await aiText(base + "\n\nPlain text, short lines, no markdown symbols.", txt => { if (S.drawer === D) { const o = $("#aiOut"); if (o) o.textContent = txt; } }); Object.assign(D.ai, { wait: false, text: t }); }
  } catch (e) { Object.assign(D.ai, { wait: false, mail: false, text: aiErr(e) }); }
  if (S.drawer === D) drawRefresh(true);
}
async function saveApp(f) {
  const D = S.drawer, id = D.id || uid("a_"), old = S.apps[id] || { log: [] }, o = { ...old, log: [...(old.log || [])] };
  for (const [k, v] of new FormData(f)) o[k] = String(v).trim();
  if (!o.company) return toast("Add a company name");
  const cvVersion = o.cvVersion, cvTemplate = o.cvTemplate;
  delete o.cvVersion; delete o.cvTemplate;
  if (!D.id && (cvVersion || cvTemplate)) {
    o.docs = [{ id: uid("d_"), kind: "CV", version: cvVersion || cvTemplate, template: cvTemplate || "", sent: o.applied || today(), primary: true }];
    o.log.push({ d: o.applied || today(), t: "Sent CV: " + o.docs[0].version });
  }
  if (o.jd) o.jd = o.jd.slice(0, 12000);
  if (!o.stage) o.stage = old.stage || "applied";
  if (!D.id) o.log.push({ d: today(), t: o.stage === "wishlist" ? "Saved to wishlist" : "Applied" });
  if (o.contact) { const hit = people().find(p => p.name.toLowerCase() === o.contact.toLowerCase()); if (hit) { o.contactId = hit.id; if (!o.contactEmail && hit.email) o.contactEmail = hit.email; } else { const cid = uid("c_"); o.contactId = cid; await save("contacts", cid, { name: o.contact, company: o.company, email: o.contactEmail || "", kind: "Recruiter", last: today(), every: 0, log: [{ d: today(), t: "Added via " + o.company }] }, true); } } else o.contactId = "";
  if (MOVED.includes(o.stage)) o.everScreen = true;
  if (["interview", "offer"].includes(o.stage)) o.everInterview = true;
  if (o.stage === "offer") o.everOffer = true;
  drawClose(); await save("apps", id, o); toast(D.id ? "Saved" : o.company + " added");
}
async function savePerson(f) {
  const D = S.drawer, id = D.id || uid("c_"), old = S.contacts[id] || { log: [] }, o = { ...old, log: [...(old.log || [])] };
  for (const [k, v] of new FormData(f)) o[k] = String(v).trim();
  if (!o.name) return toast("Add a name");
  o.every = +o.every || 0; delete o.next;
  if (!D.id) o.log.push({ d: today(), t: "Added" });
  drawClose(); await save("contacts", id, o); toast(D.id ? "Saved" : o.name + " added");
}

async function toggleTask(col, id, tid) {
  const r = bucket(col)[id]; if (!r) return;
  const o = { ...r, tasks: (r.tasks || []).map(t => t.id === tid ? { ...t, done: !t.done } : t), log: [...(r.log || [])] };
  const t = o.tasks.find(t => t.id === tid); if (!t) return;
  if (t.done) { o.log.push({ d: today(), t: "Done: " + t.t }); o.lastTouch = today(); }
  await save(col, id, o); if (S.drawer) drawRefresh(true);
  if (t.done) toast("Task done", () => toggleTask(col, id, tid));
}

/* ---------------- modals ---------------- */
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
function trapTab(e, root) {
  const els = [...root.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null || el === document.activeElement);
  if (!els.length) { e.preventDefault(); return; }
  const first = els[0], last = els[els.length - 1];
  if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
}
function modal(html, cls = "") {
  S.lastFocus = document.activeElement;
  $("#modalRoot").innerHTML = `<div class="modal" data-act="closemodal"><div class="box ${cls}" role="dialog" aria-modal="true">${html}</div></div>`;
  const h = $("#modalRoot h2"); if (h) { h.id = "modalTitle"; $("#modalRoot .box").setAttribute("aria-labelledby", "modalTitle"); }
  setTimeout(() => ($("#modalRoot [data-focus]") || $("#modalRoot .box " + "button,input,textarea,select"))?.focus(), 30);
}
function closeModal() { $("#modalRoot").innerHTML = ""; S.lastFocus?.focus?.(); }

function addModal() {
  modal(`<div class="bd"><h2>Add to your CRM</h2>
    <p class="note" style="margin:0">${S.ai ? "Paste a job post, a confirmation email or a LinkedIn profile. Claude fills in the record and you check it before it saves." : "Start a new record."}</p>
    ${S.ai ? `<textarea id="paste" placeholder="Paste text here…" style="min-height:150px" data-focus></textarea>` : ""}</div>
    <div class="ft"><button class="btn" type="button" data-act="blankapp">Blank application</button><button class="btn" type="button" data-act="newperson">Blank person</button><span class="sp"></span>${S.ai ? `<button class="btn pri" type="button" data-act="parse">${I.spark}Fill with Claude</button>` : ""}</div>`);
}
async function parsePaste(btn) {
  const t = $("#paste").value.trim(); if (!t) return toast("Paste something first");
  btn.disabled = true; btn.lastChild.textContent = "Reading…";
  try {
    const r = await aiJSON(`Turn the text below into one CRM record. Today is ${today()}. Reply as JSON: {"kind":"application"|"person","company":"","role":"","stage":"wishlist|applied|screening|interview|offer|rejected","applied":"YYYY-MM-DD or empty","interview":"YYYY-MM-DD or empty","contact":"","contactEmail":"","name":"","title":"","email":"","linkedin":"","location":"","salary":"","url":"","notes":"one or two short sentences: what matters, next steps, deadlines"}. A job post not yet applied to is wishlist; a confirmation email is applied; a profile of a person is kind person. Leave unknown fields empty, never invent.\n\nTEXT:\n${t.slice(0, 12000)}`);
    closeModal();
    if (r.kind === "person") openPerson(null, { name: r.name || r.contact, company: r.company, title: r.title, email: r.email || r.contactEmail, linkedin: okUrl(r.linkedin) ? r.linkedin : "", notes: r.notes, kind: "Network", every: 30, last: today() });
    else openApp(null, { jd: t.length > 400 ? t.slice(0, 12000) : "", company: r.company, role: r.role, stage: SN[r.stage] ? r.stage : "applied", applied: r.applied || (r.stage === "wishlist" ? "" : today()), interview: r.interview, contact: r.contact, contactEmail: r.contactEmail, location: r.location, salary: r.salary, url: okUrl(r.url) ? r.url : "", notes: r.notes });
  } catch (e) { toast(aiErr(e)); btn.disabled = false; btn.lastChild.textContent = "Fill with Claude"; }
}

function dataModal() {
  modal(`<div class="bd"><h2>Data and sync</h2>
    <div class="stack" style="gap:10px"><b>Appearance</b>${themeSeg()}</div>
    ${S.mode === "claude" ? `<div class="stack" style="gap:10px"><b>Connectors</b>
      <button class="btn" type="button" data-act="notion">Import from my Notion tracker</button>
      <button class="btn" type="button" data-act="sync">${I.mail}Sync from Gmail</button></div>` : ""}
    <div class="stack" style="gap:10px"><b>Import</b>
      <label class="btn" style="cursor:pointer">Import a CSV (Notion, Huntr, Teal or a spreadsheet)<input type="file" accept=".csv,text/csv" id="csvIn" hidden></label>
      <label class="btn" style="cursor:pointer">Restore a backup (.json)<input type="file" accept=".json,application/json" id="jsonIn" hidden></label></div>
    <div class="stack" style="gap:10px"><b>Export</b>
      <button class="btn" type="button" data-act="export">Download a backup</button>
      <button class="btn" type="button" data-act="exportcsv">Download applications as CSV</button>
      <button class="btn" type="button" data-act="ics">${I.cal}Download calendar (.ics) with interviews, follow-ups and tasks</button></div>
    <div class="stack" style="gap:10px"><b>Writing</b>
      <button class="btn" type="button" data-act="profile">${I.doc}Your profile (for fit scores)</button>
      <button class="btn" type="button" data-act="templates">${I.mail}Email templates</button></div>
    ${S.mode === "web" ? `<div class="stack" style="gap:10px"><b>This browser</b><button class="btn" type="button" data-act="fresh">Start empty</button><button class="btn" type="button" data-act="demo">Load the sample data</button></div>` : ""}
    <div class="stack" style="gap:6px"><b>What a backup covers</b>
      <p class="note" style="margin:0">A backup file holds every application and person, with notes, timelines, tasks, job descriptions and the documents you logged (CV and cover letter versions, with attached files embedded), plus your profile, email templates, weekly goal and name. ${S.meta.lastBackup ? "Last backup: " + esc(rel(S.meta.lastBackup)) + "." : "No backup downloaded yet."}</p>
      <p class="note" style="margin:0">It does not hold your theme choice, anything in Gmail or Notion, or AI drafts you have not saved. Restoring merges into what is here: records with the same id are overwritten, records only in this browser stay. CSV export is applications only, with CV and cover letter version columns but without timelines, tasks or attached files, so it is not a full backup.</p>
      ${S.mode === "web" && corruptKey() ? `<button class="btn" type="button" data-act="corrupt">Download the unreadable saved data</button>` : ""}
      <p class="note" style="margin:0">${S.mode === "web" ? "Your CRM lives in this browser only. Clearing site data deletes it, so keep a backup somewhere else." : "Your CRM is stored in your Claude account and only you can see it."}</p></div></div>
    <div class="ft"><button class="btn" type="button" data-act="closemodal">Close</button></div>`);
  $("#csvIn").onchange = e => readFile(e.target.files[0], importCSV);
  $("#jsonIn").onchange = e => readFile(e.target.files[0], importJSON, 60_000_000);
}
function readFile(f, fn, maxBytes = 2_000_000) {
  if (!f) return;
  if (f.size > maxBytes) return toast(`That file is too large (limit ${Math.round(maxBytes / 1_000_000)} MB)`);
  const r = new FileReader();
  r.onload = () => fn(String(r.result));
  r.onerror = () => toast("Could not read that file");
  r.readAsText(f);
}
function download(name, text, type) {
  try { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); }
  catch { navigator.clipboard?.writeText(text).then(() => toast("Copied to clipboard instead")); }
  if (S.mode === "claude") navigator.clipboard?.writeText(text).then(() => toast("Copied to your clipboard. Paste it into a file to keep it."), () => {});
}
function csvDelimiter(t) {
  const first = String(t).split(/\r?\n/, 1)[0] || "";
  const counts = { ",": 0, ";": 0, "\t": 0 }; let q = false;
  for (const c of first) { if (c === '"') q = !q; else if (!q && c in counts) counts[c]++; }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}
function csvParse(t) {
  const delim = csvDelimiter(t);
  const rows = []; let r = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"' && f === "") q = true; else if (c === delim) { r.push(f); f = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; r.push(f); rows.push(r); r = []; f = ""; } else f += c; }
  if (f || r.length) { r.push(f); rows.push(r); }
  return rows.filter(x => x.some(v => v.trim()));
}
function toDate(s) { s = String(s || "").trim(); if (!s) return ""; let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0]; m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/); if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`; const d = new Date(s); return isNaN(d) ? "" : ymd(d); }
const STATUS = s => { s = String(s || "").toLowerCase(); return /offer/.test(s) ? "offer" : /interview/.test(s) ? "interview" : /review|screen|assess|hold|phone/.test(s) ? "screening" : /reject|declin|no$/.test(s) ? "rejected" : /fill|clos|withdr|archiv/.test(s) ? "closed" : /wish|saved|bookmark|interest/.test(s) ? "wishlist" : "applied"; };
async function importCSV(text) {
  if (text.length > 2_000_000) return toast("That file is too large (limit 2 MB)");
  const rows = csvParse(text); if (rows.length < 2) return toast("That file has no rows");
  if (rows.length > 2001) return toast("That file has too many rows (limit 2,000)");
  const h = rows[0].map(x => x.trim().toLowerCase().replace(/^\ufeff/, ""));
  const col = (...names) => h.findIndex(x => names.some(n => x === n || x.includes(n)));
  const ix = { company: col("company", "organization", "employer", "firma", "unternehmen"), role: col("role", "job title", "position", "title", "stelle", "jobtitel"), status: col("status", "stage"), applied: col("application date", "date applied", "applied", "bewerbungsdatum"), followUp: col("follow", "wiedervorlage"), interview: col("interview", "gespräch", "gespraech"), contact: col("contact person", "contact name", "contact", "ansprechpartner", "kontakt"), email: col("contact email", "email", "e-mail"), url: col("job url", "url", "link"), source: col("source", "quelle"), location: col("location", "ort", "standort"), salary: col("salary", "gehalt"), notes: col("notes", "description", "notizen"), priority: col("priority", "priorität", "prioritaet"), cvVersion: col("cv version", "resume version", "lebenslauf version", "cv sent", "resume sent"), cvTemplate: col("cv template", "resume template"), cover: col("cover letter version", "cover letter", "anschreiben") };
  if (ix.company < 0) return toast("Couldn't find a Company column");
  const cap = (v, n) => String(v || "").slice(0, n);
  const keyOf = (company, role, applied) => [company, role, applied].map(v => String(v || "").trim().toLowerCase().replace(/\s+/g, " ")).join("|");
  const seen = new Set(S.meta.demo ? [] : apps().map(a => keyOf(a.company, a.role, a.applied)));
  const A = {}; const g = (r, k) => ix[k] >= 0 ? (r[ix[k]] || "").trim() : "";
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const company = cap(g(r, "company"), 200); if (!company) { skipped++; continue; }
    const stage = STATUS(g(r, "status")), applied = toDate(g(r, "applied")), role = cap(g(r, "role"), 200);
    const key = keyOf(company, role, applied);
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);
    const docs = [];
    if (g(r, "cvVersion") || g(r, "cvTemplate")) docs.push({ id: uid("d_"), kind: "CV", version: cap(g(r, "cvVersion") || g(r, "cvTemplate"), 200), template: cap(g(r, "cvTemplate"), 200), sent: applied, primary: true });
    if (g(r, "cover")) docs.push({ id: uid("d_"), kind: "Cover letter", version: cap(g(r, "cover"), 200), sent: applied, primary: true });
    A[uid("i_")] = { company, role, stage, applied, docs, followUp: toDate(g(r, "followUp")), interview: toDate(g(r, "interview")), contact: cap(g(r, "contact"), 200), contactEmail: cap(g(r, "email"), 200), url: okUrl(g(r, "url")) ? cap(g(r, "url"), 500) : "", source: cap(g(r, "source"), 100), location: cap(g(r, "location"), 200), salary: cap(g(r, "salary"), 100), notes: cap(g(r, "notes"), 5000), priority: cap(g(r, "priority"), 50), everScreen: MOVED.includes(stage), everInterview: ["interview", "offer"].includes(stage), everOffer: stage === "offer", log: [{ d: applied || today(), t: "Imported (" + (g(r, "status") || "no status") + ")" }] };
  }
  if (!Object.keys(A).length) return toast(skipped ? `Nothing new to import. ${plural(skipped, "row")} skipped as duplicates or empty.` : "Nothing to import");
  if (S.meta.demo) await clearAll();
  closeModal(); await saveMany("apps", A);
  toast(`Imported ${plural(Object.keys(A).length, "application")}${skipped ? `, skipped ${skipped} duplicate or empty` : ""}`);
}
async function importJSON(text) {
  if (text.length > 60_000_000) return toast("That file is too large (limit 60 MB)");
  let j; try { j = JSON.parse(text); } catch { return toast("That isn't a backup file"); }
  if (!plainObj(j) || !plainObj(j.apps) || (j.contacts != null && !plainObj(j.contacts)) || (j.meta != null && !plainObj(j.meta)))
    return toast("That isn't a backup file");
  if (Object.keys(j.apps).length + Object.keys(j.contacts || {}).length > 10000)
    return toast("That backup has too many records (limit 10,000)");
  closeModal(); if (S.meta.demo) await clearAll();
  await saveMany("apps", j.apps); await saveMany("contacts", j.contacts || {}); if (j.meta) await saveMeta({ ...j.meta, demo: false });
  let restored = 0;
  if (plainObj(j.files)) for (const [fid, f] of Object.entries(j.files).slice(0, 500)) {
    if (!plainObj(f) || typeof f.data !== "string" || f.data.length > 14_000_000) continue;
    try { await filePut(fid, b64ToBlob(f.data, f.type)); restored++; } catch {}
  }
  toast("Backup restored" + (restored ? `, with ${plural(restored, "document file")}` : ""));
}
async function clearAll(keepFiles) {
  if (!keepFiles) await fileClear();
  if (S.db) { for (const id of Object.keys(S.apps)) await S.db.doc("apps/" + id).delete().catch(() => {}); for (const id of Object.keys(S.contacts)) await S.db.doc("contacts/" + id).delete().catch(() => {}); }
  S.apps = {}; S.contacts = {}; S.meta = { ...S.meta, demo: false }; if (!S.db) webSave();
}

/* Notion import (Claude only) */
const FROM_NOTION = { "Application Received": "applied", "Under Review": "screening", "Assessment Required": "screening", "On Hold": "screening", "Interview Scheduled": "interview", "Offer Received": "offer", "Rejected": "rejected", "Position Filled": "closed" };
async function importNotion(btn) {
  if (!S.mcp) return toast("The Notion connector isn't available here");
  if (btn) { btn.disabled = true; btn.textContent = "Reading Notion…"; }
  try {
    const q = `SELECT url, Company, Role, Status, Priority, Location, "Application Source" AS src, "date:Application Date:start" AS applied, "date:Follow-up Date:start" AS fu, "date:Interview Date:start" AS iv, "Contact Person" AS cp, "Contact Email" AS ce, "Job URL" AS j, "Salary Range" AS sal, Notes FROM "${NOTION_DS}" LIMIT 1000`;
    const r = await S.mcp.callTool("Notion", "notion-query-data-sources", { data: { mode: "sql", data_source_urls: [NOTION_DS], query: q } });
    const rows = (payloadOf(r) || {}).results || []; if (!rows.length) throw new Error("Notion returned no rows");
    const A = {}, C = {}, key = {}; people().forEach(c => key[(c.name + "|" + (c.company || "")).toLowerCase()] = c.id);
    let add = 0, upd = 0;
    for (const x of rows) {
      const nid = String(x.url || "").split("/").pop().replace(/[^a-z0-9]/gi, "").slice(-32); if (!nid) continue;
      const id = "n_" + nid, st = FROM_NOTION[x.Status] || "applied", old = S.apps[id];
      if (old) { if (old.notionStatus !== x.Status) { A[id] = { ...old, stage: st, notionStatus: x.Status, notes: x.Notes || old.notes, followUp: x.fu || old.followUp, log: [...(old.log || []), { d: today(), t: "Notion: " + x.Status, k: "stage" }] }; upd++; } continue; }
      let contactId = "";
      if (x.cp) { const k = (x.cp + "|" + x.Company).toLowerCase(); contactId = key[k]; if (!contactId) { contactId = "c_" + nid; key[k] = contactId; C[contactId] = { name: x.cp, company: x.Company || "", email: x.ce && !/noreply|no-reply|jobs@|careers@|recruiting@|talent|bewerbung|hr@|cv@|info@|mailbox/i.test(x.ce) ? x.ce : "", kind: "Recruiter", last: x.applied || "", every: 0, log: [{ d: x.applied || today(), t: "From Notion" }] }; } }
      const log = [{ d: x.applied || today(), t: "Applied" }]; for (const m of String(x.Notes || "").matchAll(/(\d{4}-\d{2}-\d{2}): ([^.]+)/g)) if (m[1] !== x.applied) log.push({ d: m[1], t: m[2].slice(0, 90), k: /reject|interview|assessment|offer|filled/i.test(m[2]) ? "stage" : /email/i.test(m[2]) ? "mail" : "note" });
      A[id] = { company: x.Company || "Unknown", role: x.Role || "", stage: st, notionStatus: x.Status, priority: x.Priority || "", location: x.Location || "", source: x.src || "", applied: x.applied || "", followUp: x.fu || "", interview: x.iv || "", contact: x.cp || "", contactId, contactEmail: x.ce || "", url: okUrl(x.j) ? x.j : "", salary: x.sal || "", notes: x.Notes || "", notion: okUrl(x.url) ? x.url : "", everScreen: MOVED.includes(st) || /assessment|questionnaire|still in the running/i.test(x.Notes || ""), log: log.sort((p, q) => p.d.localeCompare(q.d)), lastTouch: log[log.length - 1].d };
      add++;
    }
    closeModal(); toast(`Saving ${add + upd} applications…`);
    await saveMany("contacts", C); await saveMany("apps", A);
    toast(`Imported ${add} new, updated ${upd}, added ${plural(Object.keys(C).length, "person")}`);
  } catch (e) { toast("Notion import failed: " + (e.message || e.code || e)); if (btn) { btn.disabled = false; btn.textContent = "Import from my Notion tracker"; } }
}

/* Gmail sync (Claude only) */
const ATS = "(personio OR ashbyhq OR greenhouse OR myworkday OR workday OR join.com OR smartrecruiters OR teamtailor OR workable OR lever OR recruitee OR bamboohr OR deel OR dvinci OR successfactors OR jobylon OR hrworks OR talentadore)";
function syncModal() {
  if (!S.mcp || !S.sample) return toast("Gmail sync works inside Claude");
  modal(`<div class="bd"><h2>Updates from Gmail</h2><p class="note" id="syncNote" style="margin:0">Reading your recent application emails…</p><div class="synclist" id="syncList"></div></div>
  <div class="ft"><label class="f" style="flex-direction:row;display:flex;gap:8px;align-items:center">Look back<select id="syncDays" style="width:auto">${[3, 7, 14, 30].map(d => `<option value="${d}" ${d === 7 ? "selected" : ""}>${d} days</option>`).join("")}</select></label><button class="btn" type="button" data-act="resync">Re-read</button><span class="sp"></span><button class="btn pri" type="button" data-act="applysync" id="applySync" disabled>Apply selected</button></div>`);
  readSync();
}
async function readSync() {
  const note = $("#syncNote"), list = $("#syncList"), ap = $("#applySync"); ap.disabled = true; list.innerHTML = ""; note.textContent = "Reading your recent application emails…";
  try {
    const d = $("#syncDays").value;
    const r = await S.mcp.callTool("Gmail", "search_threads", { query: `newer_than:${d}d -in:sent (from:${ATS} OR subject:(application OR bewerbung OR interview OR candidacy OR "your application" OR assessment OR offer))`, pageSize: 50, view: "THREAD_VIEW_MINIMAL" });
    const th = (payloadOf(r) || {}).threads || [], seen = new Set(S.meta.seen || []);
    const mails = th.filter(t => !seen.has(t.id)).map(t => { const m = (t.messages || []).slice(-1)[0] || {}; const dn = (m.addressDisplayNames || []).find(x => x.emailAddress === m.sender); return { threadId: t.id, date: (m.date || "").slice(0, 10), from: (dn ? dn.displayName + " " : "") + "<" + (m.sender || "") + ">", subject: m.subject || t.subject || "", snippet: (m.snippet || t.snippet || "").slice(0, 300) }; });
    if (!mails.length) { note.textContent = th.length ? "Every recent email is already in your CRM." : "No application emails in this period."; return; }
    note.textContent = `Claude is matching ${plural(mails.length, "email")} to your pipeline…`;
    const open = apps().filter(a => a.stage !== "wishlist").slice(0, 400).map(a => ({ id: a.id, company: a.company, role: a.role, stage: a.stage }));
    const res = await S.sample.json(`You update a job-search CRM from emails. Today is ${today()}.\nEXISTING applications:\n${JSON.stringify(open)}\n\nEMAILS:\n${JSON.stringify(mails)}\n\nFor each email choose: "new" (confirmation for a company and role not in the list), "update" (news on an existing one: rejection → rejected, interview invite → interview, assessment or questionnaire or video screen → screening, offer → offer, position filled → closed, plain confirmation → keep its stage; give appId), or "ignore" (alerts, newsletters, anything else).\nReply JSON only: {"items":[{"threadId":"","action":"new|update|ignore","appId":"","company":"","role":"","stage":"applied|screening|interview|offer|rejected|closed","contact":"a real person's name or empty","date":"YYYY-MM-DD","summary":"max 15 words, include any deadline"}]}`, { modelTier: "default" });
    const items = (res.items || []).filter(i => i.action !== "ignore" && mails.some(m => m.threadId === i.threadId));
    S.sync = { items, all: mails.map(m => m.threadId) }; ap.disabled = false;
    if (!items.length) { note.textContent = `Nothing new: the ${plural(mails.length, "email")} were alerts or newsletters.`; ap.textContent = "Mark as read"; return; }
    note.textContent = `${plural(items.length, "update")} found. Untick anything that looks wrong.`;
    list.innerHTML = items.map((i, n) => { const ex = i.appId && S.apps[i.appId]; return `<label><input type="checkbox" checked id="sy${n}"><span><b>${i.action === "new" ? "New · " : ""}${esc(ex ? ex.company : i.company)}</b> <span class="pill dot" style="--c:${SC[i.stage] || "#888"}">${esc(SN[i.stage] || i.stage)}</span><br><span class="note">${esc(i.summary)} · ${esc(fmt(i.date))}</span></span></label>`; }).join("");
  } catch (e) { note.textContent = "Sync failed: " + aiErr(e); }
}
async function applySync() {
  const { items = [], all = [] } = S.sync || {}, A = {};
  items.forEach((i, n) => { if (!$("#sy" + n)?.checked) return; const st = SN[i.stage] ? i.stage : "applied", d = i.date || today();
    if (i.action === "update" && S.apps[i.appId]) { const o = A[i.appId] || { ...S.apps[i.appId], log: [...(S.apps[i.appId].log || [])] }; if (o.stage !== st && st !== "applied") { o.stage = st; if (MOVED.includes(st)) o.everScreen = true; } o.log.push({ d, t: i.summary, k: "mail" }); o.lastTouch = d; o.notes = ((o.notes || "") + "\n" + d + ": " + i.summary).trim(); if (i.contact && !o.contact) o.contact = i.contact; A[i.appId] = o; }
    else if (i.action === "new") A[uid("g_")] = { company: i.company || "Unknown", role: i.role || "", stage: st, applied: d, contact: i.contact || "", notes: d + ": " + i.summary, log: [{ d, t: i.summary, k: "mail" }], lastTouch: d }; });
  closeModal(); await saveMany("apps", A); await saveMeta({ seen: [...new Set([...(S.meta.seen || []), ...all])].slice(-600), lastSync: new Date().toISOString() });
  toast(`Applied ${plural(Object.keys(A).length, "update")}`);
}

/* command palette */
function palette() {
  modal(`<div class="pal"><input id="palQ" placeholder="Search people, companies, actions…" aria-label="Search" autocomplete="off" data-focus><ul id="palL" role="listbox"></ul></div>`, "");
  let sel = 0, items = [];
  const acts = [
    ["New application", "add", I.plus, "N"], ["New person", "newperson", I.people, "P"],
    ...VIEWS.map(([k, n]) => ["Go to " + n, "go:" + k, I.go, String(VIEWS.findIndex(v => v[0] === k) + 1)]),
    ["Data and sync", "data", I.data, ""], ...(S.mcp ? [["Sync from Gmail", "sync", I.mail, ""]] : []), ["Keyboard shortcuts", "keys", I.key, "?"],
    ["Your profile", "profile", I.doc, ""], ["Email templates", "templates", I.mail, ""], ["Download calendar", "ics", I.cal, ""],
    ["Theme: system", "theme:system", I.data, ""], ["Theme: light", "theme:light", I.data, ""], ["Theme: dark", "theme:dark", I.data, ""],
  ];
  const draw = () => {
    const q = $("#palQ").value.trim().toLowerCase();
    const A = apps().filter(a => !q || (a.company + " " + a.role + " " + docText(a)).toLowerCase().includes(q)).slice(0, q ? 8 : 4).map(a => ({ g: "Applications", h: av(a.company), t: a.company, s: SN[a.stage], run: () => { closeModal(); openApp(a.id); } }));
    const P = people().filter(c => !q || (c.name + " " + c.company).toLowerCase().includes(q)).slice(0, q ? 6 : 3).map(c => ({ g: "People", h: av(c.name, "round"), t: c.name, s: c.company, run: () => { closeModal(); openPerson(c.id); } }));
    const X = acts.filter(a => !q || a[0].toLowerCase().includes(q)).map(a => ({ g: "Actions", h: `<span class="ic">${a[2]}</span>`, t: a[0], s: a[3], run: () => { closeModal(); act(a[1]); } }));
    items = q ? [...A, ...P, ...X] : [...X.slice(0, 4), ...A, ...P];
    sel = Math.min(sel, Math.max(0, items.length - 1));
    let g = ""; $("#palL").innerHTML = items.map((it, i) => (it.g !== g ? `<li class="grp" role="presentation">${(g = it.g)}</li>` : "") + `<li role="option" id="po${i}" aria-selected="${i === sel}" data-i="${i}">${it.h}<span>${esc(it.t)}</span><small>${esc(it.s || "")}</small></li>`).join("") || '<li class="grp">No matches</li>';
    $("#palQ").setAttribute("aria-activedescendant", "po" + sel); $("#po" + sel)?.scrollIntoView({ block: "nearest" });
  };
  $("#palQ").oninput = () => { sel = 0; draw(); };
  $("#palQ").onkeydown = e => { if (e.key === "ArrowDown") { sel = (sel + 1) % items.length; draw(); e.preventDefault(); } else if (e.key === "ArrowUp") { sel = (sel - 1 + items.length) % items.length; draw(); e.preventDefault(); } else if (e.key === "Enter") { items[sel]?.run(); e.preventDefault(); } };
  $("#palL").onclick = e => { const li = e.target.closest("[data-i]"); if (li) items[+li.dataset.i].run(); };
  draw();
}
function profileModal() {
  modal(`<form class="bd" id="profF"><h2>Your profile</h2><p class="note" style="margin:0">Paste your CV, or list your skills, tools, languages and industries. It is compared with each job post to give a fit score, and Claude uses it for cover letters and prep. It stays ${S.mode === "web" ? "in this browser" : "in your Claude account"}.</p><textarea name="p" style="min-height:240px" data-focus placeholder="Product and growth generalist. B2B SaaS, partnerships, performance marketing (Google Ads, Meta Ads), SQL, Figma, Notion, HubSpot. German B2, English fluent…">${esc(S.meta.profile || "")}</textarea></form><div class="ft"><button class="btn" type="button" data-act="closemodal">Cancel</button><button class="btn pri" type="submit" form="profF">Save</button></div>`);
  $("#profF").onsubmit = e => { e.preventDefault(); const v = String(new FormData(e.target).get("p")).trim().slice(0, 20000); closeModal(); saveMeta({ profile: v }); toast("Profile saved"); };
}
function templatesModal() {
  let L = templates().map(t => ({ ...t }));
  const draw = () => {
    modal(`<form class="bd" id="tplF"><h2>Email templates</h2><p class="note" style="margin:0">Use {first}, {company}, {role}, {applied} and {me}. They fill in from the record you're on.</p>
    ${L.map((t, i) => `<div class="panel stack" style="padding:16px;gap:10px"><div class="f2">${`<label class="f">Name<input name="n${i}" value="${esc(t.n)}"></label><label class="f">Subject<input name="s${i}" value="${esc(t.s)}"></label>`}</div><label class="f">Message<textarea name="b${i}" style="min-height:120px">${esc(t.b)}</textarea></label><div><button class="btn sm ghost" type="button" data-tpl-del="${i}">Remove</button></div></div>`).join("")}
    <div><button class="btn" type="button" data-tpl-add>Add a template</button></div></form>
    <div class="ft"><button class="btn ghost" type="button" data-tpl-reset>Reset to defaults</button><span class="sp"></span><button class="btn" type="button" data-act="closemodal">Cancel</button><button class="btn pri" type="submit" form="tplF">Save</button></div>`);
    const f = $("#tplF"), read = () => { const d = new FormData(f); L = L.map((t, i) => ({ n: String(d.get("n" + i) || "").trim() || "Untitled", s: String(d.get("s" + i) || ""), b: String(d.get("b" + i) || "") })); };
    f.onsubmit = e => { e.preventDefault(); read(); closeModal(); saveMeta({ templates: L }); toast("Templates saved"); };
    $("#modalRoot").querySelector("[data-tpl-add]").onclick = () => { read(); L.push({ n: "New template", s: "", b: "Hi {first},\n\n" }); draw(); };
    $("#modalRoot").querySelectorAll("[data-tpl-del]").forEach(b => b.onclick = () => { read(); L.splice(+b.dataset.tplDel, 1); draw(); });
    $("#modalRoot").querySelector("[data-tpl-reset]").onclick = () => { L = DEFAULT_TEMPLATES.map(t => ({ ...t })); draw(); };
  };
  draw();
}
function icsEvents(onlyId) {
  const E = [], esc2 = s => String(s || "").replace(/[\\;,]/g, m => "\\" + m).replace(/\r?\n/g, "\\n");
  const fold = line => { const out = []; let rest = line; while (rest.length > 73) { out.push(rest.slice(0, 73)); rest = " " + rest.slice(73); } out.push(rest); return out.join("\r\n"); };
  // alarm: "day-before" for interviews, "morning" (9am on the day) for the rest.
  const add = (uidv, d, title, desc, alarm, url) => {
    if (!d) return;
    const day = d.replace(/-/g, ""), nx = plus(d, 1).replace(/-/g, "");
    const trigger = alarm === "day-before" ? "-P1D" : "PT9H";
    E.push([`BEGIN:VEVENT`, `UID:${uidv}@jx-crm`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
      `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${nx}`, `SUMMARY:${esc2(title)}`,
      desc ? `DESCRIPTION:${esc2(desc)}` : "", okUrl(url) ? `URL:${url}` : "",
      `BEGIN:VALARM`, `ACTION:DISPLAY`, `DESCRIPTION:${esc2(title)}`, `TRIGGER;RELATED=START:${trigger}`, `END:VALARM`,
      `END:VEVENT`].filter(Boolean).map(fold).join("\r\n"));
  };
  const t = today(), done = new Set();
  const addOnce = (uidv, ...rest) => { if (done.has(uidv)) return; done.add(uidv); add(uidv, ...rest); };
  for (const a of apps()) {
    if (onlyId && a.id !== onlyId) continue;
    if (a.interview && a.interview >= t) addOnce("iv-" + a.id, a.interview, `Interview: ${a.company}`, [a.role, a.contact && "Contact: " + a.contact].filter(Boolean).join("\n"), "day-before", a.url);
    if (onlyId || !ACTIVE.includes(a.stage)) continue;
    if (a.followUp) addOnce("fu-" + a.id, a.followUp < t ? t : a.followUp, `Follow up: ${a.company}`, a.role || "", "morning", a.url);
    // Computed follow-up: no reply 11 days after applying, or a task waiting
    // in screening. These show on Today, so they belong in the calendar too.
    const x = nextFor(a);
    if (x && x.k !== "ok" && !a.followUp && !(a.interview && a.interview >= t))
      addOnce("nudge-" + a.id, x.d < t ? t : x.d, `${x.t}: ${a.company}`, a.role || "", "morning", a.url);
  }
  if (!onlyId) {
    for (const x of openTasks()) if (x.t.due) addOnce("t-" + x.t.id, x.t.due < t ? t : x.t.due, x.t.t, x.name, "morning");
    for (const c of people()) {
      const d = nextTouch(c);
      if (d && c.every) addOnce("kit-" + c.id, d < t ? t : d, `Keep in touch: ${c.name}`, [c.title, c.company].filter(Boolean).join(", "), "morning");
      const bd = birthdayIn(c);
      if (bd != null && bd <= 30) addOnce("bd-" + c.id, plus(t, bd), `Birthday: ${c.name}`, c.company || "", "day-before");
    }
  }
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Jx CRM//EN\r\nCALSCALE:GREGORIAN\r\n${E.join("\r\n")}${E.length ? "\r\n" : ""}END:VCALENDAR\r\n`;
}
function keysModal() {
  modal(`<div class="bd"><h2>Keyboard shortcuts</h2><div class="keys">${[["⌘ K or /", "Search and commands"], ["N", "New application"], ["P", "New person"], ["1 2 3 4", "Today, Pipeline, People, Insights"], ["B", "Board or table (Pipeline)"], ["D", "Cycle theme: system, light, dark"], ["Esc", "Close"], ["?", "This list"]].map(([k, t]) => `<span>${k.split(" ").map(x => x === "or" ? "or" : `<kbd>${x}</kbd>`).join(" ")}</span><span>${t}</span>`).join("")}</div></div><div class="ft"><button class="btn" type="button" data-act="closemodal" data-focus>Close</button></div>`);
}
function goalModal() {
  modal(`<form class="bd" id="goalF"><h2>Weekly goal</h2><label class="f">Applications per week<input name="g" type="number" min="1" max="100" value="${+S.meta.goal || 10}" data-focus></label>${S.mode === "web" ? fld("name", "Your first name (for the greeting)", S.meta.name) : ""}</form><div class="ft"><button class="btn" type="button" data-act="closemodal">Cancel</button><button class="btn pri" type="submit" form="goalF">Save</button></div>`);
  $("#goalF").onsubmit = e => { e.preventDefault(); const f = new FormData(e.target); const p = { goal: Math.max(1, +f.get("g") || 10) }; if (f.has("name")) p.name = String(f.get("name")).trim(); closeModal(); saveMeta(p); };
}

/* ---------------- actions ---------------- */
async function act(a, el) {
  if (a.startsWith("go:")) { location.hash = a.slice(3); return; }
  if (a.startsWith("theme:")) { withTransition(() => setTheme(a.slice(6))); return; }
  switch (a) {
    case "add": return addModal();
    case "blankapp": closeModal(); return openApp(null);
    case "newperson": closeModal(); return openPerson(null);
    case "parse": return parsePaste(el);
    case "palette": return palette();
    case "keys": return keysModal();
    case "profile": return profileModal();
    case "templates": return templatesModal();
    case "ics": { const t = icsEvents(); const n = (t.match(/BEGIN:VEVENT/g) || []).length; if (!n) return toast("Nothing upcoming to add"); download(`jx-crm-${today()}.ics`, t, "text/calendar"); return toast(plural(n, "event") + " exported"); }
    case "icsone": return download(`interview-${(S.apps[S.drawer.id].company || "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ics`, icsEvents(S.drawer.id), "text/calendar");
    case "goal": return goalModal();
    case "data": return dataModal();
    case "sync": closeModal(); return syncModal();
    case "resync": return readSync();
    case "applysync": return applySync();
    case "notion": return importNotion(el);
    case "closemodal": return closeModal();
    case "closedrawer": return drawClose();
    case "closed": S.showClosed = !S.showClosed; return render();
    case "fresh": closeModal(); S.storageWarning = ""; { const old = { apps: S.apps, contacts: S.contacts, meta: S.meta }; await clearAll(true); S.meta.demo = false; webSave(); render(); setTimeout(() => { if (!Object.keys(S.apps).length) fileClear(); }, 7000); toast("Your CRM is empty and ready", () => { Object.assign(S, old); webSave(); render(); }); } return;
    case "demo": closeModal(); S.storageWarning = ""; await fileClear(); Object.assign(S, demoData()); webSave(); render(); return toast("Sample data loaded");
    case "export": {
      const { demo, ...meta } = S.meta;
      return (async () => {
        // Embed attached document files so the backup is complete.
        const files = {};
        for (const a of apps()) for (const d of docsOf(a)) if (d.fileId && !files[d.fileId]) {
          try { const b = await fileGet(d.fileId); if (b) files[d.fileId] = { name: d.fileName || "", type: d.fileType || b.type || "", data: await blobToB64(b) }; } catch {}
        }
        download(`jx-crm-backup-${today()}.json`, JSON.stringify({ app: "jx-crm", version: 3, exported: new Date().toISOString(), apps: S.apps, contacts: S.contacts, meta, files }, null, 2), "application/json");
        saveMeta({ lastBackup: today() });
        toast("Backup downloaded. It holds applications, people, documents" + (Object.keys(files).length ? " with their files" : "") + ", profile, templates and settings.");
      })();
    }
    case "corrupt": { const k = corruptKey(); if (k) download("jx-crm-unreadable-data.txt", localStorage.getItem(k) || "", "text/plain"); return; }
    case "exportcsv": { const cols = ["company", "role", "stage", "applied", "followUp", "interview", "contact", "contactEmail", "source", "location", "salary", "priority", "cvVersion", "cvTemplate", "coverLetterVersion", "url", "notes"];
      const val = (a, c) => c === "stage" ? SN[a.stage] : c === "cvVersion" ? cvLabel(a) : c === "cvTemplate" ? (primaryDoc(a)?.template || "") : c === "coverLetterVersion" ? (primaryDoc(a, "Cover letter")?.version || "") : a[c];
      const q = v => { let t = String(v ?? ""); if (/^\s*[=+\-@\t\r]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
      return download(`jx-crm-applications-${today()}.csv`, [cols.join(","), ...apps().map(a => cols.map(c => q(val(a, c))).join(","))].join("\n"), "text/csv"); }
    case "delete": {
      const D = S.drawer; if (!el.classList.contains("del-confirm")) { el.classList.add("del-confirm"); el.textContent = "Click again to delete"; return; }
      drawClose(); return remove(D.type === "app" ? "apps" : "contacts", D.id);
    }
    case "contacted": { const id = S.drawer.id, o = { ...S.contacts[id], log: [...(S.contacts[id].log || [])] }; o.last = today(); delete o.next; o.log.push({ d: today(), t: "Talked" }); await save("contacts", id, o); return toast(`Logged. Next reminder ${o.every ? rel(plus(today(), o.every)) : "not set"}`); }
    case "copyai": try { await navigator.clipboard.writeText(S.drawer.ai.text); toast("Copied"); } catch { toast("Select the text to copy it"); } return;
    case "gmaildraft": {
      const D = S.drawer, ai = D.ai; el.disabled = true;
      try { await S.mcp.callTool("Gmail", "create_draft", { to: [ai.to], subject: ai.subject, body: ai.body });
        const col = D.type === "app" ? "apps" : "contacts", o = { ...bucket(col)[D.id] }; o.log = [...(o.log || []), { d: today(), t: "Email draft saved in Gmail", k: "mail" }];
        if (D.type === "app" && (!o.followUp || o.followUp <= today())) o.followUp = plus(today(), 7);
        await save(col, D.id, o); toast("Saved in Gmail drafts. Not sent.");
      } catch (e) { el.disabled = false; toast("Gmail draft failed: " + (e.message || e.code || e)); }
      return;
    }
  }
}

/* ---------------- events ---------------- */
function bind() {
  document.addEventListener("click", e => {
    const t = e.target;
    const actEl = t.closest("[data-act]");
    if (actEl && !(actEl.classList.contains("modal") && t !== actEl) && !(actEl.classList.contains("scrim") && t !== actEl)) { e.preventDefault(); act(actEl.dataset.act, actEl); return; }
    const da = t.closest("[data-doc-act]"); if (da) { docAct(da.dataset.docAct, da.dataset.doc); return; }
    const tk = t.closest("[data-task]"); if (tk) { const on = tk.getAttribute("aria-checked") !== "true"; tk.setAttribute("aria-checked", on); setTimeout(() => toggleTask(...tk.dataset.task.split("|")), on && !reduceMotion() ? 280 : 0); return; }
    const tp = t.closest("[data-tpl]"); if (tp && S.drawer) { const D = S.drawer, isApp = D.type === "app", r = isApp ? S.apps[D.id] : S.contacts[D.id], link = isApp && r.contactId && S.contacts[r.contactId], m = fillTemplate(templates()[+tp.dataset.tpl], r, isApp); D.ai = { kind: "tpl", tpl: +tp.dataset.tpl, wait: false, mail: true, to: isApp ? (r.contactEmail || (link && link.email) || "") : (r.email || ""), subject: m.subject, body: m.body, text: "Subject: " + m.subject + "\n\n" + m.body }; drawRefresh(true); return; }
    const pt = t.closest("[data-ptag]"); if (pt) { S.ptag = pt.dataset.ptag; render(); return; }
    const ot = t.closest("[data-open-tab]"); if (ot && !ot.dataset.ai) { const ap = ot.closest("[data-app]") || ot, pe = ot.closest("[data-person]"); closeModal(); if (ot.dataset.app || ap.dataset.app) openApp(ot.dataset.app || ap.dataset.app); else if (ot.dataset.person || (pe && pe.dataset.person)) openPerson(ot.dataset.person || pe.dataset.person); if (S.drawer) { S.drawer.tab = ot.dataset.openTab; drawRefresh(true); } return; }
    if (ot && ot.dataset.ai && S.drawer) { S.drawer.tab = "claude"; runAI(ot.dataset.ai); return; }
    const ap = t.closest("[data-app]"); if (ap && !ap.classList.contains("card")) { closeModal(); openApp(ap.dataset.app); return; }
    const pe = t.closest("[data-person]"); if (pe) { openPerson(pe.dataset.person); return; }
    const tab = t.closest("[data-tab]"); if (tab) { S.drawer.tab = tab.dataset.tab; drawRefresh(true); $("#dBody")?.classList.add("swap"); $(".drawer [data-focus]")?.focus() || tab.focus(); return; }
    const ss = t.closest("[data-stage-set]"); if (ss) { const k = ss.dataset.stageSet; if (S.apps[S.drawer.id].stage !== k) moveStage(S.drawer.id, k); return; }
    const ai = t.closest("[data-ai]"); if (ai) { runAI(ai.dataset.ai); return; }
    const th = t.closest("[data-theme-set]"); if (th) { withTransition(() => setTheme(th.dataset.themeSet)); return; }
    const lay = t.closest("[data-layout]"); if (lay) { S.layout = lay.dataset.layout; render(); return; }
    const fil = t.closest("[data-filter]"); if (fil) { S.filter = fil.dataset.filter; render(); return; }
    const so = t.closest("[data-sort]"); if (so) { S.sort = so.dataset.sort; render(); return; }
  });
  document.addEventListener("submit", async e => {
    if (e.target.id === "docForm") { e.preventDefault(); saveDoc(e.target); return; }
    if (e.target.id === "taskForm") {
      e.preventDefault(); const f = e.target, v = f.t.value.trim(); if (!v) return;
      const D = S.drawer, col = D.type === "app" ? "apps" : "contacts", o = { ...bucket(col)[D.id] };
      o.tasks = [...(o.tasks || []), { id: uid("t"), t: v.slice(0, 200), due: f.due.value || "", done: false }];
      await save(col, D.id, o); drawRefresh(true); $("#taskForm input")?.focus(); return;
    }
    if (e.target.id !== "logForm") return; e.preventDefault();
    const v = e.target.t.value.trim(); if (!v) return;
    const D = S.drawer, col = D.type === "app" ? "apps" : "contacts", o = { ...bucket(col)[D.id] };
    o.log = [...(o.log || []), { d: today(), t: v }]; o.lastTouch = today(); if (col === "contacts") { o.last = today(); delete o.next; }
    if (col === "apps" && o.followUp && o.followUp <= today()) o.followUp = "";
    await save(col, D.id, o); drawRefresh(true); $("#logForm input")?.focus();
  });
  document.addEventListener("keydown", e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#modalRoot").innerHTML ? closeModal() : palette(); return; }
    if (e.key === "Escape") { if ($("#modalRoot").innerHTML) closeModal(); else if (S.drawer) drawClose(); return; }
    if (e.key === "Tab") {
      if ($("#modalRoot").innerHTML) { trapTab(e, $("#modalRoot .box")); return; }
      if (S.drawer && $(".drawer")) { trapTab(e, $(".drawer")); return; }
    }
    const row = e.target.closest?.("tr[data-app]");
    if (row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openApp(row.dataset.app); return; }
    if (typing || e.metaKey || e.ctrlKey || e.altKey || $("#modalRoot").innerHTML) return;
    if (e.key === "/") { e.preventDefault(); palette(); }
    else if (e.key === "n") { e.preventDefault(); openApp(null); }
    else if (e.key === "p") { e.preventDefault(); openPerson(null); }
    else if (e.key === "?") keysModal();
    else if (e.key === "b" && view() === "pipeline" && !S.drawer) { S.layout = S.layout === "board" ? "table" : "board"; render(); }
    else if (e.key === "d" && !S.drawer) { const order = ["system", "light", "dark"]; const next = order[(order.indexOf(getTheme()) + 1) % 3]; withTransition(() => setTheme(next)); toast("Theme: " + next); }
    else if (/^[1-4]$/.test(e.key) && !S.drawer) location.hash = VIEWS[+e.key - 1][0];
  });
  addEventListener("hashchange", () => { S.intro = true; render(); $("#view")?.focus({ preventScroll: true }); scrollTo(0, 0); });
}

/* ---------------- boot ---------------- */
async function boot() {
  setTheme(getTheme()); shell(); bind(); S.intro = true;
  const inClaude = !!(window.claude && window.claude.use);
  if (!inClaude) {
    S.mode = "web"; let j = webLoad();
    // refresh old sample data (pre-profile, or before document versions existed)
    if (j && j.meta && j.meta.demo && j.meta.demoVersion !== 3) j = null;
    if (j && j.corrupt) { Object.assign(S, { apps: {}, contacts: {}, meta: {} }); }
    else { Object.assign(S, j || demoData()); if (!j) webSave(); }
    S.ready = true; render();
    fetch("/api/ai").then(r => r.ok ? r.json() : null).then(j => { if (j && j.ok) { S.ai = true; render(); } }).catch(() => {});
    return;
  }
  S.mode = "claude";
  claude.use("sample").then(s => { if (s) { S.sample = s; S.ai = true; render(); } });
  claude.use("mcp").then(m => { if (m) { S.mcp = m; render(); } });
  const fallback = setTimeout(() => { if (!S.ready) { S.mode = "web"; Object.assign(S, webLoad() || { apps: {}, contacts: {}, meta: {} }); S.ready = true; render(); toast("Couldn't reach your CRM database. Showing this browser's copy."); } }, 10000);
  const db = await claude.use("db");
  if (!db) { clearTimeout(fallback); S.mode = "web"; Object.assign(S, webLoad() || { apps: {}, contacts: {}, meta: {} }); S.ready = true; render(); return; }
  S.db = db; let got = 0;
  const done = () => { if (++got >= 3 && !S.ready) { clearTimeout(fallback); S.ready = true; render(); } };
  const sub = (col, fn) => db.collection(col).onSnapshot(snap => { const m = {}; snap.docs.forEach(d => m[d.id] = d.data()); fn(m); if (S.ready) render(); else done(); }, e => { toast("Database error: " + (e.message || e.code || e)); done(); });
  sub("apps", m => S.apps = m);
  sub("contacts", m => S.contacts = m);
  sub("meta", m => S.meta = { ...(m.sync || {}), ...(m.prefs || {}) });
}
boot();
