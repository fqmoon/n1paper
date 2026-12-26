[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Release Notes

Only user-visible changes are listed here. Refactors, docs and internal test changes stay in the commit history.

The in-app Release Notes panel shows every line below verbatim as plain text, so entries use no inline Markdown (bold, backticks, links); write addresses out directly when needed.

A few things that do not change between versions:

- Version numbers in this file belong to the note-taking app itself. The SDK underneath has its own version numbers, independent of these; the two are not required to match.
- Document container version 0.1, compatibility starts at 0.50.0: documents exported from this version and later stay readable. Documents written before that are not covered by this promise; export and save important documents.
- Documents live only in this browser's local storage by default, isolated by address. Opening another address gives you an empty storage, and there is no account to recover it.

Versions are listed newest first.

## 0.53.0 (2026-12-27)

### Added
- PWA support: -1paper can be installed as an app, opening in its own window after installing it or adding it to the home screen in a supported browser; after the first online load finishes caching the offline assets, you can reopen it and keep writing while offline.
- Standalone-window and notch support: when installed as an app the interface keeps clear of screen safe areas, so the notch, Dynamic Island and bottom gesture bar no longer cover content.

### Improved
- Persistent storage: a Storage section in Settings shows whether the browser will keep this site's data and how much space is in use; when not granted you can choose Grant to ask the browser, and the adjacent help explains common reasons a request fails.

## 0.52.2 (2026-12-22)

### Improved
- Layer sidebar interaction: in the expanded layer sidebar, clicking the body of a layer row (number and effect name) now activates that layer, with a separate collapse arrow at the start of the row that only expands or collapses the section; the activation strip on the left is reduced to a centered static indicator that can no longer be clicked, focused or reached from the keyboard. For layers whose Shader ignores strokes, the row body is now a disabled title button and the whole title, effect name included, is dimmed.

### Fixed
- iOS not saving when leaving the page: refreshing or navigating away now also triggers pagehide, ending the stroke in progress and requesting an immediate save; on iOS, refreshing immediately after a stroke can still lose it, and closing a tab is not covered.
- Release notes English link: in the English interface, "See all release notes" now points to the English release notes instead of always pointing to the Chinese file.

## 0.52.1 (2026-12-22)

### Improved
- Switches and sliders in Settings: clicking the text beside them only opens or closes the help popover; it no longer toggles the switch, moves the slider, or focuses the control.

### Fixed
- Firefox on desktop and Android failed during startup before; it now opens into the editor normally.

## 0.52.0 (2026-12-14)

### Added
- The interface supports English: switching the language in Settings applies to the whole page, and first launch follows the browser language.
- Built-in template names follow the interface language: English in the English UI, while user-given template names stay verbatim; unregistered built-in templates fall back to the recorded name.
- Shader editor display text and warnings follow the interface language: built-in Shader parameter labels and descriptions use the source's default text and Simplified Chinese variants, and ABI hygiene warnings display in the corresponding language.

### Improved
- Auto-generated names are now consistent: a new template's default name is a compact timestamp just like a new document (for example 20261214_0930), with no "Untitled" prefix; "Duplicate" appends copy to the original name.
- Exported diagnostics log labels and headers are fixed in English regardless of the interface language.
- Long English Shader parameter names and layer-sidebar Shader titles wrap to the available width, up to three lines and then truncate with an ellipsis instead of clipping on one line.

## 0.51.0 (2026-12-09)

### Added
- The "-1paper" title at the top of the sidebar, together with the icon beside it, is the app menu: click it to open, and its three items are all about the app itself.
- Release notes: after an update they open automatically on first launch, saying what this version changed and which version you came from; afterwards you can open them any time from the app menu.
- Input guide: lists every way to write, erase, pan, zoom, undo and redo by intent, touch included; inputs gated by a setting name which one to turn on first.
- Project link: opens the repository in a new tab, the only item in this menu that leaves the app.

### Improved
- The settings dialog is no longer cut off at the top and bottom on short viewports; its content scrolls on its own.
- Links that leave the app end with an arrow when they have visible text, consistently across the project link, "See all release notes" in the release notes footer, and "Read the README" and "Report an issue" on the launch failure page.

### Fixed
- After closing the settings dialog, focus returns to the button that opened it.
- With the app menu open, pressing Escape or clicking elsewhere closes only the menu: it no longer collapses the sidebar floating over the canvas or leaves a stroke on the canvas.

## 0.50.1 (2026-12-07)

### Fixed
- On high-density screens the automatic render resolution used to sample 1 render pixel per 1 CSS pixel, so a DPR 3 device used only a third of its native resolution and strokes looked blurry. It now takes the higher of the CSS grid and 70% of native, and devices with DPR no more than 1.43 behave exactly as before. The "Auto" mark on the slider moves from 50% to 70% accordingly (at DPR 2), which adds a 50% step to the manual choices.
- The render resolution setting had no explanation before; the settings dialog now has a paragraph: the higher it is, the finer and the heavier it is, so turn it down if frames drop or the device gets hot.

### Improved
- The version label in the bottom-right corner and on the launch failure page now shows two numbers, app@X and sdk@Y, and the exported diagnostic log lists "App version" and "SDK version" on separate lines, so a bug report can tell the app version from the engine version.

## 0.50.0 (2026-12-03)

### Added
- The app is live: open it in a browser and write, no install and no sign-up. Documents, parameters and autosave all stay on your machine, with no server and no telemetry, so export before switching devices or addresses.
- Every layer is an editable WGSL shader. The two buttons on the right of the layer row open the template library and the shader editor; a failed compile names the line and the problem, and applying an edit redraws that layer immediately.
- Each layer's parameter panel is declared by that layer's own shader, so changing the shader changes how the stroke behaves, with no other place to sync parameters.
- Seven templates: water ink, grid paper, HUD, falling leaves, rainbow, ghost stroke and outline pen, plus a still experimental Cornell Box ray tracing example, tucked away on its own.
- One workspace holds multiple papers; a single paper exports as .n1paper and the whole workspace as .n1workspace, and an exported paper imports back unchanged.
- Rest the pen for half a second and the stroke becomes an eraser; erase finds hits on the GPU, and undo and redo cover both creating and erasing strokes.
