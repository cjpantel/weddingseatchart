/* Free Wedding Seating — seating chart planner */
(() => {
"use strict";

const STORAGE_KEY = "weddingseating:v1";
const WORLD_W = 1700;
const WORLD_H = 1150;
const SEAT_PAD = 24;   // distance from table edge to seat center, px
const PX_PER_FT = 20;  // world scale: 50px grid square = 2.5 ft

// default footprint in feet per shape (round/oval use wft as the driving size)
const SHAPE_DEFAULTS = {
  round:  { seats: 8, wft: 5.5, hft: 5.5 },
  long:   { seats: 8, wft: 8,   hft: 3   },
  square: { seats: 4, wft: 4.5, hft: 4.5 },
  oval:   { seats: 8, wft: 8.5, hft: 5.5 },
};
const OVAL_RATIO = 5.5 / 8.5;

const FIXTURE_DEFAULTS = {
  dance: { label: "Dance Floor", wft: 13,  hft: 9.5 },
  dj:    { label: "DJ Booth",    wft: 6.5, hft: 2.6 },
  bar:   { label: "Bar",         wft: 7.5, hft: 2.8 },
};

const GROUP_COLORS = ["#8e5bbf", "#c2588f", "#3f7fc1", "#c98a2e",
                      "#4aa3a2", "#b0553b", "#5b7f3b", "#7a6bd6"];

// ---------- State ----------

let state = null;          // { tables, fixtures, unseated, groups }
let view = { x: 0, y: 0, z: 1 };
let selected = null;       // { kind: 'table'|'fixture', id }
let benchSel = new Set();  // indices into state.unseated (UI-only)
let undoStack = [];
let redoStack = [];
let idSeq = 1;

const $ = (sel) => document.querySelector(sel);
const viewport = $("#viewport");
const world = $("#world");

function uid() { return "n" + (idSeq++) + "_" + Math.random().toString(36).slice(2, 7); }
function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
function rand(min, max) { return min + Math.random() * (max - min); }

function guest(name, opts = {}) {
  return { name, kid: !!opts.kid, diet: opts.diet || "", gid: opts.gid || "" };
}

function makeTable(shape, x, y, name, seats) {
  const d = SHAPE_DEFAULTS[shape];
  return { id: uid(), name: name || nextTableName(), shape, x, y,
           seats: seats || d.seats, wft: d.wft, hft: d.hft,
           guests: Array.from({ length: seats || d.seats }, () => null) };
}

function nextTableName() {
  const used = new Set((state ? state.tables : []).map(t => t.name));
  for (let i = 1; ; i++) {
    const name = "Table " + i;
    if (!used.has(name)) return name;
  }
}

function makeFixture(type, x, y) {
  const d = FIXTURE_DEFAULTS[type];
  return { id: uid(), type, label: d.label, x, y, wft: d.wft, hft: d.hft };
}

function emptyState() {
  return {
    tables: [],
    fixtures: [
      makeFixture("dance", 330, 290),
      makeFixture("dj", 330, 470),
      makeFixture("bar", 1420, 210),
    ],
    unseated: [],
    groups: [],
  };
}

function sampleState() {
  const s = { tables: [], fixtures: [], unseated: [], groups: [] };

  const gGrand = { id: uid(), name: "Grandparents", color: GROUP_COLORS[0] };
  s.groups.push(gGrand);

  const head = makeTable("square", 850, 250, "Head Table", 6);
  head.wft = head.hft = 6;
  head.guests = [
    guest("Bride"), guest("Groom"), guest("Best Man"),
    guest("Maid of Honor"), guest("Bridesmaid"), guest("Groomsman"),
  ];

  const fam1 = makeTable("round", 430, 620, "Family 1", 8);
  fam1.guests = [
    guest("Mom (Bride)"), guest("Dad (Bride)"),
    guest("Grandma", { diet: "GF", gid: gGrand.id }),
    guest("Grandpa", { gid: gGrand.id }),
    null, guest("Aunt Sarah"), guest("Uncle John"), null,
  ];

  const fam2 = makeTable("round", 850, 615, "Family 2", 8);
  fam2.guests = [
    guest("Mom (Groom)"), guest("Dad (Groom)"), guest("Sister"),
    guest("Brother"), null, guest("Cousin Emma"), guest("Cousin Jack"), null,
  ];

  const friends = makeTable("round", 1270, 615, "Friends", 8);
  friends.guests = [
    guest("Alice", { diet: "V" }), guest("Bob"), guest("Charlie"),
    guest("Diana", { diet: "VG" }), null, guest("Eve"), guest("Frank"), null,
  ];

  const work = makeTable("round", 640, 880, "Colleagues", 8);
  work.guests = [
    guest("Manager Mike"), guest("Team Lead Lisa"), guest("Developer Dan"),
    null, guest("Designer Dee"), null, null, null,
  ];

  const kids = makeTable("round", 1010, 870, "Kids Table", 6);
  kids.guests = [
    guest("Tommy", { kid: true }), guest("Sophie", { kid: true }),
    guest("Max", { kid: true }), guest("Lily", { kid: true }), null, null,
  ];

  s.tables = [head, fam1, fam2, friends, work, kids];
  s.fixtures = [
    makeFixture("dance", 330, 290),
    makeFixture("dj", 330, 470),
    makeFixture("bar", 1420, 210),
  ];
  s.unseated = [guest("Cousin Rita"), guest("Plus One")];
  return s;
}

// ---------- Undo / redo / persistence ----------

function beginChange() {
  undoStack.push(JSON.stringify(state));
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
}

function afterChange() {
  benchSel.clear();
  save();
  render();
}

function undo() {
  if (!undoStack.length) return;
  redoStack.push(JSON.stringify(state));
  state = JSON.parse(undoStack.pop());
  closeSeatPopover();
  benchSel.clear();
  save();
  render();
}

function redo() {
  if (!redoStack.length) return;
  undoStack.push(JSON.stringify(state));
  state = JSON.parse(redoStack.pop());
  closeSeatPopover();
  benchSel.clear();
  save();
  render();
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* private mode */ }
}

function normalizeState(raw) {
  if (!raw || typeof raw !== "object") return null;
  const s = { tables: [], fixtures: [], unseated: [], groups: [] };

  for (const g of Array.isArray(raw.groups) ? raw.groups : []) {
    if (!g || typeof g.name !== "string" || !g.name.trim()) continue;
    s.groups.push({ id: String(g.id || uid()), name: g.name.trim().slice(0, 40),
                    color: /^#[0-9a-fA-F]{6}$/.test(g.color || "") ? g.color : GROUP_COLORS[s.groups.length % GROUP_COLORS.length] });
  }
  const gids = new Set(s.groups.map(g => g.id));
  const cleanGuest = (g) => {
    if (!g || typeof g.name !== "string" || !g.name.trim()) return null;
    return guest(g.name.trim().slice(0, 60), {
      kid: !!g.kid,
      diet: ["V", "VG", "GF"].includes(g.diet) ? g.diet : "",
      gid: gids.has(g.gid) ? g.gid : "",
    });
  };

  for (const t of Array.isArray(raw.tables) ? raw.tables : []) {
    if (!t || !SHAPE_DEFAULTS[t.shape]) continue;
    const def = SHAPE_DEFAULTS[t.shape];
    const seats = Math.min(20, Math.max(1, parseInt(t.seats, 10) || def.seats));
    // legacy states (pre-sizes): square head tables were drawn bigger
    let wft = parseFloat(t.wft) || (t.shape === "square" && seats > 4 ? 6 : def.wft);
    let hft = parseFloat(t.hft) || (t.shape === "round" ? wft : t.shape === "oval" ? Math.round(wft * OVAL_RATIO * 2) / 2 : def.hft);
    s.tables.push({ id: uid(), name: String(t.name || "Table").slice(0, 40), shape: t.shape,
                    x: clamp(+t.x || 0, 0, WORLD_W), y: clamp(+t.y || 0, 0, WORLD_H),
                    seats, wft: clamp(wft, 2, 30), hft: clamp(hft, 2, 30),
                    guests: Array.from({ length: seats }, (_, i) => cleanGuest(Array.isArray(t.guests) ? t.guests[i] : null)) });
  }

  for (const f of Array.isArray(raw.fixtures) ? raw.fixtures : []) {
    if (!f || !FIXTURE_DEFAULTS[f.type]) continue;
    const d = FIXTURE_DEFAULTS[f.type];
    // legacy states stored pixel w/h
    const wft = parseFloat(f.wft) || (+f.w ? clamp(+f.w / PX_PER_FT, 2, 60) : d.wft);
    const hft = parseFloat(f.hft) || (+f.h ? clamp(+f.h / PX_PER_FT, 2, 60) : d.hft);
    s.fixtures.push({ id: uid(), type: f.type, label: String(f.label || d.label).slice(0, 40),
                      x: clamp(+f.x || 0, 0, WORLD_W), y: clamp(+f.y || 0, 0, WORLD_H),
                      wft: clamp(wft, 2, 60), hft: clamp(hft, 2, 60) });
  }

  for (const g of Array.isArray(raw.unseated) ? raw.unseated : []) {
    const cg = cleanGuest(g);
    if (cg) s.unseated.push(cg);
  }
  return s;
}

// ---------- Geometry ----------

function tableDims(t) {
  const w = t.wft * PX_PER_FT;
  const h = (t.shape === "round" ? t.wft : t.hft) * PX_PER_FT;
  if (t.shape === "round") return { w, h: w, r: w / 2 };
  return { w, h };
}

// Seat center positions relative to the table center.
function seatOffsets(t) {
  const n = t.seats;
  const d = tableDims(t);
  const out = [];
  if (t.shape === "round" || t.shape === "oval") {
    const rx = d.w / 2 + SEAT_PAD, ry = d.h / 2 + SEAT_PAD;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      out.push({ x: rx * Math.cos(a), y: ry * Math.sin(a) });
    }
  } else {
    // Rectangles: walk the perimeter clockwise from top-center,
    // then push each point outward by SEAT_PAD.
    const w = d.w, h = d.h, P = 2 * (w + h);
    for (let i = 0; i < n; i++) {
      let dist = (i * P) / n;
      let x, y, nx, ny;
      if (dist < w / 2) {                    // top, right half
        x = dist; y = -h / 2; nx = 0; ny = -1;
      } else if (dist < w / 2 + h) {         // right side
        x = w / 2; y = -h / 2 + (dist - w / 2); nx = 1; ny = 0;
      } else if (dist < w / 2 + h + w) {     // bottom
        x = w / 2 - (dist - w / 2 - h); y = h / 2; nx = 0; ny = 1;
      } else if (dist < w / 2 + h + w + h) { // left side
        x = -w / 2; y = h / 2 - (dist - w / 2 - h - w); nx = -1; ny = 0;
      } else {                               // top, left half
        x = -w / 2 + (dist - w / 2 - h - w - h); y = -h / 2; nx = 0; ny = -1;
      }
      out.push({ x: x + nx * SEAT_PAD, y: y + ny * SEAT_PAD });
    }
  }
  return out;
}

// ---------- Rendering ----------

function render() {
  renderWorld();
  renderSidebar();
  renderStats();
  $("#btnUndo").disabled = undoStack.length === 0;
  $("#btnRedo").disabled = redoStack.length === 0;
}

function getGroup(gid) { return state.groups.find(g => g.id === gid) || null; }

function chipLabel(g) { return g.name + (g.diet ? " · " + g.diet : ""); }

function renderWorld() {
  world.innerHTML = "";
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;

  for (const f of state.fixtures) {
    const el = document.createElement("div");
    el.className = `fixture fixture-${f.type}` +
      (selected && selected.kind === "fixture" && selected.id === f.id ? " selected" : "");
    el.style.left = f.x + "px";
    el.style.top = f.y + "px";
    el.style.width = (f.wft * PX_PER_FT) + "px";
    el.style.height = (f.hft * PX_PER_FT) + "px";
    el.textContent = f.label;
    el.dataset.id = f.id;
    el.dataset.kind = "fixture";
    world.appendChild(el);
  }

  for (const t of state.tables) {
    const d = tableDims(t);
    const el = document.createElement("div");
    el.className = "table" +
      (selected && selected.kind === "table" && selected.id === t.id ? " selected" : "");
    el.style.left = t.x + "px";
    el.style.top = t.y + "px";
    el.style.width = d.w + "px";
    el.style.height = d.h + "px";
    el.style.borderRadius =
      t.shape === "round" ? "50%" :
      t.shape === "oval" ? "50%" :
      t.shape === "square" ? "14px" : "10px";
    el.dataset.id = t.id;
    el.dataset.kind = "table";

    const filled = t.guests.filter(Boolean).length;
    el.innerHTML = `<div class="table-name"></div><div class="table-fill">${filled}/${t.seats}</div>`;
    el.querySelector(".table-name").textContent = t.name;
    world.appendChild(el);

    const offs = seatOffsets(t);
    offs.forEach((o, i) => {
      const g = t.guests[i];
      const seat = document.createElement("div");
      seat.className = "seat";
      seat.style.left = (t.x + o.x) + "px";
      seat.style.top = (t.y + o.y) + "px";
      seat.dataset.tableId = t.id;
      seat.dataset.seat = i;
      if (g) {
        const chip = document.createElement("span");
        chip.className = "guest-chip" + (g.kid ? " kid" : "");
        const grp = g.gid && getGroup(g.gid);
        if (grp) {
          const dot = document.createElement("i");
          dot.className = "gdot";
          dot.style.background = grp.color;
          chip.appendChild(dot);
          chip.title = `Edit guest — group: ${grp.name}`;
        } else {
          seat.title = "Edit guest";
        }
        chip.appendChild(document.createTextNode(chipLabel(g)));
        seat.appendChild(chip);
      } else {
        seat.innerHTML = `<div class="seat-empty"></div>`;
        seat.title = benchSel.size ? "Place selected guests here" : "Add guest";
      }
      world.appendChild(seat);
    });
  }
}

function renderStats() {
  const tables = state.tables.length;
  const guests = state.tables.reduce((a, t) => a + t.guests.filter(Boolean).length, 0);
  const seats = state.tables.reduce((a, t) => a + t.seats, 0);
  $("#statTables").textContent = `${tables} table${tables === 1 ? "" : "s"}`;
  $("#statGuests").textContent = `${guests} guest${guests === 1 ? "" : "s"}`;
  $("#statSeats").textContent = `${seats} seat${seats === 1 ? "" : "s"}`;
}

function renderSidebar() {
  renderBench();
  renderGroups();

  $("#tableCount").textContent = state.tables.length;
  const list = $("#tableList");
  list.innerHTML = "";
  for (const t of state.tables) {
    const filled = t.guests.filter(Boolean).length;
    const card = document.createElement("div");
    card.className = "table-card" +
      (filled >= t.seats ? " full" : "") +
      (selected && selected.kind === "table" && selected.id === t.id ? " selected" : "");
    card.innerHTML = `<h3></h3><div class="meta"><span class="dot"></span><span>${filled}/${t.seats} guests · ${fmtFt(t)}</span></div>`;
    card.querySelector("h3").textContent = t.name;
    card.addEventListener("click", () => {
      selected = { kind: "table", id: t.id };
      centerOn(t.x, t.y);
      render();
    });
    list.appendChild(card);
  }

  renderEditPanel();
}

function fmtFt(t) {
  if (t.shape === "round") return `${t.wft} ft round`;
  if (t.shape === "oval") return `${t.wft} × ${t.hft} ft`;
  return `${t.wft} × ${t.hft} ft`;
}

function renderBench() {
  $("#benchCount").textContent = state.unseated.length;
  const bench = $("#bench");
  bench.innerHTML = "";
  state.unseated.forEach((g, i) => {
    const chip = document.createElement("span");
    chip.className = "bench-chip" + (benchSel.has(i) ? " selected" : "");
    const grp = g.gid && getGroup(g.gid);
    if (grp) {
      const dot = document.createElement("i");
      dot.className = "gdot";
      dot.style.background = grp.color;
      chip.appendChild(dot);
    }
    chip.appendChild(document.createTextNode(chipLabel(g)));
    const x = document.createElement("button");
    x.className = "bx";
    x.title = "Remove from list";
    x.textContent = "✕";
    x.addEventListener("click", (e) => {
      e.stopPropagation();
      beginChange();
      state.unseated.splice(i, 1);
      afterChange();
    });
    chip.appendChild(x);
    chip.addEventListener("click", () => {
      benchSel.has(i) ? benchSel.delete(i) : benchSel.add(i);
      renderBench();
      renderWorld();
    });
    bench.appendChild(chip);
  });
  $("#btnGroupSel").hidden = benchSel.size < 2;
  $("#btnAutoSeat").disabled = state.unseated.length === 0;
}

function renderGroups() {
  const wrap = $("#groupsWrap");
  wrap.hidden = state.groups.length === 0;
  $("#groupCount").textContent = state.groups.length;
  const list = $("#groupList");
  list.innerHTML = "";

  for (const grp of state.groups) {
    const tablesWith = new Set();
    let seatedCount = 0, benchCount = 0;
    for (const t of state.tables) {
      for (const g of t.guests) {
        if (g && g.gid === grp.id) { tablesWith.add(t.id); seatedCount++; }
      }
    }
    for (const g of state.unseated) if (g.gid === grp.id) benchCount++;
    const total = seatedCount + benchCount;
    const split = tablesWith.size > 1;

    const item = document.createElement("div");
    item.className = "group-item";
    const dot = document.createElement("span");
    dot.className = "gdot";
    dot.style.background = grp.color;
    item.appendChild(dot);
    const title = document.createElement("span");
    title.className = "g-title";
    title.textContent = grp.name;
    item.appendChild(title);
    const meta = document.createElement("span");
    meta.className = "g-meta" + (split ? " split" : "");
    meta.textContent = split ? `${total} · ⚠ split across ${tablesWith.size} tables`
      : benchCount ? `${total} (${benchCount} unseated)` : `${total} together`;
    item.appendChild(meta);
    const x = document.createElement("button");
    x.className = "g-x";
    x.title = "Dissolve group (keeps the guests)";
    x.textContent = "✕";
    x.addEventListener("click", () => {
      beginChange();
      state.groups = state.groups.filter(g => g.id !== grp.id);
      for (const t of state.tables) for (const g of t.guests) if (g && g.gid === grp.id) g.gid = "";
      for (const g of state.unseated) if (g.gid === grp.id) g.gid = "";
      afterChange();
    });
    item.appendChild(x);
    list.appendChild(item);
  }
}

// ---------- Edit panel ----------

function renderEditPanel() {
  const panel = $("#editPanel");
  if (selected && selected.kind === "fixture") { renderFixturePanel(panel); return; }
  const t = selected && selected.kind === "table" ? getTable(selected.id) : null;
  if (!t) { panel.innerHTML = ""; return; }

  const isRect = t.shape === "square" || t.shape === "long";
  const sizeHtml = isRect
    ? `<div class="ep-row"><span class="ep-label">Width (ft)</span>
         <input type="number" class="ep-num" id="epWft" min="2" max="30" step="0.5" value="${t.wft}"></div>
       <div class="ep-row"><span class="ep-label">Depth (ft)</span>
         <input type="number" class="ep-num" id="epHft" min="2" max="30" step="0.5" value="${t.hft}"></div>`
    : `<label class="ep-size">
         <span class="ep-size-head"><span>${t.shape === "round" ? "Diameter" : "Length"}</span><b id="epSizeVal">${t.wft} ft</b></span>
         <input type="range" id="epSize" min="${t.shape === "round" ? 3 : 4}" max="${t.shape === "round" ? 12 : 16}" step="0.5" value="${t.wft}">
       </label>`;

  panel.innerHTML = `
    <div class="edit-panel">
      <div class="ep-title">Edit table</div>
      <label>Table name <input type="text" id="epName" maxlength="40"></label>
      <div class="ep-row">
        <span class="ep-label">Seats</span>
        <div class="stepper">
          <button id="epSeatMinus" aria-label="Fewer seats">−</button>
          <span>${t.seats}</span>
          <button id="epSeatPlus" aria-label="More seats">+</button>
        </div>
      </div>
      ${sizeHtml}
      <div class="ep-guests" id="epGuests"></div>
      <div class="ep-actions">
        <button class="btn" id="epClearGuests">Clear guests</button>
        <button class="btn btn-danger" id="epDelete">Delete table</button>
      </div>
    </div>`;

  const nameInput = $("#epName");
  nameInput.value = t.name;
  nameInput.addEventListener("change", () => {
    const v = nameInput.value.trim();
    if (!v || v === t.name) return;
    beginChange();
    t.name = v.slice(0, 40);
    afterChange();
  });
  nameInput.addEventListener("input", () => {
    const el = world.querySelector(`.table[data-id="${t.id}"] .table-name`);
    if (el) el.textContent = nameInput.value.trim() || t.name;
  });

  $("#epSeatMinus").addEventListener("click", () => changeSeats(t, -1));
  $("#epSeatPlus").addEventListener("click", () => changeSeats(t, +1));

  if (isRect) {
    bindFtInput($("#epWft"), t, "wft");
    bindFtInput($("#epHft"), t, "hft");
  } else {
    const slider = $("#epSize");
    let pushed = false;
    slider.addEventListener("input", () => {
      if (!pushed) { beginChange(); pushed = true; }
      t.wft = parseFloat(slider.value);
      if (t.shape === "round") t.hft = t.wft;
      else t.hft = Math.round(t.wft * OVAL_RATIO * 2) / 2;
      $("#epSizeVal").textContent = t.wft + " ft";
      renderWorld();
    });
    slider.addEventListener("change", () => {
      pushed = false;
      save();
      render();
    });
  }

  const gl = $("#epGuests");
  t.guests.forEach((g, i) => {
    const row = document.createElement("div");
    row.className = "ep-guest";
    const name = document.createElement("span");
    name.className = "g-name" + (g ? "" : " empty");
    name.textContent = g ? chipLabel(g) + (g.kid ? " (child)" : "") : `Seat ${i + 1} — empty`;
    row.appendChild(name);
    if (g) {
      const x = document.createElement("button");
      x.className = "g-x";
      x.title = "Unseat guest";
      x.textContent = "✕";
      x.addEventListener("click", () => {
        beginChange();
        state.unseated.push(t.guests[i]);
        t.guests[i] = null;
        afterChange();
      });
      row.appendChild(x);
    } else {
      row.style.cursor = "pointer";
      row.title = "Add guest";
      row.addEventListener("click", () => {
        const seatEl = world.querySelector(`.seat[data-table-id="${t.id}"][data-seat="${i}"]`);
        openSeatPopover(t.id, i, seatEl);
      });
    }
    gl.appendChild(row);
  });

  $("#epClearGuests").addEventListener("click", () => {
    if (!t.guests.some(Boolean)) return;
    beginChange();
    state.unseated.push(...t.guests.filter(Boolean));
    t.guests = t.guests.map(() => null);
    afterChange();
  });

  $("#epDelete").addEventListener("click", () => {
    beginChange();
    state.unseated.push(...t.guests.filter(Boolean));
    state.tables = state.tables.filter(x => x.id !== t.id);
    selected = null;
    afterChange();
  });
}

function renderFixturePanel(panel) {
  const f = getFixture(selected.id);
  if (!f) { panel.innerHTML = ""; return; }
  panel.innerHTML = `
    <div class="edit-panel">
      <div class="ep-title">Edit ${f.label}</div>
      <label>Label <input type="text" id="epFxLabel" maxlength="40"></label>
      <div class="ep-row"><span class="ep-label">Width (ft)</span>
        <input type="number" class="ep-num" id="epFxW" min="2" max="60" step="0.5" value="${f.wft}"></div>
      <div class="ep-row"><span class="ep-label">Depth (ft)</span>
        <input type="number" class="ep-num" id="epFxH" min="2" max="60" step="0.5" value="${f.hft}"></div>
      <div class="ep-actions">
        <button class="btn btn-danger" id="epFxDelete">Delete</button>
      </div>
    </div>`;

  const label = $("#epFxLabel");
  label.value = f.label;
  label.addEventListener("change", () => {
    const v = label.value.trim();
    if (!v || v === f.label) return;
    beginChange();
    f.label = v.slice(0, 40);
    afterChange();
  });
  bindFtInput($("#epFxW"), f, "wft", 60);
  bindFtInput($("#epFxH"), f, "hft", 60);
  $("#epFxDelete").addEventListener("click", () => {
    beginChange();
    state.fixtures = state.fixtures.filter(x => x.id !== f.id);
    selected = null;
    afterChange();
  });
}

function bindFtInput(input, obj, key, max = 30) {
  input.addEventListener("change", () => {
    const v = clamp(parseFloat(input.value) || obj[key], 2, max);
    input.value = v;
    if (v === obj[key]) return;
    beginChange();
    obj[key] = v;
    save();
    renderWorld();
    renderStats();
    renderSidebarListOnly(); // refresh card metas without rebuilding the focused panel
  });
}

function renderSidebarListOnly() {
  // cheap refresh of just the table list metas (keeps inputs focused)
  const list = $("#tableList");
  const cards = list.querySelectorAll(".table-card");
  state.tables.forEach((t, i) => {
    const card = cards[i];
    if (!card) return;
    const filled = t.guests.filter(Boolean).length;
    const meta = card.querySelector(".meta span:last-child");
    if (meta) meta.textContent = `${filled}/${t.seats} guests · ${fmtFt(t)}`;
  });
}

function changeSeats(t, delta) {
  const n = clamp(t.seats + delta, 1, 20);
  if (n === t.seats) return;
  beginChange();
  if (n < t.seats) {
    // keep assigned guests, drop empty seats first; overflow goes to the bench
    const kept = t.guests.filter(Boolean);
    const overflow = kept.splice(n);
    state.unseated.push(...overflow);
    t.guests = kept.concat(Array.from({ length: n - kept.length }, () => null));
  } else {
    t.guests = t.guests.concat(Array.from({ length: n - t.seats }, () => null));
  }
  t.seats = n;
  afterChange();
}

function getTable(id) { return state.tables.find(t => t.id === id) || null; }
function getFixture(id) { return state.fixtures.find(f => f.id === id) || null; }

// ---------- View (pan / zoom) ----------

function applyView() {
  view.z = clamp(view.z, 0.3, 2.5);
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
}

function centerOn(wx, wy) {
  const r = viewport.getBoundingClientRect();
  view.x = r.width / 2 - wx * view.z;
  view.y = r.height / 2 - wy * view.z;
  applyView();
}

function fitToView() {
  const r = viewport.getBoundingClientRect();
  view.z = clamp(Math.min(r.width / WORLD_W, r.height / WORLD_H) * 0.94, 0.3, 2.5);
  view.x = (r.width - WORLD_W * view.z) / 2;
  view.y = (r.height - WORLD_H * view.z) / 2;
  applyView();
}

function zoomAt(cx, cy, factor) {
  const r = viewport.getBoundingClientRect();
  const px = cx - r.left, py = cy - r.top;
  const wx = (px - view.x) / view.z;
  const wy = (py - view.y) / view.z;
  view.z = clamp(view.z * factor, 0.3, 2.5);
  view.x = px - wx * view.z;
  view.y = py - wy * view.z;
  applyView();
}

viewport.addEventListener("wheel", (e) => {
  e.preventDefault();
  zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.1 : 1 / 1.1);
}, { passive: false });

$("#btnZoomIn").addEventListener("click", () => {
  const r = viewport.getBoundingClientRect();
  zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.2);
});
$("#btnZoomOut").addEventListener("click", () => {
  const r = viewport.getBoundingClientRect();
  zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / 1.2);
});

// ---------- Dragging & selection ----------

let drag = null; // { kind, id, startX, startY, origX, origY, moved, pushed }

viewport.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  closeDropdown();
  const seatEl = e.target.closest(".seat");
  if (seatEl) return; // handled on click

  const node = e.target.closest(".table, .fixture");
  if (node) {
    const kind = node.dataset.kind;
    const id = node.dataset.id;
    const obj = kind === "table" ? getTable(id) : getFixture(id);
    if (!obj) return;
    drag = { kind, id, startX: e.clientX, startY: e.clientY,
             origX: obj.x, origY: obj.y, moved: false, pushed: false };
    viewport.setPointerCapture(e.pointerId);
  } else {
    drag = { kind: "pan", startX: e.clientX, startY: e.clientY,
             origX: view.x, origY: view.y, moved: false };
    viewport.classList.add("panning");
    viewport.setPointerCapture(e.pointerId);
  }
});

viewport.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.startX;
  const dy = e.clientY - drag.startY;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.moved = true;

  if (drag.kind === "pan") {
    view.x = drag.origX + dx;
    view.y = drag.origY + dy;
    applyView();
    return;
  }

  const obj = drag.kind === "table" ? getTable(drag.id) : getFixture(drag.id);
  if (!obj) return;
  if (!drag.pushed) { beginChange(); drag.pushed = true; closeSeatPopover(); }
  obj.x = clamp(drag.origX + dx / view.z, 20, WORLD_W - 20);
  obj.y = clamp(drag.origY + dy / view.z, 20, WORLD_H - 20);
  renderWorld();
});

viewport.addEventListener("pointerup", (e) => {
  if (!drag) return;
  const d = drag;
  drag = null;
  viewport.classList.remove("panning");

  if (d.kind === "pan") {
    if (!d.moved) { // click on empty canvas: deselect
      selected = null;
      closeSeatPopover();
      render();
    }
    return;
  }

  if (d.moved) {
    save();
    render();
  } else {
    selected = { kind: d.kind, id: d.id };
    closeSeatPopover();
    render();
  }
});

viewport.addEventListener("pointercancel", () => {
  drag = null;
  viewport.classList.remove("panning");
});

// Seat clicks: place selected bench guests, or open the guest editor
viewport.addEventListener("click", (e) => {
  const seatEl = e.target.closest(".seat");
  if (!seatEl) return;
  const tableId = seatEl.dataset.tableId;
  const seatIdx = +seatEl.dataset.seat;
  const t = getTable(tableId);
  if (!t) return;
  if (benchSel.size && !t.guests[seatIdx]) {
    placeSelectedAt(t, seatIdx);
  } else {
    openSeatPopover(tableId, seatIdx, seatEl);
  }
});

function placeSelectedAt(t, seatIdx) {
  const picks = [...benchSel].sort((a, b) => a - b).map(i => state.unseated[i]).filter(Boolean);
  if (!picks.length) return;
  beginChange();
  let placed = 0;
  for (let k = 0; k < t.seats && placed < picks.length; k++) {
    const idx = (seatIdx + k) % t.seats;
    if (!t.guests[idx]) t.guests[idx] = picks[placed++];
  }
  const taken = new Set(picks.slice(0, placed));
  state.unseated = state.unseated.filter(g => !taken.has(g));
  afterChange();
  if (placed < picks.length) showToast(`Seated ${placed} of ${picks.length} — table is full`);
  else if (placed > 1) showToast(`Seated ${placed} guests at ${t.name}`);
}

// ---------- Seat popover ----------

const pop = $("#seatPopover");
let popTarget = null; // { tableId, seat }

function populateGroupSelect(sel, gid) {
  sel.innerHTML = "";
  const none = document.createElement("option");
  none.value = "";
  none.textContent = "No group";
  sel.appendChild(none);
  for (const g of state.groups) {
    const o = document.createElement("option");
    o.value = g.id;
    o.textContent = "Group: " + g.name;
    sel.appendChild(o);
  }
  const nw = document.createElement("option");
  nw.value = "__new";
  nw.textContent = "➕ New group…";
  sel.appendChild(nw);
  sel.value = gid || "";
}

$("#popGroup").addEventListener("change", () => {
  const sel = $("#popGroup");
  if (sel.value !== "__new") return;
  const name = (prompt("Name for the new group (e.g. “College friends”):") || "").trim();
  if (!name) { sel.value = ""; return; }
  const o = document.createElement("option");
  o.value = "__pending:" + name.slice(0, 40);
  o.textContent = "Group: " + name.slice(0, 40) + " (new)";
  sel.insertBefore(o, sel.querySelector('option[value="__new"]'));
  sel.value = o.value;
});

function refreshBenchDatalist() {
  const dl = $("#benchNames");
  dl.innerHTML = "";
  for (const g of state.unseated) {
    const o = document.createElement("option");
    o.value = g.name;
    dl.appendChild(o);
  }
}

function benchMatch(name) {
  const n = name.trim().toLowerCase();
  return state.unseated.find(g => g.name.toLowerCase() === n) || null;
}

function openSeatPopover(tableId, seatIdx, anchorEl) {
  const t = getTable(tableId);
  if (!t) return;
  popTarget = { tableId, seat: seatIdx };
  const g = t.guests[seatIdx];
  const nameInput = $("#popName");
  nameInput.value = g ? g.name : "";
  nameInput.setAttribute("list", "benchNames");
  refreshBenchDatalist();
  $("#popKid").checked = g ? !!g.kid : false;
  $("#popDiet").value = g ? g.diet : "";
  populateGroupSelect($("#popGroup"), g ? g.gid : "");
  $("#popRemove").style.display = g ? "" : "none";
  pop.hidden = false;

  let x = window.innerWidth / 2 - 125, y = window.innerHeight / 2 - 90;
  if (anchorEl) {
    const r = anchorEl.getBoundingClientRect();
    x = r.left + r.width / 2 - 125;
    y = r.bottom + 10;
  }
  const pw = 250, ph = pop.offsetHeight || 200;
  x = clamp(x, 8, window.innerWidth - pw - 8);
  if (y + ph > window.innerHeight - 8) y = Math.max(8, (anchorEl ? anchorEl.getBoundingClientRect().top : y) - ph - 10);
  pop.style.left = x + "px";
  pop.style.top = y + "px";
  nameInput.focus();
  nameInput.select();
}

// picking an unseated guest's name auto-fills their saved details
$("#popName").addEventListener("input", () => {
  const m = benchMatch($("#popName").value);
  if (!m) return;
  $("#popKid").checked = !!m.kid;
  $("#popDiet").value = m.diet;
  populateGroupSelect($("#popGroup"), m.gid);
});

function closeSeatPopover() {
  pop.hidden = true;
  popTarget = null;
}

function commitSeatPopover() {
  if (!popTarget) return;
  const t = getTable(popTarget.tableId);
  if (!t) { closeSeatPopover(); return; }
  const name = $("#popName").value.trim();
  const prev = t.guests[popTarget.seat];
  let gidSel = $("#popGroup").value;

  if (!name && !prev) { closeSeatPopover(); return; }
  // unchanged?
  if (prev && name === prev.name && $("#popKid").checked === !!prev.kid &&
      $("#popDiet").value === (prev.diet || "") && gidSel === (prev.gid || "")) {
    closeSeatPopover();
    return;
  }

  beginChange();
  if (gidSel.startsWith("__pending:")) {
    const grp = createGroup(gidSel.slice("__pending:".length));
    gidSel = grp.id;
  }
  if (name) {
    const m = benchMatch(name);
    if (m) state.unseated = state.unseated.filter(g => g !== m);
    t.guests[popTarget.seat] = guest(name.slice(0, 60), {
      kid: $("#popKid").checked, diet: $("#popDiet").value, gid: gidSel,
    });
  } else {
    t.guests[popTarget.seat] = null;
  }
  closeSeatPopover();
  afterChange();
}

function createGroup(name) {
  const used = new Set(state.groups.map(g => g.color));
  const color = GROUP_COLORS.find(c => !used.has(c)) ||
                GROUP_COLORS[state.groups.length % GROUP_COLORS.length];
  const grp = { id: uid(), name: name.slice(0, 40), color };
  state.groups.push(grp);
  return grp;
}

$("#popSave").addEventListener("click", commitSeatPopover);
$("#popRemove").addEventListener("click", () => {
  if (!popTarget) return;
  const t = getTable(popTarget.tableId);
  if (t && t.guests[popTarget.seat]) {
    beginChange();
    state.unseated.push(t.guests[popTarget.seat]);
    t.guests[popTarget.seat] = null;
    closeSeatPopover();
    afterChange();
  } else {
    closeSeatPopover();
  }
});
$("#popName").addEventListener("keydown", (e) => {
  if (e.key === "Enter") commitSeatPopover();
});
document.addEventListener("pointerdown", (e) => {
  if (!pop.hidden && !pop.contains(e.target) && !e.target.closest(".seat") && !e.target.closest(".ep-guest")) {
    closeSeatPopover();
  }
});

// ---------- Guest list import & grouping ----------

const guestModal = $("#guestModal");

function openGuestModal() {
  guestModal.hidden = false;
  $("#guestPaste").value = "";
  $("#guestPaste").focus();
}
function closeGuestModal() { guestModal.hidden = true; }

$("#btnPasteList").addEventListener("click", openGuestModal);
$("#menuImportGuests").addEventListener("click", () => { closeDropdown(); openGuestModal(); });
$("#guestCancel").addEventListener("click", closeGuestModal);
guestModal.addEventListener("pointerdown", (e) => {
  if (e.target === guestModal) closeGuestModal();
});

$("#guestAdd").addEventListener("click", () => {
  const names = $("#guestPaste").value
    .split(/\r?\n/)
    .map(s => s.trim().replace(/^[-*•]\s*/, ""))
    .filter(Boolean);
  if (!names.length) { closeGuestModal(); return; }
  beginChange();
  for (const n of names) state.unseated.push(guest(n.slice(0, 60)));
  closeGuestModal();
  afterChange();
  showToast(`Added ${names.length} guest${names.length === 1 ? "" : "s"} to the unseated list`);
});

$("#btnGroupSel").addEventListener("click", () => {
  if (benchSel.size < 2) return;
  const name = (prompt("Group name (these guests will be kept together):",
                       "Group " + (state.groups.length + 1)) || "").trim();
  if (!name) return;
  const picks = [...benchSel].map(i => state.unseated[i]).filter(Boolean);
  beginChange();
  const grp = createGroup(name);
  for (const g of picks) g.gid = grp.id;
  afterChange();
  showToast(`Grouped ${picks.length} guests as “${grp.name}”`);
});

// ---------- Auto-seat ----------

function emptySeatCount(t) { return t.guests.filter(g => !g).length; }

function seatIntoTable(t, guests) {
  let gi = 0;
  for (let i = 0; i < t.seats && gi < guests.length; i++) {
    if (!t.guests[i]) t.guests[i] = guests[gi++];
  }
  const taken = new Set(guests.slice(0, gi));
  state.unseated = state.unseated.filter(g => !taken.has(g));
  return gi;
}

$("#btnAutoSeat").addEventListener("click", () => {
  if (!state.unseated.length) return;
  if (!state.tables.length) { showToast("Add a table first"); return; }
  beginChange();

  // 1) groups first — a group only gets seated if the whole group fits together
  const byGid = new Map();
  for (const g of state.unseated) {
    if (g.gid) {
      if (!byGid.has(g.gid)) byGid.set(g.gid, []);
      byGid.get(g.gid).push(g);
    }
  }
  const skippedGroups = [];
  for (const [gid, members] of byGid) {
    // prefer a table where the group is already partly seated
    let target = state.tables.find(t =>
      t.guests.some(g => g && g.gid === gid) && emptySeatCount(t) >= members.length);
    if (!target) {
      target = state.tables
        .filter(t => emptySeatCount(t) >= members.length)
        .sort((a, b) => emptySeatCount(a) - emptySeatCount(b))[0]; // tightest fit
    }
    if (target) seatIntoTable(target, members);
    else skippedGroups.push(gid);
  }

  // 2) ungrouped guests fill remaining seats table by table
  const singles = state.unseated.filter(g => !g.gid);
  for (const g of singles) {
    const t = state.tables.find(t => emptySeatCount(t) > 0);
    if (!t) break;
    seatIntoTable(t, [g]);
  }

  afterChange();
  const left = state.unseated.length;
  if (skippedGroups.length) {
    const names = skippedGroups.map(id => (getGroup(id) || { name: "?" }).name).join(", ");
    showToast(`No single table fits: ${names} — ${left} guest${left === 1 ? "" : "s"} left unseated`);
  } else if (left) {
    showToast(`Out of seats — ${left} guest${left === 1 ? "" : "s"} left unseated`);
  } else {
    showToast("Everyone seated 🎉");
  }
});

// ---------- Sidebar: add tables & fixtures ----------

document.querySelectorAll(".shape-card").forEach(btn => {
  btn.addEventListener("click", () => {
    const shape = btn.dataset.shape;
    const r = viewport.getBoundingClientRect();
    const wx = clamp((r.width / 2 - view.x) / view.z + rand(-60, 60), 100, WORLD_W - 100);
    const wy = clamp((r.height / 2 - view.y) / view.z + rand(-60, 60), 100, WORLD_H - 100);
    beginChange();
    const t = makeTable(shape, Math.round(wx), Math.round(wy));
    state.tables.push(t);
    selected = { kind: "table", id: t.id };
    afterChange();
  });
});

document.querySelectorAll(".chip-btn[data-fixture]").forEach(btn => {
  btn.addEventListener("click", () => {
    const r = viewport.getBoundingClientRect();
    const wx = clamp((r.width / 2 - view.x) / view.z + rand(-60, 60), 100, WORLD_W - 100);
    const wy = clamp((r.height / 2 - view.y) / view.z + rand(-60, 60), 100, WORLD_H - 100);
    beginChange();
    const f = makeFixture(btn.dataset.fixture, Math.round(wx), Math.round(wy));
    state.fixtures.push(f);
    selected = { kind: "fixture", id: f.id };
    afterChange();
  });
});

// ---------- Top bar actions ----------

$("#btnUndo").addEventListener("click", undo);
$("#btnRedo").addEventListener("click", redo);

$("#btnClear").addEventListener("click", () => {
  if (!confirm("Clear the whole chart? This removes all tables, guests and groups.")) return;
  beginChange();
  state = emptyState();
  selected = null;
  closeSeatPopover();
  afterChange();
  showToast("Chart cleared");
});

$("#btnShare").addEventListener("click", async () => {
  save();
  const encoded = encodeState(state);
  const url = location.origin + location.pathname + "#d=" + encoded;
  history.replaceState(null, "", "#d=" + encoded);
  try {
    await navigator.clipboard.writeText(url);
    showToast("Saved! Share link copied to clipboard");
  } catch (e) {
    prompt("Copy this share link:", url);
    showToast("Saved");
  }
});

// Import/Export dropdown
const dropdown = $("#ioDropdown");
const menu = dropdown.querySelector(".dropdown-menu");
$("#btnIO").addEventListener("click", (e) => {
  e.stopPropagation();
  menu.hidden = !menu.hidden;
});
document.addEventListener("click", (e) => {
  if (!dropdown.contains(e.target)) closeDropdown();
});
function closeDropdown() { menu.hidden = true; }

$("#menuExportJson").addEventListener("click", () => {
  closeDropdown();
  download("wedding-seating-chart.json", JSON.stringify(state, null, 2), "application/json");
  showToast("Layout exported");
});

$("#menuImportJson").addEventListener("click", () => {
  closeDropdown();
  $("#importFile").click();
});

$("#importFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const parsed = normalizeState(JSON.parse(await file.text()));
    if (!parsed) throw new Error("bad format");
    beginChange();
    state = parsed;
    selected = null;
    afterChange();
    showToast("Layout imported");
  } catch (err) {
    showToast("Couldn't import that file — expected a layout JSON export");
  }
});

$("#menuExportCsv").addEventListener("click", () => {
  closeDropdown();
  const rows = [["Table", "Seat", "Guest", "Child", "Dietary", "Group"]];
  const groupName = (gid) => (gid && (getGroup(gid) || {}).name) || "";
  for (const t of state.tables) {
    t.guests.forEach((g, i) => {
      if (g) rows.push([t.name, String(i + 1), g.name, g.kid ? "yes" : "", g.diet, groupName(g.gid)]);
    });
  }
  for (const g of state.unseated) {
    rows.push(["Unassigned", "", g.name, g.kid ? "yes" : "", g.diet, groupName(g.gid)]);
  }
  const csv = rows.map(r => r.map(csvCell).join(",")).join("\r\n");
  download("wedding-guest-list.csv", csv, "text/csv");
  showToast("Guest list exported");
});

function csvCell(v) {
  return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}

$("#menuSample").addEventListener("click", () => {
  closeDropdown();
  beginChange();
  state = sampleState();
  selected = null;
  afterChange();
  fitToView();
  showToast("Sample layout loaded");
});

function download(filename, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- Share-link encoding ----------

function encodeState(s) {
  const json = JSON.stringify(s);
  return btoa(String.fromCharCode(...new TextEncoder().encode(json)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeState(str) {
  try {
    const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return normalizeState(JSON.parse(new TextDecoder().decode(bytes)));
  } catch (e) {
    return null;
  }
}

// ---------- Keyboard ----------

document.addEventListener("keydown", (e) => {
  const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    if (inField) return;
    e.preventDefault();
    e.shiftKey ? redo() : undo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
    if (inField) return;
    e.preventDefault();
    redo();
  } else if ((e.key === "Delete" || e.key === "Backspace") && selected && !inField) {
    e.preventDefault();
    beginChange();
    if (selected.kind === "table") {
      const t = getTable(selected.id);
      if (t) state.unseated.push(...t.guests.filter(Boolean));
      state.tables = state.tables.filter(x => x.id !== selected.id);
    } else {
      state.fixtures = state.fixtures.filter(f => f.id !== selected.id);
    }
    selected = null;
    afterChange();
  } else if (e.key === "Escape") {
    if (!guestModal.hidden) closeGuestModal();
    else if (!pop.hidden) closeSeatPopover();
    else if (benchSel.size) { benchSel.clear(); renderBench(); renderWorld(); }
    else if (selected) { selected = null; render(); }
  }
});

// ---------- Toast ----------

let toastTimer = null;
function showToast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

// ---------- Boot ----------

function boot() {
  let loaded = null;

  const m = location.hash.match(/^#d=(.+)$/);
  if (m) loaded = decodeState(m[1]);

  if (!loaded) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) loaded = normalizeState(JSON.parse(raw));
    } catch (e) { /* ignore */ }
  }

  state = loaded || sampleState();
  fitToView();
  render();
}

window.addEventListener("resize", applyView);
boot();

})();
