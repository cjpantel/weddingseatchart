/* Free Wedding Seating — seating chart planner */
(() => {
"use strict";

const STORAGE_KEY = "weddingseating:v1";
const WORLD_W = 1700;
const WORLD_H = 1150;
const SEAT_PAD = 24; // distance from table edge to seat center

const SHAPE_DEFAULTS = {
  round:  { seats: 8 },
  long:   { seats: 8 },
  square: { seats: 4 },
  oval:   { seats: 8 },
};

const FIXTURE_DEFAULTS = {
  dance: { label: "Dance Floor", w: 260, h: 190 },
  dj:    { label: "DJ Booth",    w: 130, h: 52 },
  bar:   { label: "Bar",         w: 150, h: 56 },
};

// ---------- State ----------

let state = null;              // { tables: [], fixtures: [] }
let view = { x: 0, y: 0, z: 1 };
let selected = null;           // { kind: 'table'|'fixture', id }
let undoStack = [];
let redoStack = [];
let idSeq = 1;

const $ = (sel) => document.querySelector(sel);
const viewport = $("#viewport");
const world = $("#world");

function uid() { return "n" + (idSeq++) + "_" + Math.random().toString(36).slice(2, 7); }

function guest(name, opts = {}) {
  return { name, kid: !!opts.kid, diet: opts.diet || "" };
}

function makeTable(shape, x, y, name, seats) {
  const n = seats || SHAPE_DEFAULTS[shape].seats;
  return { id: uid(), name: name || nextTableName(), shape, x, y,
           seats: n, guests: Array.from({ length: n }, () => null) };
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
  return { id: uid(), type, label: d.label, x, y, w: d.w, h: d.h };
}

function emptyState() {
  return {
    tables: [],
    fixtures: [
      makeFixture("dance", 330, 290),
      makeFixture("dj", 330, 470),
      makeFixture("bar", 1420, 210),
    ],
  };
}

function sampleState() {
  const s = { tables: [], fixtures: [] };

  const head = makeTable("square", 850, 250, "Head Table", 6);
  head.guests = [
    guest("Bride"), guest("Groom"), guest("Best Man"),
    guest("Maid of Honor"), guest("Bridesmaid"), guest("Groomsman"),
  ];

  const fam1 = makeTable("round", 430, 620, "Family 1", 8);
  fam1.guests = [
    guest("Mom (Bride)"), guest("Dad (Bride)"), guest("Grandma", { diet: "GF" }),
    guest("Grandpa"), null, guest("Aunt Sarah"), guest("Uncle John"), null,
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
  return s;
}

// ---------- Undo / redo / persistence ----------

function beginChange() {
  undoStack.push(JSON.stringify(state));
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
}

function afterChange() {
  save();
  render();
}

function undo() {
  if (!undoStack.length) return;
  redoStack.push(JSON.stringify(state));
  state = JSON.parse(undoStack.pop());
  closeSeatPopover();
  save();
  render();
}

function redo() {
  if (!redoStack.length) return;
  undoStack.push(JSON.stringify(state));
  state = JSON.parse(redoStack.pop());
  closeSeatPopover();
  save();
  render();
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* private mode */ }
}

function normalizeState(raw) {
  if (!raw || typeof raw !== "object") return null;
  const s = { tables: [], fixtures: [] };
  for (const t of Array.isArray(raw.tables) ? raw.tables : []) {
    if (!t || !SHAPE_DEFAULTS[t.shape]) continue;
    const seats = Math.min(20, Math.max(1, parseInt(t.seats, 10) || SHAPE_DEFAULTS[t.shape].seats));
    const guests = Array.from({ length: seats }, (_, i) => {
      const g = Array.isArray(t.guests) ? t.guests[i] : null;
      if (!g || typeof g.name !== "string" || !g.name.trim()) return null;
      return guest(g.name.trim().slice(0, 60), { kid: !!g.kid, diet: ["V", "VG", "GF"].includes(g.diet) ? g.diet : "" });
    });
    s.tables.push({ id: uid(), name: String(t.name || "Table").slice(0, 40), shape: t.shape,
                    x: clamp(+t.x || 0, 0, WORLD_W), y: clamp(+t.y || 0, 0, WORLD_H),
                    seats, guests });
  }
  for (const f of Array.isArray(raw.fixtures) ? raw.fixtures : []) {
    if (!f || !FIXTURE_DEFAULTS[f.type]) continue;
    const d = FIXTURE_DEFAULTS[f.type];
    s.fixtures.push({ id: uid(), type: f.type, label: String(f.label || d.label).slice(0, 40),
                      x: clamp(+f.x || 0, 0, WORLD_W), y: clamp(+f.y || 0, 0, WORLD_H),
                      w: clamp(+f.w || d.w, 30, 800), h: clamp(+f.h || d.h, 30, 800) });
  }
  return s;
}

function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

// ---------- Geometry ----------

function tableDims(t) {
  switch (t.shape) {
    case "round": {
      const r = Math.max(48, 26 + t.seats * 4);
      return { w: r * 2, h: r * 2, r };
    }
    case "oval":
      return { w: 170, h: 108 };
    case "square": {
      const s = t.seats > 4 ? 118 : 96;
      return { w: s, h: s };
    }
    case "long":
      return { w: Math.max(200, t.seats * 26), h: 72 };
  }
}

// Seat center positions relative to the table center.
function seatOffsets(t) {
  const n = t.seats;
  const d = tableDims(t);
  const out = [];
  if (t.shape === "round") {
    const R = d.r + SEAT_PAD;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      out.push({ x: R * Math.cos(a), y: R * Math.sin(a) });
    }
  } else if (t.shape === "oval") {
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

function renderWorld() {
  world.innerHTML = "";
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;

  for (const f of state.fixtures) {
    const el = document.createElement("div");
    el.className = `fixture fixture-${f.type}` +
      (selected && selected.kind === "fixture" && selected.id === f.id ? " selected" : "");
    el.style.left = f.x + "px";
    el.style.top = f.y + "px";
    el.style.width = f.w + "px";
    el.style.height = f.h + "px";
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
        chip.textContent = g.name + (g.diet ? " · " + g.diet : "");
        seat.appendChild(chip);
        seat.title = "Edit guest";
      } else {
        seat.innerHTML = `<div class="seat-empty"></div>`;
        seat.title = "Add guest";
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
  $("#tableCount").textContent = state.tables.length;

  const list = $("#tableList");
  list.innerHTML = "";
  for (const t of state.tables) {
    const filled = t.guests.filter(Boolean).length;
    const card = document.createElement("div");
    card.className = "table-card" +
      (filled >= t.seats ? " full" : "") +
      (selected && selected.kind === "table" && selected.id === t.id ? " selected" : "");
    card.innerHTML = `<h3></h3><div class="meta"><span class="dot"></span><span>${filled}/${t.seats} guests</span></div>`;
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

function renderEditPanel() {
  const panel = $("#editPanel");
  const t = selected && selected.kind === "table" ? getTable(selected.id) : null;
  if (!t) { panel.innerHTML = ""; return; }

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
  // keep the canvas label live while typing (no history churn)
  nameInput.addEventListener("input", () => {
    const el = world.querySelector(`.table[data-id="${t.id}"] .table-name`);
    if (el) el.textContent = nameInput.value.trim() || t.name;
  });

  $("#epSeatMinus").addEventListener("click", () => changeSeats(t, -1));
  $("#epSeatPlus").addEventListener("click", () => changeSeats(t, +1));

  const gl = $("#epGuests");
  t.guests.forEach((g, i) => {
    const row = document.createElement("div");
    row.className = "ep-guest";
    const name = document.createElement("span");
    name.className = "g-name" + (g ? "" : " empty");
    name.textContent = g ? g.name + (g.diet ? " · " + g.diet : "") + (g.kid ? " (child)" : "") : `Seat ${i + 1} — empty`;
    row.appendChild(name);
    if (g) {
      const x = document.createElement("button");
      x.className = "g-x";
      x.title = "Remove guest";
      x.textContent = "✕";
      x.addEventListener("click", () => {
        beginChange();
        t.guests[i] = null;
        afterChange();
      });
      row.appendChild(x);
    } else {
      row.style.cursor = "pointer";
      row.title = "Add guest";
      row.addEventListener("click", () => {
        const seatEl = world.querySelector(`.seat[data-table-id="${t.id}"][data-seat="${i}"]`) ||
                       world.querySelector(`.seat[data-seat="${i}"]`);
        openSeatPopover(t.id, i, seatEl);
      });
    }
    gl.appendChild(row);
  });

  $("#epClearGuests").addEventListener("click", () => {
    if (!t.guests.some(Boolean)) return;
    beginChange();
    t.guests = t.guests.map(() => null);
    afterChange();
  });

  $("#epDelete").addEventListener("click", () => {
    beginChange();
    state.tables = state.tables.filter(x => x.id !== t.id);
    selected = null;
    afterChange();
  });
}

function changeSeats(t, delta) {
  const n = clamp(t.seats + delta, 1, 20);
  if (n === t.seats) return;
  beginChange();
  if (n < t.seats) {
    // keep assigned guests, drop empty seats first
    const kept = t.guests.filter(Boolean).slice(0, n);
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
    // pan the canvas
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

// Seat clicks (assign / edit guests)
viewport.addEventListener("click", (e) => {
  const seatEl = e.target.closest(".seat");
  if (!seatEl) return;
  openSeatPopover(seatEl.dataset.tableId, +seatEl.dataset.seat, seatEl);
});

// ---------- Seat popover ----------

const pop = $("#seatPopover");
let popTarget = null; // { tableId, seat }

function openSeatPopover(tableId, seatIdx, anchorEl) {
  const t = getTable(tableId);
  if (!t) return;
  popTarget = { tableId, seat: seatIdx };
  const g = t.guests[seatIdx];
  $("#popName").value = g ? g.name : "";
  $("#popKid").checked = g ? !!g.kid : false;
  $("#popDiet").value = g ? g.diet : "";
  $("#popRemove").style.display = g ? "" : "none";
  pop.hidden = false;

  // position near the seat, clamped to the window
  let x = window.innerWidth / 2 - 125, y = window.innerHeight / 2 - 90;
  if (anchorEl) {
    const r = anchorEl.getBoundingClientRect();
    x = r.left + r.width / 2 - 125;
    y = r.bottom + 10;
  }
  const pw = 250, ph = pop.offsetHeight || 180;
  x = clamp(x, 8, window.innerWidth - pw - 8);
  if (y + ph > window.innerHeight - 8) y = Math.max(8, (anchorEl ? anchorEl.getBoundingClientRect().top : y) - ph - 10);
  pop.style.left = x + "px";
  pop.style.top = y + "px";
  $("#popName").focus();
  $("#popName").select();
}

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
  const next = name ? guest(name.slice(0, 60), { kid: $("#popKid").checked, diet: $("#popDiet").value }) : null;
  if (JSON.stringify(prev) !== JSON.stringify(next)) {
    beginChange();
    t.guests[popTarget.seat] = next;
    closeSeatPopover();
    afterChange();
  } else {
    closeSeatPopover();
  }
}

$("#popSave").addEventListener("click", commitSeatPopover);
$("#popRemove").addEventListener("click", () => {
  if (!popTarget) return;
  const t = getTable(popTarget.tableId);
  if (t && t.guests[popTarget.seat]) {
    beginChange();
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

function rand(min, max) { return min + Math.random() * (max - min); }

// ---------- Top bar actions ----------

$("#btnUndo").addEventListener("click", undo);
$("#btnRedo").addEventListener("click", redo);

$("#btnClear").addEventListener("click", () => {
  if (!confirm("Clear the whole chart? This removes all tables and guests.")) return;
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
  const rows = [["Table", "Seat", "Guest", "Child", "Dietary"]];
  for (const t of state.tables) {
    t.guests.forEach((g, i) => {
      if (g) rows.push([t.name, String(i + 1), g.name, g.kid ? "yes" : "", g.diet]);
    });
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
    if (selected.kind === "table") state.tables = state.tables.filter(t => t.id !== selected.id);
    else state.fixtures = state.fixtures.filter(f => f.id !== selected.id);
    selected = null;
    afterChange();
  } else if (e.key === "Escape") {
    if (!pop.hidden) closeSeatPopover();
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
