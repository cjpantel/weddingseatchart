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

- **Four table types** — Round (8 seats), Long banquet (8), Square (4), Oval (8);
  click a card in the sidebar to add one, then drag it anywhere on the floor.
- **Real-world sizes** — the canvas is to scale (1 grid square = 2.5 ft).
  Round and oval tables resize with a slider; square and long tables take
  exact width × depth in feet, and so do the venue fixtures.
- **Guests** — click any empty seat to add a guest (name, child flag, dietary
  note V/VG/GF). Guests appear as chips around the table; children get gold chips.
- **Guest list import** — paste a list (one guest per line) to load everyone
  as *unseated* guests, then select them and click an empty seat to place them,
  or hit **Auto-seat** to fill tables automatically.
- **Groups** — select unseated guests and group them (or set a group in the
  seat editor). Grouped guests get a shared color dot, auto-seat always keeps
  a group at one table, and the sidebar warns if a group ends up split.
- **Table editing** — select a table to rename it, add/remove seats, resize it,
  clear or unseat guests, or delete the table. The sidebar lists every table
  with its fill count and dimensions.
- **Venue fixtures** — draggable Dance Floor, DJ Booth, and Bar blocks.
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
