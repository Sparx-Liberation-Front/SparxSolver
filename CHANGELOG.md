# Changelog

Changes since v1.1.1.

## ADDITIONS:

- Shared automation engine for desktop (Playwright) and mobile (Flutter WebView): one page engine, tool runtime, system prompt, and agent loop.
- App-hosted MCP server. Desktop serves Streamable HTTP at `http://127.0.0.1:3000/mcp`; the mobile WebView hosts the same server in memory and connects to it with a real MCP client. Mobile now runs an MCP self-check on load and reports ready tools.
- Calculator, graphing calculator, and QuickJS code sandbox tools (`calculator_evaluate`, `calculator_graph`, `code_sandbox`), plus `playwright_batch` for click/fill/wait sequences in one tool call.
- Model rotation across saved providers, API keys, and ticked models. Each key x model pair gets a turn, then the agent moves to the next saved provider. **Full fallback rounds** controls retries.
- Per-provider saved profiles (keys, base URL, selected models, screenshots setting) with clickable saved-provider chips.
- Model picker that loads the live model list when possible, with search, All/Free/Paid filters, and tags for power, quota, vision, tools, and Sparx suitability.
- Live chat and autopilot page at `http://localhost:3000` with compact tool-call cards. Click a card to expand a table with the tool, clicked element, Data AI ID, selector, value, result, and batch steps.
- Chrome extension opens the solver in split view beside the Sparx homework tab (homework left, solver right; Chrome 155+).
- [DESKTOP] Self-contained installers:
  - Windows: NSIS `sparxsolver-installer-windows.exe` with installer/uninstaller, Desktop and Start Menu shortcuts, and Apps & Features entry.
  - macOS: `sparxsolver-installer-macos.pkg` with `/Applications/SparxSolver.app` and `sparxsolver` / `sparxsolver-uninstall` commands.
  - Linux: `sparxsolver-installer-linux.deb` with `/opt/sparxsolver`, `sparxsolver` / `sparxsolver-uninstall` commands, desktop entry, and menu icon.
  - Each installer bundles its own Node.js runtime, app bundles, `node_modules`, and Playwright Chromium. Nothing is installed outside the SparxSolver folder; user data goes to the per-user application data folder.
- [DESKTOP] Scoop manifest (`sparxsolver.json`) generated for the Windows NSIS installer, so Scoop can install the app from the same `.exe`.
- [DESKTOP] Installer, shortcut, app, and menu icons generated from `extension/public/logo.png`, plus a favicon for the local solver page.
- [DESKTOP] Reusable `build-installers.yml` workflow; `publish-update.yml` now reuses it for desktop releases.
- [MOBILE] Bottom navigation with five pages: Browser, Chat, Bookwork, Logs, and Settings. All pages stay alive in memory when switching tabs.
- [MOBILE] Browser page with website switcher: Sparx Maths, Sparx Science, or any custom homework URL, with back/forward/reload controls.
- [MOBILE] Full desktop feature parity in the app: chat mode, autopilot, expandable tool-call tables, provider rotation, model checklist with filters, bookwork notes/view/export (Markdown and HTML), live logs, and MCP status.
- [MOBILE] Windows desktop Flutter target for local development testing. It is not built or released by any workflow.
- `CHANGELOG.md`.

## REMOVALS:

- Python installer (`installer/installer.py`) and PyInstaller build script (`build-installer-exe.py`).
- PyInstaller, customtkinter, and pillow build dependencies from the installer workflows.
- `playwright_evaluate` / JavaScript execution as an agent tool.
- The old extension side panel. The extension now opens the solver page instead.
- [MOBILE] Side drawers and the single-page layout.
- [MOBILE] Fixed Sparx Maths-only start page.

## CHANGES:

- [DESKTOP] Installers no longer download Node.js, packages, or Chromium at install time. Everything is bundled inside the installer and unpacked into the SparxSolver directory.
- [DESKTOP] Linux and macOS installer artifacts now use `.deb` and `.pkg` names; release checks were updated.
- [DESKTOP] `publish-update.yml` desktop job now calls `build-installers.yml` instead of building with Python.
- [DESKTOP] Agent prompts for 30+ second human thinking waits (1-2 minutes typical). **Debug mode** shortens waits to a few seconds.
- [DESKTOP] Autopilot keeps the same conversation and progress when a model fails or is rate-limited, then retries with rotation.
- OpenRouter default model is `openrouter/free`.
- [MOBILE] Flutter app split into focused files: models, state, pages, widgets, utilities, and theme.
- [MOBILE] API keys field accepts multiple lines (one key per line) with Enter inserting a newline.
- [MOBILE] Settings persist per provider and migrate older single-provider settings automatically.
- [MOBILE] Windows development build instructions include the NuGet and WebView2 requirements.
- Settings, bookwork, chat, and live logs update through live bridge events instead of reloading the page.

## BUGFIXES:

- [MOBILE] Fixed Android release build by updating Android Gradle Plugin from 9.1.0 to 9.1.1 and Gradle from 9.3.1 to 9.5.0.
- [MOBILE] Fixed Windows build error `A value of type 'bool' can't be assigned to a variable of type 'int'` in `_settingsPayload`.
- [MOBILE] Fixed API keys that could not be entered on multiple lines.
- [MOBILE] Fixed page refresh/reset when switching tabs by keeping all pages in an `IndexedStack`.
- [MOBILE] Fixed Windows desktop dev build with newer MSVC: added `/FS`, silenced the experimental coroutine deprecation error, and set CMake policy CMP0175 default to silence the `flutter_inappwebview_windows` warning.
- [DESKTOP] Chromium no longer opens an empty `about:blank` tab at launch.
- [DESKTOP] Failed batch tool cards now show the failing step error in the compact row.
- [DESKTOP] Tool-card details drop huge element arrays, HTML snippets, and image data so the UI stays fast.
