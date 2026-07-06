# Free Wedding Seating

A free, no-signup wedding seating chart planner, inspired by
[freeweddingseating.com](https://freeweddingseating.com/). Built as a single
static page — no build step, no dependencies, no backend.

## Run it

Open `index.html` in a browser, or serve the folder:

```sh
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Features

- **Table presets** — editable cards in the sidebar (Round, Long, Square,
  Oval by default). Click one to drop that table on the floor; hover to edit
  its name/shape/seats/dimensions or delete it, and add your own custom
  presets with the “＋ New preset” card.
- **Real-world sizes** — the canvas is to scale (1 grid square = 2.5 ft).
  Round and oval tables resize with a slider; square and long tables take
  exact width × depth in feet, and so do the venue fixtures.
- **Rotate & flip** — every table and fixture has a rotation slider
  (0–180° in 5° steps) plus horizontal/vertical flip buttons for tables.
  Table labels stay upright while the seats rotate around them.
- **Copy & paste** — duplicate any table or fixture from its edit panel, or
  select it and use Ctrl+C / Ctrl+V. Copies keep size, rotation, flip, and
  guests; “Clear guests” empties a pasted copy in one click.
- **Guest list** — paste a list (one guest per line) to load everyone into a
  master guest list. Guests already placed at a table appear greyed out, so
  you always see who still needs a seat. Select available guests and click an
  empty seat to place them, or hit **Auto-seat**.
- **Guests** — click any empty seat to add or edit a guest (name, child flag,
  dietary note V/VG/GF). Guests appear as chips around the table; children get
  gold chips.
- **Groups** — select unseated guests and group them (or set a group in the
  seat editor). Grouped guests get a shared color dot, auto-seat always keeps
  a group at one table, and the sidebar warns if a group ends up split.
- **Table editing** — select a table to rename it, add/remove seats, resize,
  rotate, flip, duplicate, clear/unseat guests, or delete it. The sidebar
  lists every table with its fill count and dimensions.
- **Venue fixtures** — draggable, resizable, rotatable Dance Floor, DJ Booth,
  and Bar blocks, plus “＋ Custom” sections you can name anything (photo
  booth, booze cart, gift table…).
- **Canvas** — pan by dragging the floor, zoom with the scroll wheel or the
  +/− buttons.
- **Undo / redo** — buttons or `Ctrl+Z` / `Ctrl+Shift+Z`. `Delete` removes the
  selected table or fixture.
- **Save & Share** — persists to `localStorage` automatically and generates a
  share link with the whole chart encoded in the URL hash.
- **Import / Export** — export or import the layout as JSON, export the guest
  list as CSV, or load the sample layout.

## Files

| File         | Purpose                          |
| ------------ | -------------------------------- |
| `index.html` | Page structure                   |
| `styles.css` | All styling                      |
| `app.js`     | State, rendering, and interactions |
