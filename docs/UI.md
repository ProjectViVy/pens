# The PENS panel

PENS opens on the middle page of a tablet desktop. The same local files
serve the standalone Electron window and the PENS tab in DIVA.

| File | Role |
| --- | --- |
| `index.html` | Status bar, three desktop pages, dock, app frame, search and task switcher. |
| `panel/desktop.js`, `panel/apps.js` | Page navigation, application sessions, widget interactions and local storage. |
| `panel/widgets.js`, `panel/widgets.css`, `panel/layout.js` | Desktop editing, widget data, per-page storage and grid placement. |
| `panel/tablet.css`, `panel/apps.css`, `panel/tiles.css`, `panel/artwork.js` | Layout, appearance tokens, local SVG symbols and icons. |
| `apps/skills/`, `host/skill-manager.mjs` | External skill packs, read-only app skills and live Host checks. |
| `apps/accounts/` | Connection status, setup and verification for Google, Feishu and GitHub. |
| `main.cjs` | Electron 45.4.1 window, 1280×900 (min 480×420); `contextIsolation` and `sandbox` on, Node integration off, popups and navigation denied, F11 toggles fullscreen, no application menu. Registers the application IPC. |
| `preload.cjs` | Exposes account and skill operations and open/close commands for the two stage windows. |
| `app-window.cjs` | Shared child-window behaviour: own session partition, own renderer, sandbox, no preload, app-origin navigation only, `backgroundThrottling` off, fixed title. |
| `stage-session.cjs` | Starts `apps/stage-app/server.mjs` as its own process on a free loopback port with a per-session token. |
| `stage-window.cjs` | Registers the 数字人 window on top of `app-window.cjs`. |
| `vidol-session.cjs` | Starts DivaVidol (`next dev` in `apps/diva-vidol`, the VRM stage fork) on a free loopback port; explicit error if dependencies are missing. |
| `vidol-window.cjs` | Registers the DivaVidol window. `package-win.cjs` is the `@electron/packager` build for Windows x64: `dist/PENS-win32-x64/` plus a zip. Models, Cubism Core, `node_modules` and `.next` are excluded. |

## Tablet design

- **User direction** — A classic tablet layout, using the second reference for
  the large clock on the left, widgets on the right and a compact
  dock for 账号连接 and 技能管理.
- **Implementation choice** — Keep the PENS wordmark at the top left. The home
  screen and its preview share one diagonal CSS gradient in `panel/appearance.css`.
  It uses the desktop palette or local light and dark tones. Keep
  `panel/lake.png` for the note widget and `panel/sunrise.svg` for the empty album. The album switches
  to the latest locally imported photo for this session.
- **Implementation choice** — 常用 groups the clock, focus timer and note.
  The 数字人 shortcut sits below the widgets on the left.
  In portrait the clock sits above the other two widgets. 今日 on the left groups
  the album, tasks and calendar. The third page starts with 云端快递 and Buddy Brain,
  plus DivaVidol when available. The dock remains visible across icon pages
  with 15 positions each (5 × 3 landscape, 3 × 5 portrait).
- **Implementation choice** — Use the light clock typeface in `--time-font`,
  `--glass` for widgets and `--surface` for app panels. Use `--ink` and
  `--muted` inside panels and shadowed white labels over the wallpaper.
  Respect reduced motion and preserve keyboard focus when returning home.
- **User direction** — PENS can follow the active DIVA skin without replacing
  the tablet layout or restarting applications.
- **Implementation choice** — The desktop gear next to Minimize controls
  DIVA, DSH and PENS. Standalone windows follow the latest desktop snapshot
  automatically. Local controls are available until the first snapshot.
  The standalone palette button opens a local preview. Widget
  surfaces, page control, application labels, dialogs and account view use
  the resolved palette in `panel/appearance.css`. Keep photos and
  stage renderers independent.
  `appearance.cjs` shares only the palette, scheme, skin ID and revision.

## Operations

Swipe, drag or use the left and right arrows to change pages. Ctrl+K searches
the apps. Escape returns to the previous desktop page. The top-right
overlapping windows button opens the task switcher.

On 常用, swipe right for 今日 and left for 全部应用. A swipe can start on
a button or empty space. Choose 编辑 on either widget page to pause paging.
Drag a card or an icon to reposition it. Drag the lower right handle to
resize a card. Arrow keys also work on either handle. Use the minus button
to remove an item from the page and 添加 to insert widgets or app icons.
完成 commits the draft. 取消 or Escape discards it. 恢复默认 resets the
current draft to the responsive layout. The dock stays fixed.

On app pages, hold an icon for 350 ms to pick it up. Drop between icons
to reorder or on another icon to create a folder. Open a folder to rename
it or lift an app out. Hold at an edge to change pages or create a new
page at the right. Escape cancels the drag. The local `pens-library-v1`
layout preserves page breaks, discards empty pages and unwraps singletons.

- The dock, library, app shortcuts and search share one list of native
  apps. 账号连接 and 技能管理 open in the panel. The six widgets open dialogs on the
  current page. They never create entries in search or the task switcher.
- 数字人 and DivaVidol open in separate windows. DivaVidol appears only
  when Next and its public scene resources are present.
- In addition to `pens-notes`, `pens-tasks` and `pens-appearance`,
  local storage holds `pens-layout-v1-main-page` and `pens-layout-v1-today-page`.
  A saved layout uses a 12-column, 8-row grid. An empty list represents a
  blank page. Skip unavailable app shortcuts before validating a saved
  layout. A null, invalid or retired-only layout loads the defaults.
  Reading a layout leaves the original data intact. Each client uses
  its own profile. Imported photos stay in memory for this session.
- **No network in the panel:** no `fetch`, `XMLHttpRequest`, WebSocket, or
  external URL in `index.html`. The applications have their own clients; that
  code never loads in the panel's window.

## Skill management

Choose 导入文件夹 to copy a trusted folder containing SKILL.md or a pure
PENS skill bundle. Use 打开文件夹 to edit the installed copy. The switch
moves the pack between `bundles` and `disabled-skills` in PENS_HOME.
Removal requires confirmation and moves the pack to `removed-skills`.
Reimport the archived manifest folder to restore it. App-provided skills
are read-only. The panel renders the Host's skill text as plain text and
refreshes on MSP manifest changes. No source paths are accepted over IPC.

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
