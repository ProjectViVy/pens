# The PENS panel

PENS opens on the middle page of a tablet desktop. The same local files
serve the standalone Electron window and the PENS tab in DIVA.

| File | Role |
| --- | --- |
| `index.html` | Status bar, three desktop pages, dock, app frame, search and task switcher. |
| `panel/desktop.js`, `panel/apps.js` | Page navigation, application sessions, shared widgets and local tools. |
| `panel/tablet.css`, `panel/apps.css`, `panel/tiles.css`, `panel/artwork.js` | Layout, appearance tokens, local SVG symbols and icons. |
| `apps/accounts/` | Connection status, setup and verification for Google, Feishu and GitHub. |
| `main.cjs` | Electron 45.4.1 window, 1280×900 (min 480×420); `contextIsolation` and `sandbox` on, Node integration off, popups and navigation denied, F11 toggles fullscreen, no application menu. Registers the application IPC. |
| `preload.cjs` | Exposes account operations and open/close commands for the two stage windows. |
| `app-window.cjs` | Shared child-window behaviour: own session partition, own renderer, sandbox, no preload, app-origin navigation only, `backgroundThrottling` off, fixed title. |
| `stage-session.cjs` | Starts `apps/stage-app/server.mjs` as its own process on a free loopback port with a per-session token. |
| `stage-window.cjs` | Registers the 数字人 window on top of `app-window.cjs`. |
| `vidol-session.cjs` | Starts DivaVidol (`next dev` in `apps/diva-vidol`, the VRM stage fork) on a free loopback port; explicit error if dependencies are missing. |
| `vidol-window.cjs` | Registers the DivaVidol window. `package-win.cjs` is the `@electron/packager` build for Windows x64: `dist/PENS-win32-x64/` plus a zip. Models, Cubism Core, `node_modules` and `.next` are excluded. |

## Tablet design

- **User direction** — A classic tablet layout, using the second reference for
  the large clock on the left, widgets above the apps on the right and a split
  dock. Preserve the open space around the clock.
- **Implementation choice** — Keep the PENS wordmark at the top left. Use
  `panel/glass.svg` as a full-bleed wallpaper, `panel/lake.png` for the notebook
  and clock, and `panel/sunrise.svg` for the empty album. The album switches
  to the latest locally imported photo for this session.
- **Implementation choice** — On 常用, place the focus and note widgets above
  six apps. Put the calendar and quick actions on 今日 to the left and all
  15 apps on 全部应用 to the right. In portrait, center the clock above the
  widgets. Keep the dock and page control accessible on all three pages.
- **Implementation choice** — Use the light clock typeface in `--time-font`,
  `--glass` for widgets and `--surface` for app panels. Use `--ink` and
  `--muted` inside panels and shadowed white labels over the wallpaper.
  Respect reduced motion and preserve keyboard focus when returning home.
- **User direction** — PENS can follow the active DIVA skin without replacing
  the tablet layout or restarting applications.
- **Implementation choice** — The embedded launcher follows by default.
  Standalone windows opt in from 设置 → 主题与外观. The preview, widget
  surfaces, page control, application labels, dialogs and account view use
  the resolved palette in `panel/appearance.css`. Keep photos, drawings and
  stage renderers independent. Disabling follow restores the local theme.
  `appearance.cjs` shares only the palette, scheme, skin ID and revision.

## Operations

Swipe, drag or use the left and right arrows to change pages. Ctrl+K searches
the apps. Escape returns to the previous desktop page. The top-right
overlapping windows button opens the task switcher.

- **Implemented:** notes (autosaved), calendar, reminders, contacts, files,
  photos, drawing board, clock, calculator, reading, focus timer, settings
  (dark mode and desktop tone).
- **Real applications:** 数字人 and DivaVidol each start a separate process and
  open in their own window ([D-010](DECISIONS.md), [D-012](DECISIONS.md)); the
  panel itself renders no character and no chat.
- **Removed placeholders:** 语音伙伴, 小游戏 and 数独 are gone rather than
  hidden, and so is the 游戏 page they lived on.
- **Persistence:** only `pens-notes`, `pens-tasks`, `pens-contacts` and
  `pens-appearance` are written to `localStorage`. Photo and file lists live in
  memory for the current session only. (Storage keys keep their original names;
  renaming them would drop existing notes.)
- **No network in the panel:** no `fetch`, `XMLHttpRequest`, WebSocket, or
  external URL in `index.html`. The applications have their own clients; that
  code never loads in the panel's window.

## Run

```
npm install
npm start            # electron .
npm run package:win  # writes dist/PENS-win32-x64/ and a zip
```

An elevated shell needs `--no-sandbox`; a process without a writable `%APPDATA%`
needs `--user-data-dir=<writable path>`.

DivaVidol needs its own dependencies once:
`cd apps/diva-vidol && npm install --legacy-peer-deps`.

## Stage applications

Both entries work the same way: start a process, then open a window on it.

- **数字人** — `stage-session.cjs` starts the stage process, then a window titled
  数字人 loads `http://127.0.0.1:<port>/`.
- **DivaVidol** — `vidol-session.cjs` runs `next dev` in `apps/diva-vidol` (3D classroom + VRM character)
  (the first launch compiles the app), then a window titled DivaVidol loads it.
- Both windows are independent of the panel: separate renderer, separate
  session partition, no Node, no preload, throttling off. Measured with the
  smoke test for the stage: 61 fps while the panel is visible and 61 fps while
  it is hidden.
- The close action in the task switcher closes the matching window. Quitting the
  panel stops the processes it started.
- Missing model or Cubism Core is shown by the stage page itself, not by the
  panel. Both assets are local-only and gitignored.

## Verification

`tools/smoke/` is a small Electron app directory. Run it with the flags this
environment needs (an elevated shell needs `--no-sandbox`; a shell without a
writable `%APPDATA%` needs `--user-data-dir`):

```
npx electron --no-sandbox --user-data-dir=<writable dir> tools/smoke
```

It clicks the 数字人 tile, checks the new window, records the renderer and
canvas state, measures frames with the panel visible and hidden, then closes
the stage via the task switcher and checks that the window is gone.
It writes `smoke.log` and two PNGs to `$PENS_SMOKE_OUT`.

## Provenance

Imported on 2026-11-22 (Asia/Shanghai) from the owner's Open Design project
`pens-demo`; its HTML artifact was created 2026-11-11. Authoring directory:
`%APPDATA%\Open Design\namespaces\release-stable-win\data\projects\578dd190-e4b3-44fd-81b0-9e9bd637b134`.
The files first landed in `apps/pens-ui/` and were moved to the repository root
by D-009 without content changes.

- Copied byte-identical: `index.html`, `main.cjs`, `package-win.cjs`.
- Changed: `package.json` (`name` `pens-demo` → `pens-ui`, description).
- Added: this document and `.gitignore`.
- Not imported: `node_modules/`, `dist/` (a 507 MB packaged build),
  `.file-versions/` (eight HTML snapshots), `.od-frames/`, `.od-skills/`, and
  `index.html.artifact.json` (Open Design bookkeeping).
- Changed by D-010: the placeholder entries, their page, their empty-state
  branch, and the digital-human tile's in-app page; added the child-window
  wiring.
- Changed by D-011: every visible product name became DIVA-OLV; reverted by
  D-017 back to PENS.
- Changed by D-012: the 数字人 page gained DivaVidol; both applications share
  `app-window.cjs`.

## Boundaries

The account panel calls the desktop bridge. The Host and provider processes
own verification and credentials. Leaving this app discards the form and
detaches its status view. Stage applications run in separate renderers.
