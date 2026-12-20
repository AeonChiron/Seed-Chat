
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const API = "http://127.0.0.1:11434";
// huihui-ai's own Ollama builds: same model as the Hugging Face repo, but as single downloads
// (every file in the Hugging Face repo is split in parts, which Ollama can't pull).
const CTX = 32768;
// Model downloads before 0.35.0 have a path traversal flaw (CVE-2026-103663).
const MIN_OLLAMA = "0.35.0";
const verLt = (a, b) => {
  const pa = String(a).split(/[.-]/).map((x) => parseInt(x, 10) || 0), pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== pb[i]) return (pa[i] || 0) < pb[i]; }
  return false;
};
const isLocalHost = (h) => !h || /^(https?:\/\/)?(127\.0\.0\.1|localhost|\[?::1\]?)(:\d+)?\/?$/i.test(h.trim());

const store = {
  get(k, d) { try { const v = localStorage.getItem("seedchat." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("seedchat." + k, JSON.stringify(v)); } catch {} },
};

const S = {
  ready: false, ollamaHost: "", ollamaPath: null, ollamaOn: false, ollamaVersion: "",
  models: [], model: store.get("model", null), think: store.get("think", true), noThink: store.get("noThink", {}),
  chats: [], current: null, busy: false, proc: null, hw: null, pulling: null,
};

/* ---------- local helpers ---------- */
// Seed Chat's own tiny server (server.ps1) answers on this same address. Every call carries
// X-Seed so other websites open in your browser can't use it.
// server.ps1 swaps in a random secret here when it sends the page.
const TOKEN = "__SEED_TOKEN__";
const local = (path, opts = {}) => fetch(path, { ...opts, headers: { "X-Seed": TOKEN, ...(opts.headers || {}) } });
async function getJSON(path) {
  const r = await fetch(API + path, { signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
function postStream(path, body, onLine) {
  const ctrl = new AbortController();
  const proc = { kill: () => { ctrl.abort(); return Promise.resolve(); } };
  const done = (async () => {
    let errText = "";
    try {
      const r = await fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctrl.signal });
      if (!r.body) return { code: r.ok ? 0 : r.status, errText: r.ok ? "" : await r.text() };
      const reader = r.body.getReader(), dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true }); let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (line) { try { onLine(JSON.parse(line)); } catch {} }
        }
      }
      if (buf.trim()) { try { onLine(JSON.parse(buf.trim())); } catch {} }
      return { code: r.ok ? 0 : r.status, errText };
    } catch (e) { return { code: -1, errText: e.name === "AbortError" ? "stopped" : e.message }; }
  })();
  return { proc, done };
}

/* ---------- ollama ---------- */
async function refreshOllama() {
  try { const v = await getJSON("/api/version"); S.ollamaOn = true; S.ollamaVersion = v.version || ""; }
  catch { S.ollamaOn = false; }
  S.outdated = S.ollamaOn && !!S.ollamaVersion && verLt(S.ollamaVersion, MIN_OLLAMA);
  if (S.ollamaOn) {
    try { const t = await getJSON("/api/tags"); S.models = (t.models || []).map((m) => ({ name: m.name, size: m.size })); } catch { S.models = []; }
    if (!S.model && S.models.length) setModel(S.models[0].name);
  }
  renderStatus(); renderModelName();
}
async function startOllama() {
  await local("/api/start-ollama", { method: "POST" }).catch(() => {});
  for (let i = 0; i < 15 && !S.ollamaOn; i++) { await new Promise((r) => setTimeout(r, 1000)); await refreshOllama(); }
}

/* ---------- hardware (read by server.ps1, nothing leaves the PC) ---------- */
async function readHardware() {
  const out = { totalGB: null, freeGB: null, gpu: "", vramGB: 0, drive: "C", diskFreeGB: null };
  try {
    const j = await (await local("/api/hw")).json();
    out.totalGB = j.totalGB; out.freeGB = j.freeGB; out.drive = j.drive; out.diskFreeGB = j.diskFreeGB;
    out.gpu = [].concat(j.gpus || []).join(", ");
    const v = [].concat(j.vram || []).map(Number).filter((x) => x > 0);
    if (v.length) out.vramGB = Math.round(Math.max(...v) / 1073741824 * 10) / 10;
    if (j.nvidia) {
      const [name, mb] = String(j.nvidia).split(",").map((s) => s.trim());
      if (name && Number(mb)) { out.gpu = name; out.vramGB = Math.round(Number(mb) / 1024 * 10) / 10; }
    }
    S.ollamaPath = j.ollama || null;
    S.ollamaHost = j.ollamaHost || "";
  } catch {}
  return out;
}

/* ---------- chats, saved next to the app in data\chats.json ---------- */
async function loadChats() {
  try { const r = await local("/api/chats"); S.chats = r.ok ? await r.json() : []; }
  catch { S.chats = []; }
  if (!Array.isArray(S.chats)) S.chats = [];
  renderList();
}
let saveTimer = 0;
function saveChats() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const clean = S.chats.map((c) => ({ ...c, messages: c.messages.map(({ _node, ...m }) => m) }));
    local("/api/chats", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(clean) })
      .then((r) => { if (!r.ok) throw new Error(); })
      .catch(() => { $("statusText").textContent = "Couldn't save chats. Is the Seed Chat window still open?"; });
  }, 400);
}

/* ---------- rendering ---------- */
const purifyOk = typeof window.DOMPurify !== "undefined" && typeof window.marked !== "undefined";
if (purifyOk) {
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") {
      const h = node.getAttribute("href") || "";
      if (!h.startsWith("https://")) node.removeAttribute("href");
    }
  });
}
const MD_CSS = `:host{display:block;color:#eceef5;font:1.0625rem/1.7 "Geist Variable","Segoe UI",system-ui,sans-serif}
p{margin:0 0 .8em}p:last-child{margin-bottom:0}h1,h2,h3{font-weight:600;letter-spacing:-.01em;margin:1.1em 0 .4em;line-height:1.3}
h1{font-size:1.3em}h2{font-size:1.15em}h3{font-size:1.02em}ul,ol{margin:0 0 .8em;padding-left:1.3em}li{margin:.2em 0}
code{font-family:"Cascadia Code",Consolas,monospace;font-size:.88em;background:rgba(255,255,255,.07);padding:.1em .35em;border-radius:0.375rem}
pre{background:rgba(8,9,14,.85);border:1px solid rgba(255,255,255,.08);border-radius:0.875rem;padding:0.875rem 1rem;overflow:auto;margin:0 0 .8em}
pre code{background:none;padding:0;font-size:.86em}a{color:#a9bcff}blockquote{margin:0 0 .8em;padding-left:0.75rem;border-left:2px solid rgba(255,255,255,.15);color:#a6abbd}
table{border-collapse:collapse;margin:0 0 .8em}td,th{border:1px solid rgba(255,255,255,.1);padding:0.375rem 0.625rem;text-align:left}hr{border:0;border-top:1px solid rgba(255,255,255,.1)}
.code{position:relative;margin:0 0 .8em}.code pre{margin:0;padding-top:2.25rem}
.code .bar{position:absolute;top:0;left:0;right:0;display:flex;justify-content:space-between;align-items:center;padding:0.375rem 0.5rem 0 1rem;font-size:.78rem;color:#8b91a4}
.code button{font:600 .78rem/1 inherit;font-family:inherit;color:#c9cddb;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);border-radius:999px;padding:.35rem .7rem;cursor:pointer}
.code button:hover{background:rgba(255,255,255,.14);color:#fff}`;
function setMarkdown(host, text) {
  const root = host.shadowRoot || host.attachShadow({ mode: "open" });
  if (!purifyOk) { root.textContent = text; return; }
  const html = DOMPurify.sanitize(marked.parse(text || ""), {
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "iframe", "img"],
    FORBID_ATTR: ["style", "color", "bgcolor"],
  });
  root.innerHTML = `<style>${MD_CSS}</style>` + html;
  // A Copy button on every code block (added after cleaning, so it isn't model content).
  for (const pre of root.querySelectorAll("pre")) {
    const wrap = document.createElement("div"); wrap.className = "code";
    const bar = document.createElement("div"); bar.className = "bar";
    const lang = (pre.querySelector("code")?.className.match(/language-([\w+-]+)/) || [])[1] || "code";
    const name = document.createElement("span"); name.textContent = lang;
    const cp = document.createElement("button"); cp.textContent = "Copy";
    cp.onclick = () => navigator.clipboard.writeText(pre.innerText).then(() => { cp.textContent = "Copied"; setTimeout(() => (cp.textContent = "Copy"), 1400); }).catch(() => {});
    bar.append(name, cp); pre.replaceWith(wrap); wrap.append(bar, pre);
  }
}

function renderStatus() {
  const dot = $("statusDot"), t = $("statusText");
  dot.className = "dot";
  if (!S.ready) { dot.classList.add("bad"); t.textContent = "Seed Chat's helper isn't running"; return; }
  if (!S.ollamaPath) { dot.classList.add("bad"); t.textContent = "Ollama isn't installed"; return; }
  if (!S.ollamaOn) { dot.classList.add("bad"); t.textContent = "Ollama isn't running"; return; }
  dot.classList.add("ok"); t.textContent = `Ollama is running`;
}
function shortName(n) { return n.replace(/^hf\.co\/[^/]+\//, "").replace(/^huihui_ai\//, "Huihui ").replace(/-GGUF:/i, " ").replace(/:35b-a3b-/, " 35B ").replace(/:latest$/, ""); }
// "huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q3_K_XL" -> pill "Qwen4-abliterated", message box "Qwen4"
const pillName = (n) => n.replace(/^.*\//, "").replace(/:latest$/, "").replace(/:.*$/, "");
const tinyName = (n) => pillName(n).split(/[-_]/)[0];
function renderModelName() {
  $("modelName").textContent = S.model ? pillName(S.model) : "Pick a model";
  $("modelBtn").title = S.model ? shortName(S.model) : "Pick a model";
  $("input").placeholder = S.model ? `Message ${tinyName(S.model)}` : "Ask anything";
  const noThink = S.model && S.noThink[S.model];
  $("thinkBtn").setAttribute("aria-pressed", String(S.think && !noThink));
  $("thinkBtn").disabled = !!noThink;
  $("thinkBtn").title = noThink ? "This model can't think before answering" : "Let the model think before it answers";
}
function setModel(name) { S.model = name; store.set("model", name); renderModelName(); }

function renderList() {
  const list = $("list"); list.replaceChildren();
  const chats = [...S.chats].sort((a, b) => b.updated - a.updated);
  if (!chats.length) { list.append(el("div", "list-empty", "Your chats show up here.")); return; }
  for (const c of chats) {
    const row = el("div", "chat-item" + (S.current && S.current.id === c.id ? " on" : ""));
    const t = el("button", "t", c.title || "New chat"); t.onclick = () => openChat(c.id);
    const x = el("button", "x"); x.setAttribute("aria-label", `Delete "${c.title}"`);
    x.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="m3 3 6 6M9 3 3 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
    x.onclick = (e) => { e.stopPropagation(); deleteChat(c.id); };
    row.append(t, x); list.append(row);
  }
}

function msgNode(m) {
  if (m.role === "user") {
    const row = el("div", "u-row msg-in");
    const bubble = el("div", "msg-user", m.content);
    const acts = el("div", "u-actions");
    const cp = el("button", null, "Copy");
    cp.onclick = () => navigator.clipboard.writeText(m.content).then(() => { cp.textContent = "Copied"; setTimeout(() => (cp.textContent = "Copy"), 1400); }).catch(() => {});
    const ed = el("button", null, "Edit"); ed.title = "Change this message and ask again";
    ed.onclick = () => startEdit(m);
    acts.append(cp, ed); row.append(bubble, acts);
    return row;
  }
  const wrap = el("div", "msg-ai msg-in");
  const avatar = el("div", "ai-avatar"); avatar.setAttribute("aria-hidden", "true");
  const col = el("div", "ai-col");
  const head = el("div", "ai-head");
  const who = el("span", "ai-name", m.model ? tinyName(m.model) : "Model");
  const state = el("span", "ai-state");
  head.append(who, state);
  const live = el("button", "ai-live");
  const liveLabel = el("span", "ai-live-label", "Thinking");
  const livePrev = el("span", "ai-live-prev");
  live.append(liveLabel, livePrev);
  live.onclick = () => wrap.classList.toggle("open");
  const dots = el("div", "dots"); dots.append(el("i"), el("i"), el("i")); dots.setAttribute("aria-label", "Waiting for the reply");
  const toggle = el("button", "steps-toggle");
  toggle.onclick = () => wrap.classList.toggle("open");
  const steps = el("div", "steps", m.thinking || "");
  const body = el("div", "body");
  const meta = el("div", "meta");
  col.append(head, live, dots, toggle, steps, body, meta);
  wrap.append(avatar, col);
  wrap._parts = { state, live, livePrev, dots, toggle, steps, body, meta };
  updateAi(wrap, m);
  return wrap;
}
function updateAi(wrap, m) {
  const { state, live, livePrev, dots, toggle, steps, body, meta } = wrap._parts;
  const streaming = !m.done && !m.error;
  wrap.classList.toggle("streaming", streaming);
  const thinkingNow = streaming && m.thinking && !m.content;
  live.hidden = !thinkingNow;
  dots.hidden = !(streaming && !m.thinking && !m.content);
  state.textContent = streaming ? (m.content ? "writing" : m.thinking ? "thinking" : "") : "";
  if (thinkingNow) livePrev.textContent = m.thinking.slice(-220).replace(/\s+/g, " ").trim();
  toggle.hidden = !m.thinking || thinkingNow;
  if (m.thinking) {
    toggle.textContent = m.thinkSecs != null ? `Thought for ${m.thinkSecs}s` : "Thinking";
    steps.textContent = m.thinking;
  }
  body.hidden = !m.content && !m.error;
  if (m.error) { body.className = "body err"; body.textContent = m.error; }
  else setMarkdown(body, m.content);
  meta.replaceChildren();
  if (m.done && !m.error) {
    if (m.content) {
      const cp = el("button", null, "Copy");
      cp.onclick = () => navigator.clipboard.writeText(m.content).then(() => { cp.textContent = "Copied"; setTimeout(() => (cp.textContent = "Copy"), 1400); }).catch(() => {});
      meta.append(cp);
      if (localVoices().length) {
        const say = el("button", null, "Read aloud");
        say.onclick = () => readAloud(m.content, say);
        meta.append(say);
      }
    }
    if (S.current) {
      const br = el("button", null, "Side chat"); br.title = "Continue from here in a new chat. This chat stays as it is.";
      br.onclick = () => branchFrom(m); meta.append(br);
    }
  }
  if (m.done && S.current && S.current.messages.at(-1) === m) {
    const again = el("button", null, "Retry"); again.title = "Ask again (Alt+R)";
    again.onclick = retryLast; meta.append(again);
  }
  if (m.done && !m.error) {
    const info = el("span", "meta-info");
    info.textContent = [m.stopped ? "Stopped" : "", m.tps ? `${m.tps} tokens/s` : ""].filter(Boolean).join("   ");
    if (info.textContent) meta.append(info);
  }
}

/* ---------- edit a message you sent ---------- */
function startEdit(m) {
  if (S.busy || !S.current) return;
  const i = S.current.messages.indexOf(m);
  if (i < 0) return;
  S.editIndex = i;
  const input = $("input"); input.value = m.content; autosize(); input.focus();
  $("editChip").hidden = false;
}
function cancelEdit() { S.editIndex = null; $("editChip").hidden = true; }
function renderThread() {
  const inner = $("threadInner"); inner.replaceChildren();
  if (!S.current) return;
  for (const m of S.current.messages) { const n = msgNode(m); m._node = n; inner.append(n); }
  scrollDown(true);
}
function scrollDown(force) {
  const t = $("thread");
  if (force || t.scrollHeight - t.scrollTop - t.clientHeight < 160) t.scrollTop = t.scrollHeight;
}

/* The message box always stays at the bottom; only the greeting and the chat swap above it. */
function placeComposer(chatting) {
  const comp = $("composer");
  if (comp.parentElement !== $("dockSlot")) $("dockSlot").append(comp);
  $("main").classList.toggle("chatting", chatting);
}
function openChat(id) {
  if (S.busy) return;
  S.current = S.chats.find((c) => c.id === id) || null;
  placeComposer(!!S.current); renderThread(); renderList();
  $("app").classList.remove("side-open");
  $("input").focus();
}
function newChat() {
  if (S.busy) return;
  S.current = null; placeComposer(false); renderThread(); renderList(); $("input").focus();
}
function deleteChat(id) {
  S.chats = S.chats.filter((c) => c.id !== id);
  if (S.current && S.current.id === id) { S.current = null; placeComposer(false); renderThread(); }
  saveChats(); renderList();
}

/* ---------- sending ---------- */
function autosize() { const t = $("input"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, parseFloat(getComputedStyle(t).maxHeight) || 240) + "px"; }
function setBusy(b) { S.busy = b; $("main").classList.toggle("busy", b); $("send").setAttribute("aria-label", b ? "Stop" : "Send"); }

async function send() {
  if (S.busy) { stop(); return; }
  const text = $("input").value.trim();
  if (!text) return;
  if (!S.ready || !S.ollamaOn) { openSetup(); return; }
  if (!S.model) { openModelMenu(); return; }

  if (!S.current) {
    S.current = { id: Date.now().toString(36), title: text.slice(0, 48), messages: [], updated: Date.now() };
    S.chats.push(S.current);
    placeComposer(true); renderThread();
  }
  const chat = S.current;
  if (S.editIndex != null && chat.messages[S.editIndex]) {
    for (const m of chat.messages.slice(S.editIndex)) m._node?.remove();
    chat.messages.length = S.editIndex;
    if (S.editIndex === 0) chat.title = text.slice(0, 48);
  }
  cancelEdit();
  const user = { role: "user", content: text };
  const ai = { role: "assistant", content: "", thinking: "", model: S.model, done: false };
  chat.messages.push(user, ai); chat.updated = Date.now();
  const inner = $("threadInner");
  user._node = msgNode(user); inner.append(user._node);
  ai._node = msgNode(ai); inner.append(ai._node);
  $("input").value = ""; autosize(); scrollDown(true); renderList();
  await runReply(chat, ai, S.think && !S.noThink[S.model]);
}

async function runReply(chat, ai, think) {
  setBusy(true);
  $("stripLabel").textContent = think ? "Thinking" : "Writing";
  $("stripSteps").hidden = !think;
  const history = chat.messages.filter((m) => m !== ai && !m.error).map((m) => ({ role: m.role, content: m.content }));
  const body = { model: ai.model, messages: history, stream: true, think, options: { num_ctx: CTX }, keep_alive: "30m" };
  let t0 = performance.now(), tFirstContent = null, frame = 0, errMsg = "";
  const paint = () => { frame = 0; updateAi(ai._node, ai); scrollDown(); };
  const { proc, done } = postStream("/api/chat", body, (j) => {
    if (j.error) { errMsg = j.error; return; }
    const m = j.message || {};
    if (m.thinking) ai.thinking += m.thinking;
    if (m.content) {
      if (tFirstContent == null) { tFirstContent = performance.now(); if (ai.thinking) ai.thinkSecs = Math.max(1, Math.round((tFirstContent - t0) / 1000)); $("stripLabel").textContent = "Writing"; }
      ai.content += m.content;
    }
    if (j.done && j.eval_count && j.eval_duration) ai.tps = Math.round(j.eval_count / (j.eval_duration / 1e9) * 10) / 10;
    if (!frame) frame = requestAnimationFrame(paint);
  });
  S.proc = proc;
  const res = await done;
  S.proc = null;
  // Known Ollama bug on RTX 50-series cards under Windows: loading sometimes crashes with this
  // error and works on the next try. Retry once by itself.
  if (errMsg && /shared object initialization failed/i.test(errMsg) && !ai.content && !ai._retried) {
    ai._retried = true; ai.thinking = ""; return runReply(chat, ai, think);
  }
  if (errMsg && /think/i.test(errMsg) && think && !ai.content) {
    S.noThink[ai.model] = true; store.set("noThink", S.noThink); renderModelName();
    ai.thinking = ""; return runReply(chat, ai, false);
  }
  if (errMsg) ai.error = `Ollama said: ${errMsg}` + (/shared object initialization failed/i.test(errMsg) ? "\nThis is a known Ollama bug on RTX 50-series cards. Close some apps to free memory and send again." : "") + (/architecture|unknown model|unsupported/i.test(errMsg) ? "\nYour Ollama may be too old for this model. Update it from ollama.com/download." : "");
  else if (!ai.content && !ai.stopped && res.code !== 0) ai.error = "Couldn't reach Ollama. Open Setup to check it's running.";
  if (ai.thinking && ai.thinkSecs == null) ai.thinkSecs = Math.max(1, Math.round((performance.now() - t0) / 1000));
  ai.done = true; chat.updated = Date.now();
  updateAi(ai._node, ai); setBusy(false); saveChats(); renderList();
}
function stop() {
  const last = S.current?.messages.at(-1);
  if (last) last.stopped = true;
  S.proc?.kill().catch(() => {});
}

/* ---------- model menu ---------- */
function openModelMenu() {
  const menu = $("modelMenu"), btn = $("modelBtn");
  menu.replaceChildren();
  if (!S.models.length) {
    menu.append(el("div", "empty", S.ollamaOn ? "No models yet. Download one in Models." : "Ollama isn't running. Open Setup."));
    const b = el("button", null, "Open Models"); b.onclick = () => { closeModelMenu(); openModels(); }; menu.append(b);
  }
  for (const m of S.models) {
    const b = el("button", m.name === S.model ? "on" : null);
    b.setAttribute("role", "option"); b.setAttribute("aria-selected", String(m.name === S.model));
    b.append(el("span", null, shortName(m.name)), el("span", "sz", (m.size / 1e9).toFixed(1) + " GB"));
    b.onclick = () => { setModel(m.name); closeModelMenu(); $("input").focus(); };
    menu.append(b);
  }
  menu.hidden = false;
  const r = btn.getBoundingClientRect(), h = menu.offsetHeight;
  const above = r.top - h - 8 > 8;
  menu.style.left = Math.min(r.left, innerWidth - menu.offsetWidth - 12) + "px";
  menu.style.top = (above ? r.top - h - 8 : r.bottom + 8) + "px";
  btn.setAttribute("aria-expanded", "true");
  (menu.querySelector("button.on") || menu.querySelector("button"))?.focus();
}
function closeModelMenu() { $("modelMenu").hidden = true; $("modelBtn").setAttribute("aria-expanded", "false"); }

/* ---------- setup sheet ---------- */
function row(dl, k, v) { dl.append(el("dt", null, k), el("dd", null, v)); }
async function openSetup() {
  $("sheetTitle").textContent = "Setup";
  $("sheetSub").textContent = "Everything here runs on your PC. Chats never leave it.";
  $("sheetBg").hidden = false;
  await renderSetup();
}
async function renderSetup() {
  const b = $("sheetBody"); b.replaceChildren();
  if (!S.ready) {
    const card = el("div", "card");
    card.append(el("div", null, "Seed Chat isn't running. Open it from the Seed Chat icon on your desktop or Start menu."));
    b.append(card); return;
  }
  b.append(el("p", "small", "Checking your PC…"));
  if (!S.hw) S.hw = await readHardware();
  await refreshOllama();
  b.replaceChildren();

  const hw = S.hw;
  b.append(el("h3", null, "Your PC"));
  const dl = el("dl", "rows");
  row(dl, "Memory", hw.totalGB ? `${hw.totalGB} GB total, ${hw.freeGB} GB free right now` : "Couldn't read");
  row(dl, "Graphics", hw.gpu ? `${hw.gpu}${hw.vramGB ? `, ${hw.vramGB} GB` : ""}` : "Couldn't read");
  row(dl, "Free disk", hw.diskFreeGB != null ? `${hw.diskFreeGB} GB on drive ${hw.drive}:` : "Couldn't read");
  b.append(dl);

  b.append(el("h3", null, "Ollama"));
  const oc = el("div", "card");
  if (!S.ollamaPath) {
    oc.append(el("div", null, "Ollama isn't installed. Get it, install it, then reopen this."));
    const a = el("a", "btn"); a.href = "https://ollama.com/download"; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Get Ollama"; a.style.cssText = "display:inline-flex;align-items:center;text-decoration:none";
    oc.append(a);
  } else if (!S.ollamaOn) {
    oc.append(el("div", null, "Ollama is installed but not running."));
    const btn = el("button", "btn", "Start Ollama");
    btn.onclick = async () => { btn.disabled = true; btn.textContent = "Starting…"; await startOllama(); renderSetup(); };
    oc.append(btn);
  } else {
    const exposed = !isLocalHost(S.ollamaHost);
    oc.append(el("div", null, `Running, version ${S.ollamaVersion}.` + (exposed ? "" : " It only listens on this PC.")));
    if (S.outdated) oc.append(el("div", "err", `This version has a known download flaw. Update to ${MIN_OLLAMA} or newer before downloading models.`));
    if (exposed) oc.append(el("div", "err", `OLLAMA_HOST is set to ${S.ollamaHost}, so other devices may be able to reach Ollama, which has no password. Remove that setting unless you meant it.`));
    if (S.outdated) {
      const a = el("a", "btn ghost"); a.href = "https://ollama.com/download"; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Update Ollama"; a.style.cssText = "display:inline-flex;align-items:center;text-decoration:none";
      oc.append(a);
    }
  }
  b.append(oc);

  b.append(el("h3", null, "App"));
  b.append(await appCard());

  b.append(el("h3", null, "Voice typing"));
  await voiceReady();
  b.append(voiceCard());

  b.append(el("h3", null, "Keyboard"));
  const keys = el("dl", "rows");
  for (const [k, v] of [["Enter", "Send"], ["Shift+Enter", "New line"], ["Ctrl+M", "Start or stop voice typing"], ["Esc", "Stop the reply, or close a panel"], ["Alt+R", "Retry the last reply"], ["Ctrl+N", "New chat"], ["Ctrl+K", "Pick a model"], ["/", "Jump to the message box"]]) row(keys, k, v);
  b.append(keys);

  b.append(el("h3", null, "Updates"));
  b.append(updateCard());
}
async function pull(id, bar, ptxt, btn) {
  btn.disabled = true; btn.textContent = "Downloading…";
  bar.parentElement.hidden = false;
  S.pulling = { id, bar, ptxt };
  let err = "";
  const { done } = postStream("/api/pull", { model: id, stream: true }, (j) => {
    if (j.error) { err = j.error; return; }
    const p = S.pulling;
    if (j.total && j.completed != null) {
      p.bar.style.width = (j.completed / j.total * 100).toFixed(1) + "%";
      p.ptxt.textContent = `${(j.completed / 1e9).toFixed(1)} of ${(j.total / 1e9).toFixed(1)} GB`;
    } else if (j.status) p.ptxt.textContent = j.status.charAt(0).toUpperCase() + j.status.slice(1);
  });
  const res = await done;
  const p = S.pulling; S.pulling = null;
  if (err || res.code !== 0) {
    p.ptxt.className = "err";
    const net = !err || /timeout|connection|reset|EOF|network|stopped/i.test(err);
    p.ptxt.textContent = `Download stopped. Ollama said: ${err || res.errText || "no answer"}.` + (net ? " Press Download to pick up where it left off." : "") +
      (/architecture|unsupported|unknown/i.test(err) ? " If it mentions the model type, update Ollama from ollama.com/download." : "");
    btn.disabled = false; btn.textContent = "Download";
    return;
  }
  await refreshOllama();
  setModel(id);
  toast(`Downloaded. ${pillName(id)} is now picked in the model menu.`, 5000);
  if (!$("sheetBg").hidden && $("sheetTitle").textContent === "Models") renderModels();
  else { p.ptxt.textContent = "Downloaded. It's now picked in the model menu."; btn.textContent = "Downloaded"; }
}

/* ---------- models page ---------- */
// Picked Dec 2026 from established makers, single-file Ollama downloads only.
// gb = download size from ollama.com. moe = only part of the model works per word, so it stays quick
// even when it doesn't fit on the graphics card.
const CATALOG = [
  // Normal models
  { kind: "normal", id: "gemma4:e2b-it-q4_K_M", name: "Gemma 4 E2B", maker: "Google", gb: 4.6, note: "Tiny and quick. Good for older PCs and laptops." },
  { kind: "normal", id: "gemma4:e4b-it-q4_K_M", name: "Gemma 4 E4B", maker: "Google", gb: 6.6, note: "Small all-rounder that also reads images." },
  { kind: "normal", id: "gemma4:12b-it-q4_K_M", name: "Gemma 4 12B", maker: "Google", gb: 8.0, note: "A step up in quality, still light." },
  { kind: "normal", id: "gpt-oss:20b", name: "gpt-oss 20B", maker: "OpenAI", gb: 14, moe: true, note: "OpenAI's open model. Strong reasoning for its size." },
  { kind: "normal", id: "gemma4:26b-a4b-it-q4_K_M", name: "Gemma 4 26B A4B", maker: "Google", gb: 18, moe: true, note: "Fast for its size: only 4B parameters work per word." },
  { kind: "normal", id: "qwen3.8:27b-q4_K_M", name: "Qwen 3.8 27B", maker: "Alibaba", gb: 18, trending: true, note: "One of the most downloaded models right now. Great at coding." },
  { kind: "normal", id: "gemma4:31b-it-q4_K_M", name: "Gemma 4 31B", maker: "Google", gb: 20, note: "Google's biggest Gemma 4 that runs at home." },
  { kind: "normal", id: "nemotron-3.5-lightning:30b-a3b-q4_K_M", name: "Nemotron 3.5 Lightning", maker: "NVIDIA", gb: 25, moe: true, trending: true, note: "Built for long tasks, with a 1M-word memory." },
  { kind: "normal", id: "qwen4:35b-a3b-q4_K_M", name: "Qwen 4 35B A3B", maker: "Alibaba", gb: 37, moe: true, trending: true, note: "Alibaba's newest. The original of the abliterated Qwen4." },
  { kind: "normal", id: "mistral-5-nano:95b-a7b-q4_K_M", name: "Mistral 5 Nano", maker: "Mistral", gb: 53, moe: true, trending: true, note: "Brand new and large. Needs a lot of memory." },
  // Abliterated (refusals removed) - all by huihui-ai, the best-known maker of these
  { kind: "abliterated", id: "huihui_ai/qwen3.5-abliterated:4B", name: "Qwen 3.5 4B", maker: "huihui-ai", gb: 3.3, note: "Smallest useful one. Runs on almost any PC." },
  { kind: "abliterated", id: "huihui_ai/gemma-4-abliterated:E4b-qat", name: "Gemma 4 E4B", maker: "huihui-ai", gb: 6.3, note: "Small, quick, reads images." },
  { kind: "abliterated", id: "huihui_ai/qwen3.5-abliterated:9b", name: "Qwen 3.5 9B", maker: "huihui-ai", gb: 6.6, note: "Good everyday pick for 8 GB graphics cards." },
  { kind: "abliterated", id: "huihui_ai/gemma-4-abliterated:12b", name: "Gemma 4 12B", maker: "huihui-ai", gb: 7.6, trending: true, note: "Part of huihui's most downloaded family (1.5M)." },
  { kind: "abliterated", id: "huihui_ai/gpt-oss-abliterated:20b", name: "gpt-oss 20B", maker: "huihui-ai", gb: 14, moe: true, note: "OpenAI's open model with refusals removed." },
  { kind: "abliterated", id: "huihui_ai/Qwen3.8-abliterated:27b", name: "Qwen 3.8 27B", maker: "huihui-ai", gb: 18, trending: true, note: "Strong coder. Very popular." },
  { kind: "abliterated", id: "huihui_ai/gemma-4-abliterated:31b", name: "Gemma 4 31B", maker: "huihui-ai", gb: 20, note: "Big Gemma, refusals removed." },
  { kind: "abliterated", id: "huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q3_K_XL", name: "Qwen 4 35B A3B", maker: "huihui-ai", gb: 32, moe: true, trending: true, note: "huihui's newest. The one you run now." },
  { kind: "abliterated", id: "huihui_ai/gemma-4-abliterated:48b", name: "Gemma 4 48B", maker: "huihui-ai", gb: 33, note: "The largest Gemma 4. Slow unless you have lots of memory." },
];
S.modelsTab = store.get("modelsTab", "normal");

// Rule of thumb: about 2 GB more than the download for a 32k-word conversation; keep 8 GB of RAM for Windows.
function fit(gb, moe, hw) {
  if (!hw || !hw.totalGB) return null;
  const vram = hw.vramGB || 0, room = vram + hw.totalGB - 8;
  if (gb + 2 <= vram) return { cls: "fast", label: "Fast on your PC" };
  if (gb + 2 <= room) return moe ? { cls: "ok", label: "Runs well on your PC" } : { cls: "slow", label: "Runs, but slowly" };
  return { cls: "no", label: "Too big for your PC" };
}
function ruleOfThumb(hw) {
  const c = el("div", "card rule");
  if (!hw || !hw.totalGB) { c.append(el("div", null, "Couldn't read this PC's memory, so the badges are missing. As a rule, pick a model whose download is a bit smaller than your graphics card's memory.")); return c; }
  const vram = hw.vramGB || 0, room = Math.max(0, Math.floor(vram + hw.totalGB - 10));
  c.append(el("div", "title", "Which size fits your PC"));
  const ul = el("ul", "rule-list");
  const li = (t) => ul.append(el("li", null, t));
  if (vram >= 4) li(`Up to about ${Math.max(1, Math.floor(vram - 2))} GB: fits on your graphics card (${hw.gpu ? hw.gpu.replace(/^NVIDIA GeForce /, "") : "GPU"}, ${vram} GB). Fastest.`);
  li(`Up to about ${room} GB: shares your graphics card and ${hw.totalGB} GB of RAM. Models marked "Runs well" stay quick because only part of them works at a time. The others get slow.`);
  li(`Bigger than ${room} GB: won't run on this PC.`);
  c.append(ul);
  c.append(el("div", "small", "Bigger models are smarter but slower. Close games and heavy apps before chatting so the model has room."));
  return c;
}
async function openModels() {
  $("sheetTitle").textContent = "Models";
  $("sheetSub").textContent = "Download models to your PC. They run here, offline.";
  $("sheetBg").hidden = false;
  await renderModels();
}
async function renderModels() {
  const b = $("sheetBody"); b.replaceChildren();
  if (!S.ready) { b.append(el("div", "card", "Seed Chat isn't running. Open it from the Seed Chat icon on your desktop or Start menu.")); return; }
  if (!S.hw) S.hw = await readHardware();
  await refreshOllama();
  b.replaceChildren();
  if (!S.ollamaOn) {
    const c = el("div", "card");
    c.append(el("div", null, S.ollamaPath ? "Ollama isn't running, so models can't be downloaded yet." : "Seed Chat needs Ollama to run models. It isn't installed yet."));
    const go = el("button", "btn", "Open Setup"); go.onclick = openSetup; c.append(go);
    b.append(c);
  }
  // Installed
  b.append(el("h3", null, "On your PC"));
  const mine = el("div", "models");
  if (!S.models.length) mine.append(el("div", "small", S.ollamaOn ? "No models yet. Pick one below." : "Start Ollama to see them."));
  for (const m of S.models) {
    const r = el("div", "mrow");
    const info = el("div", "minfo");
    info.append(el("div", "mname", pillName(m.name)), el("div", "mmeta", `${(m.size / 1e9).toFixed(1)} GB`));
    const use = el("button", "pill", m.name === S.model ? "In use" : "Use");
    use.disabled = m.name === S.model;
    use.onclick = () => { setModel(m.name); renderModels(); toast(`Now using ${pillName(m.name)}.`); };
    r.append(info, use); mine.append(r);
  }
  b.append(mine);

  b.append(ruleOfThumb(S.hw));

  // Recommended
  b.append(el("h3", null, "Recommended"));
  const tabs = el("div", "seg"); tabs.setAttribute("role", "tablist");
  for (const [k, label] of [["normal", "Normal"], ["abliterated", "Abliterated"]]) {
    const t = el("button", null, label); t.setAttribute("role", "tab"); t.setAttribute("aria-selected", String(S.modelsTab === k));
    t.onclick = () => { S.modelsTab = k; store.set("modelsTab", k); renderModels(); };
    tabs.append(t);
  }
  b.append(tabs);
  b.append(el("p", "small", S.modelsTab === "abliterated"
    ? "Abliterated models have their refusals removed, so they answer things the original would decline. All of these are by huihui-ai. Smallest first."
    : "Made by Google, OpenAI, Alibaba, NVIDIA and Mistral. Smallest first."));
  const list = el("div", "models");
  for (const c of CATALOG.filter((x) => x.kind === S.modelsTab).sort((a, b) => a.gb - b.gb)) {
    const r = el("div", "mrow");
    const info = el("div", "minfo");
    const top = el("div", "mname", c.name);
    if (c.trending) top.append(el("span", "tag", "Trending"));
    const f = fit(c.gb, c.moe, S.hw);
    const meta = el("div", "mmeta", `${c.maker}, ${c.gb} GB`);
    if (f) meta.append(el("span", "fit " + f.cls, f.label));
    info.append(top, meta, el("div", "mnote", c.note));
    const have = S.models.some((m) => m.name.toLowerCase() === c.id.toLowerCase());
    const right = el("div", "mact");
    const btn = el("button", have ? "pill" : "btn", have ? (S.model === c.id ? "In use" : "Use") : "Download");
    const prog = el("div", "progress"); const bar = el("i"); prog.append(bar); prog.hidden = true;
    const ptxt = el("div", "small");
    if (have) { btn.disabled = S.model === c.id; btn.onclick = () => { setModel(c.id); renderModels(); toast(`Now using ${c.name}.`); }; }
    else {
      const diskShort = S.hw?.diskFreeGB != null && S.hw.diskFreeGB < c.gb + 2;
      btn.disabled = !S.ollamaOn || S.outdated || diskShort || (!!S.pulling && S.pulling.id !== c.id) || f?.cls === "no";
      if (diskShort) ptxt.textContent = "Not enough free disk.";
      if (S.pulling && S.pulling.id === c.id) { btn.disabled = true; btn.textContent = "Downloading…"; prog.hidden = false; S.pulling.bar = bar; S.pulling.ptxt = ptxt; }
      btn.onclick = () => pull(c.id, bar, ptxt, btn);
    }
    right.append(btn);
    info.append(prog, ptxt);
    r.append(info, right); list.append(r);
  }
  b.append(list);
  b.append(el("p", "small", "Any model you add to Ollama yourself also shows up here and in the model menu."));
}

/* ---------- toast ---------- */
let toastTimer = 0;
function toast(text, ms = 4000) {
  const t = $("toast"); t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/* ---------- read aloud (Windows voices on this PC only) ---------- */
// Edge also lists "Online (Natural)" voices; those send text to Microsoft, so they're skipped.
const localVoices = () => { try { return speechSynthesis.getVoices().filter((v) => v.localService); } catch { return []; } };
try { speechSynthesis.onvoiceschanged = () => { if (S.current) renderThread(); }; } catch {}
function plainText(md) {
  return md.replace(/```[\s\S]*?```/g, " (code) ").replace(/`([^`]+)`/g, "$1").replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_#>|~]+/g, "").replace(/\n{2,}/g, ". ").replace(/\s+/g, " ").trim();
}
let speaking = null;
function readAloud(md, btn) {
  if (speaking) { speechSynthesis.cancel(); const was = speaking; speaking = null; was.textContent = "Read aloud"; if (was === btn) return; }
  const text = plainText(md);
  const french = (text.match(/[éèêàçùâîôû]|\b(le|la|les|est|une|des|pas|que|pour|avec)\b/gi) || []).length > text.split(" ").length / 12;
  const vs = localVoices();
  const voice = vs.find((v) => (french ? /^fr/i : /^en/i).test(v.lang)) || vs[0];
  const u = new SpeechSynthesisUtterance(text);
  if (voice) { u.voice = voice; u.lang = voice.lang; }
  u.onend = u.onerror = () => { if (speaking === btn) { speaking = null; btn.textContent = "Read aloud"; } };
  speaking = btn; btn.textContent = "Stop reading";
  speechSynthesis.speak(u);
}

/* ---------- voice typing (Whisper, runs in this window) ---------- */
// The speech model is downloaded once into the app's models folder, then nothing leaves the PC.
const V = { asr: null, loading: null, rec: null, chunks: [], stream: null, state: "idle", ready: false };
function setMic(state) {
  V.state = state;
  const b = $("micBtn");
  b.dataset.state = state;
  b.setAttribute("aria-pressed", String(state === "rec"));
  b.title = { idle: "Voice typing", rec: "Stop and type what I said", work: "Writing down what you said" }[state];
  b.setAttribute("aria-label", b.title);
}
async function voiceReady() {
  try { const j = await (await local("/api/voice")).json(); V.ready = !!j.ready; } catch { V.ready = false; }
  return V.ready;
}
function loadAsr() {
  if (V.asr) return Promise.resolve(V.asr);
  if (!V.loading) {
    V.loading = (async () => {
      const T = await import("/vendor/transformers.min.js");
      T.env.allowRemoteModels = false;
      T.env.allowLocalModels = true;
      T.env.localModelPath = "/models/";
      T.env.useBrowserCache = false;
      T.env.backends.onnx.wasm.wasmPaths = { mjs: "/vendor/ort-wasm-simd-threaded.asyncify.mjs", wasm: "/vendor/ort-wasm-simd-threaded.asyncify.wasm" };
      V.asr = await T.pipeline("automatic-speech-recognition", "whisper-base", { dtype: "q8", device: "wasm" });
      return V.asr;
    })().catch((e) => { V.loading = null; throw e; });
  }
  return V.loading;
}
async function micClick() {
  if (V.state === "rec") { V.rec.stop(); return; }
  if (V.state !== "idle") return;
  if (!S.ready) { openSetup(); return; }
  if (!V.ready && !(await voiceReady())) { await openSetup(); $("voiceCard")?.scrollIntoView({ block: "center" }); return; }
  try {
    V.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    toast(e.name === "NotAllowedError" ? "Microphone access was blocked. Allow it in the window's address bar settings, then try again." : `Couldn't use the microphone: ${e.message}`, 6000);
    return;
  }
  loadAsr().catch(() => {}); // warm up while you talk
  V.chunks = [];
  V.rec = new MediaRecorder(V.stream);
  V.rec.ondataavailable = (e) => { if (e.data.size) V.chunks.push(e.data); };
  V.rec.onstop = transcribe;
  V.rec.start();
  setMic("rec");
}
async function transcribe() {
  V.stream.getTracks().forEach((t) => t.stop());
  setMic("work");
  try {
    const blob = new Blob(V.chunks, { type: V.rec.mimeType });
    const ctx = new AudioContext({ sampleRate: 16000 });
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    ctx.close();
    const audio = buf.getChannelData(0);
    if (audio.length > 16000 * 0.4) {
      const asr = await loadAsr();
      const out = await asr(audio, { chunk_length_s: 30, stride_length_s: 5 });
      const text = (out?.text || "").trim();
      if (text) {
        const i = $("input");
        i.value = (i.value.trim() ? i.value.replace(/\s*$/, " ") : "") + text;
        autosize(); i.focus();
      } else toast("Didn't catch anything. Try again a bit closer to the mic.");
    }
  } catch (e) { toast(`Voice typing failed: ${e.message}`, 6000); }
  setMic("idle");
}
function voiceCard() {
  const c = el("div", "card"); c.id = "voiceCard";
  if (V.ready) {
    c.append(el("div", null, "Ready. Press the mic in the message box, talk, then press it again. It works in English and French and stays on this PC."));
    return c;
  }
  c.append(el("div", null, "Voice typing needs a speech model (Whisper base) and its runtime, about 110 MB in all. They're downloaded once, then everything stays on this PC."));
  const btn = el("button", "btn", "Download speech model");
  const note = el("div", "small");
  btn.onclick = async () => {
    btn.disabled = true; btn.textContent = "Downloading…"; note.textContent = "This takes a minute. Seed Chat waits until it's done.";
    try {
      const r = await local("/api/voice/setup", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || `HTTP ${r.status}`);
      V.ready = true;
      c.replaceWith(voiceCard());
    } catch (e) {
      btn.disabled = false; btn.textContent = "Download speech model";
      note.className = "err"; note.textContent = `Download stopped: ${e.message}. Press the button to try again.`;
    }
  };
  c.append(btn, note);
  return c;
}

/* ---------- updates (from github.com/AeonChiron/Seed-Chat) ---------- */
// Only runs when you press Update. Chats, models and backups are never touched.
S.version = "";
async function loadVersion() {
  try { S.version = (await (await local("/api/version")).json()).version || ""; } catch {}
  $("updateBtn").title = S.version ? `Seed Chat ${S.version}. Check for updates` : "Check for updates";
}
async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 750));
    try { const r = await local("/api/ping", { signal: AbortSignal.timeout(1500) }); if (r.ok) return true; } catch {}
  }
  return false;
}
async function updateClick() {
  const btn = $("updateBtn"), label = $("updateLabel");
  if (btn.disabled) return;
  if (!S.ready) { openSetup(); return; }
  if (S.busy) { toast("Wait for the reply to finish, then update."); return; }
  btn.disabled = true; label.textContent = "Checking…";
  try {
    const c = await (await local("/api/update/check", { method: "POST" })).json();
    if (c.error) throw new Error(c.error);
    if (!c.newer) { label.textContent = "Up to date"; toast(`You have the newest version, ${c.current}.`); setTimeout(() => { label.textContent = "Update"; }, 2500); btn.disabled = false; return; }
    label.textContent = `Updating to ${c.latest}…`;
    const a = await (await local("/api/update/apply", { method: "POST" })).json();
    if (!a.ok) throw new Error(a.error || "the update didn't finish");
    if (a.restart) { label.textContent = "Restarting…"; await waitForServer(); }
    location.reload();
  } catch (e) {
    label.textContent = "Update"; btn.disabled = false;
    toast(`Couldn't update: ${e.message}`, 7000);
  }
}
// One small request to GitHub when the app starts, so the Update button can light up.
async function checkUpdateQuietly() {
  try {
    const c = await (await local("/api/update/check", { method: "POST" })).json();
    if (c.newer) { $("updateBtn").classList.add("has-update"); $("updateLabel").textContent = `Update to ${c.latest}`; }
  } catch {}
}
function updateCard() {
  const c = el("div", "card");
  c.append(el("div", null, `Seed Chat ${S.version || "(unknown version)"}. Press Update in the top right corner to get the newest version from GitHub. Your chats and models stay as they are.`));
  return c;
}

/* ---------- side chats ---------- */
function branchFrom(m) {
  if (S.busy || !S.current) return;
  const i = S.current.messages.indexOf(m);
  if (i < 0) return;
  const copy = S.current.messages.slice(0, i + 1).map(({ _node, ...rest }) => ({ ...rest }));
  const chat = { id: Date.now().toString(36), title: "Side: " + (S.current.title || "chat"), messages: copy, updated: Date.now(), parent: S.current.id };
  S.chats.push(chat); saveChats();
  openChat(chat.id);
  toast("Side chat started. The original chat is unchanged.");
}

/* ---------- retry the last reply ---------- */
async function retryLast() {
  const chat = S.current;
  if (!chat || S.busy) return;
  const last = chat.messages.at(-1);
  if (!last || last.role !== "assistant") return;
  last._node?.remove();
  chat.messages.pop();
  const ai = { role: "assistant", content: "", thinking: "", model: S.model || last.model, done: false };
  chat.messages.push(ai);
  ai._node = msgNode(ai); $("threadInner").append(ai._node); scrollDown(true);
  await runReply(chat, ai, S.think && !S.noThink[ai.model]);
}

/* ---------- install as an app (own icon and taskbar spot) ---------- */
const standalone = () => matchMedia("(display-mode: standalone)").matches;
let installPrompt = null;
try { navigator.serviceWorker?.register("/sw.js").catch(() => {}); } catch {}
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); installPrompt = e;
  $("installBtn").hidden = false;
  if (location.hash === "#install") $("installBanner").hidden = false;
});
addEventListener("appinstalled", () => {
  installPrompt = null; $("installBtn").hidden = true; $("installBanner").hidden = true;
  toast("Installed. Seed Chat now has its own icon. Right-click it on the taskbar and choose Pin to taskbar.", 9000);
  local("/api/app/tidy", { method: "POST" }).catch(() => {});
});
async function installApp() {
  if (installPrompt) {
    $("installBanner").hidden = true;
    installPrompt.prompt();
    const r = await installPrompt.userChoice.catch(() => null);
    if (r?.outcome !== "accepted") toast("No problem. You can install it later from Setup.");
    return;
  }
  // The plain app window can't install itself, so open Seed Chat in a normal Edge window where it can.
  const j = await (await local("/api/app/open-in-edge", { method: "POST" })).json().catch(() => ({}));
  toast(j.ok ? "Edge opened Seed Chat. Press Install Seed Chat there." : `Couldn't open Edge: ${j.error || "unknown error"}`, 7000);
}
$("installBtn").onclick = installApp;
$("installNow").onclick = installApp;
$("installLater").onclick = () => { $("installBanner").hidden = true; history.replaceState(null, "", "/"); };
async function appCard() {
  const c = el("div", "card");
  const st = await (await local("/api/app")).json().catch(() => ({}));
  if (standalone() || st.installed) {
    c.append(el("div", null, "Seed Chat is installed as an app with its own icon. To pin it, right-click it on the taskbar or in the Start menu and choose Pin to taskbar."));
  } else {
    c.append(el("div", null, "Install Seed Chat so it gets its own icon on the taskbar and in the Start menu, instead of Edge's."));
    const b = el("button", "btn", "Install Seed Chat"); b.onclick = installApp; c.append(b);
  }
  const row2 = el("label", "small"); row2.style.cssText = "display:flex;gap:0.5rem;align-items:center;cursor:pointer";
  const box = el("input"); box.type = "checkbox"; box.checked = !!st.autostart;
  box.onchange = async () => {
    const r = await (await local(box.checked ? "/api/app/autostart-on" : "/api/app/autostart-off", { method: "POST" })).json().catch(() => ({}));
    if (!r.ok) { box.checked = !box.checked; toast("Couldn't change that setting."); }
  };
  row2.append(box, "Start Seed Chat's helper when Windows starts (recommended, so the app icon always opens)");
  c.append(row2);
  return c;
}

/* ---------- start ---------- */
async function init() {
  try { const r = await local("/api/ping", { signal: AbortSignal.timeout(3000) }); S.ready = r.ok; } catch { S.ready = false; }
  if (!S.ready) { renderStatus(); setHeroNote(); return; }
  S.hw = await readHardware();
  await loadChats();
  await refreshOllama();
  await loadVersion();
  voiceReady();
  setHeroNote();
  checkUpdateQuietly();
  if (!S.ollamaOn) openSetup(); else if (!S.models.length) openModels();
}
async function quit() {
  await local("/api/quit", { method: "POST" }).catch(() => {});
  document.body.replaceChildren(el("p", "small", "Seed Chat is closed. You can close this window. Ollama keeps running until you quit it from the system tray."));
  document.body.style.cssText = "display:grid;place-items:center;height:100vh";
}
function setHeroNote() {
  const n = $("heroNote"); n.replaceChildren();
  if (!S.ready) n.append("Start Seed Chat with Start Seed Chat.bat in its folder.");
}

/* ---------- events ---------- */
$("input").addEventListener("input", autosize);
$("input").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
$("send").onclick = send;
$("newChat").onclick = newChat;
$("openSetup").onclick = openSetup;
$("openModels").onclick = openModels;
$("quitApp").onclick = quit;
$("micBtn").onclick = micClick;
$("editCancel").onclick = () => { cancelEdit(); $("input").value = ""; autosize(); };
$("updateBtn").onclick = updateClick;
$("closeSetup").onclick = () => { $("sheetBg").hidden = true; };
$("sheetBg").addEventListener("click", (e) => { if (e.target === $("sheetBg")) $("sheetBg").hidden = true; });
$("modelBtn").onclick = (e) => { e.stopPropagation(); $("modelMenu").hidden ? openModelMenu() : closeModelMenu(); };
$("thinkBtn").onclick = () => { S.think = !S.think; store.set("think", S.think); renderModelName(); };
$("stripSteps").onclick = () => { const last = S.current?.messages.at(-1); last?._node?.classList.add("open"); scrollDown(true); };
$("menuToggle").onclick = () => $("app").classList.toggle("side-open");
document.addEventListener("click", (e) => { if (!$("modelMenu").hidden && !$("modelMenu").contains(e.target)) closeModelMenu(); });
document.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase(), ctrl = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey;
  if (e.key === "Escape" && S.editIndex != null && $("sheetBg").hidden && $("modelMenu").hidden) { cancelEdit(); $("input").value = ""; autosize(); return; }
  if (e.key === "Escape") {
    const open = !$("modelMenu").hidden || !$("sheetBg").hidden || $("app").classList.contains("side-open");
    closeModelMenu(); $("sheetBg").hidden = true; $("app").classList.remove("side-open");
    if (!open && S.busy) stop();
    if (!open && V.state === "rec") V.rec.stop();
    return;
  }
  if (ctrl && k === "n") { e.preventDefault(); newChat(); }
  else if (ctrl && k === "m") { e.preventDefault(); micClick(); }
  else if (ctrl && k === "k") { e.preventDefault(); openModelMenu(); }
  else if (e.altKey && !e.ctrlKey && k === "r") { e.preventDefault(); retryLast(); }
  else if (e.key === "/" && !/^(input|textarea)$/i.test(document.activeElement?.tagName || "")) { e.preventDefault(); $("input").focus(); }
});

/* ---------- boot ---------- */
renderList(); renderModelName(); renderStatus(); setHeroNote();
init().then(() => { renderStatus(); setHeroNote(); });
