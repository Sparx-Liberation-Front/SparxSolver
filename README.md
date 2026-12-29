# SparxSolver

An automated open-source homework assistant for Sparx Maths and Sparx Science. It works with **any AI model**: Google Gemini, OpenAI, Anthropic Claude, OpenRouter, Groq, Mistral, DeepSeek, local Ollama models, and any OpenAI-compatible endpoint.

> [!IMPORTANT]
> **Disclaimer:** Sparx Liberation Front is an independent open-source project and is not affiliated with, endorsed by, or sponsored by Sparx Learning.

## How it works

- The page tools (`get_screenshot_and_html`, `playwright_click`, `playwright_fill`, `playwright_batch`, `calculate_answer`, `get_bookwork_answer`, `task_done`, `set_mode`) and the maths tools (`calculator_evaluate`, `calculator_graph`, `code_sandbox`) are exposed by an **MCP server hosted by the app itself**.
- On desktop the MCP server is served over Streamable HTTP at `http://127.0.0.1:3000/mcp`. External MCP clients can also connect to it.
- On mobile the same MCP server runs in memory inside the WebView bridge.
- The built-in AI agent connects to that MCP server with a real MCP client, and the provider layer translates the MCP tools to each model provider's tool-calling API.
- Desktop (Playwright) and mobile (Flutter WebView) share one page automation engine, one tool runtime, one system prompt, and one agent loop.

## Setup Guide

### Desktop installers (bundled)

Download the installer for your OS from the GitHub Releases page:

| OS | File | What it does |
| --- | --- | --- |
| Windows | `sparxsolver-installer-windows.exe` | NSIS installer. Installs everything into `%LOCALAPPDATA%\Programs\SparxSolver` (or the folder you pick). Adds Desktop and Start Menu shortcuts, plus an entry in Apps & Features. |
| macOS | `sparxsolver-installer-macos.pkg` | Installs `/Applications/SparxSolver.app` and adds `sparxsolver` and `sparxsolver-uninstall` commands. |
| Linux | `sparxsolver-installer-linux.deb` | Installs `/opt/sparxsolver`, a `sparxsolver` command, and a desktop menu entry. |

The installers include the Node.js runtime, app bundles, `node_modules`, and Playwright Chromium. Nothing is installed onto the PC outside the SparxSolver folder. User data (browser profile and exports) is stored in the user's application data folder.

Uninstall:

- **Windows:** run **Uninstall SparxSolver** from the Start Menu or **Apps & Features**. It removes the program folder, shortcuts, registry entries, and `%APPDATA%\SparxSolver`.
- **macOS:** run `sparxsolver-uninstall` in a terminal (or open `/Applications/SparxSolver.app/Contents/Resources/uninstall.sh`). It removes the app, commands, and `~/Library/Application Support/SparxSolver`.
- **Linux:** run `sparxsolver-uninstall`. It removes the package and `~/.local/share/sparxsolver`.

#### Scoop (Windows)

The Windows release also includes `sparxsolver.json`, a Scoop manifest that installs from the same NSIS `.exe` silently into Scoop's app folder:

```powershell
scoop install https://github.com/Sparx-Liberation-Front/SparxSolver/releases/latest/download/sparxsolver.json
```

You can also pass the local manifest to `scoop install` after downloading the `.exe` and `sparxsolver.json`. Remove it with `scoop uninstall sparxsolver`.

To build an installer locally on the matching OS: `npm run build:installer` (needs NSIS on Windows, `pkgbuild` on macOS, `dpkg-deb` on Linux).

### Prerequisites

Before setting up SparxSolver, ensure you have **Node.js** installed on your system (newer/latest version recommended):

- [Download Node.js](https://nodejs.org/en/download)

### Installation & Execution

1. **Download the Repository:** Scroll to the top of this page, click the green **Code** button, and select **Download ZIP**.
2. **Extract Files:** Unzip the downloaded folder to a convenient location (e.g., your Desktop).
3. **Open Terminal / Command Prompt:** Navigate inside the unzipped project folder and open a command line interface in that directory.
4. **Install Dependencies & Build:** Run the following commands in exact order:

```bash
npm i
cd extension
npm i
npm run build
cd ..
npm start
```

### Troubleshooting

If you encounter launcher issues or missing browser dependencies, install Playwright manually:

```bash
npm i -g playwright
npx playwright install chromium
```

Once installed, restart the application:

```bash
npm start
```

## Choosing a provider

Open the SparxSolver page at `http://localhost:3000` (the extension button opens it in split view beside your homework tab) or the settings drawer (mobile) and pick a provider:

| Provider | Default base URL | Default model | API key |
| --- | --- | --- | --- |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | `gemini-4-hydrogen` | Yes (one per line, keys are rotated) |
| OpenAI | `https://api.openai.com/v1` | `gpt-6.2-sol` | Yes |
| Anthropic Claude | `https://api.anthropic.com/v1` | `claude-sonnet-5-6` | Yes |
| OpenRouter | `https://openrouter.ai/api/v1` | `openrouter/free` | Yes |
| Groq | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` | Yes |
| Mistral AI | `https://api.mistral.ai/v1` | `mistral-large-latest` | Yes |
| DeepSeek | `https://api.deepseek.com` | `deepseek-flash` | Yes |
| Ollama (local) | `http://localhost:11434/v1` | `qwen3` | No |
| Custom (OpenAI-compatible) | your URL | your model | Optional |

The model and base URL fields are editable, so any new model name works without code changes.

The **Models to use** checklist loads the live model list from the provider's own models API when possible (`GET /v1/models` for OpenAI-compatible providers and Ollama, `GET /v1beta/models` for Gemini, `GET /v1/models` for Anthropic), and falls back to a curated list when it cannot. Models show a friendly name, their id, and tags for power, quota use, free/paid, vision, and tool support, so you can tick the ones you want instead of typing names. The list only shows text chat models that support tool calling, and you can filter by All, Free only, or Paid only. `openrouter/free` is the default OpenRouter model (and the default on the local app page). The first ticked model is the primary; the rest are fallbacks. API keys, selected models, and base URLs are saved per provider on this device, and **Saved providers** chips let you switch between linked providers with one click. All saved providers join one fallback rotation: each call moves to the next key and model pair so every key and model gets a turn, and when every pair of a provider fails (for example a daily free limit) the agent switches to the next saved provider. **Full fallback rounds** sets how many full passes through every provider, key, and model it makes before reporting a failure.

### Ollama (local models)

1. Install and start [Ollama](https://ollama.com/).
2. Pull a model that supports tool calling, for example `ollama pull qwen3`.
3. Select **Ollama (local)** in the app. The default base URL is `http://localhost:11434/v1` and no API key is needed.
4. If the mobile app cannot reach Ollama, allow the app origin in `OLLAMA_ORIGINS` (for example `OLLAMA_ORIGINS=* ollama serve`).
5. Text-only local models cannot read screenshots. Turn off **Send screenshots to the model**, or use a vision model.

## MCP server

On desktop, the app hosts a Streamable HTTP MCP endpoint:

```
http://127.0.0.1:3000/mcp
```

It exposes the Sparx tools over the Model Context Protocol (SDK v2, protocol 2026-07-28 with legacy support). You can connect an external MCP client to it with the URL above.

### Calculator, graphing and sandbox tools

- **`calculator_evaluate`** is a scientific calculator powered by `mathjs`. It supports arithmetic, powers, roots, trigonometry (`angle_mode: "deg"` or `"rad"`), logs, constants, complex numbers, matrices, statistics, units, and symbolic `simplify()` / `derivative()`. It returns the full numeric value and an exact fraction when one exists (for example `2/3 + 1/4` gives `0.9166666666666666` and `11/12`). State persists across calls: `ans` holds the previous result, and assignments such as `x = 5` or `f(t) = t^2` stay available.
- **`calculator_graph`** samples `y = f(x)` over a range and returns a table of points, roots (x-intercepts), the y-intercept, minimum/maximum, turning points, and an ASCII plot.
- **`code_sandbox`** runs short JavaScript programs in an isolated QuickJS WebAssembly sandbox. It captures `console.log`, returns the value of the last expression, exposes the calculator variables (including `ans`), and has a memory cap and timeout. If the final result is a number, it becomes the new `ans`. There is no network, DOM, or file access.

The system prompt tells the agent to use these tools for non-trivial arithmetic, graphs, and trial-and-error work, and to copy the returned values into its working and final answer.

### Live chat, autopilot, batch actions and waits

- The local page at `http://localhost:3000` is a live chat with the agent. The extension button opens this page in a split view with the homework tab (Chrome 155+), with the homework on the left and the solver on the right. Without the Split View API it opens a normal tab. The old side panel is no longer used.
- **Chat mode:** talk to the agent, ask questions, or tell it to do something on the Sparx page. Tool calls (clicks, fills, calculator, graphs, sandbox) appear live in the chat as compact rows. Click a row to expand a table with the tool, clicked element, Data AI ID, selector, value, and result.
- **Autopilot mode:** press **Autopilot**, or type "go autopilot" in chat. The agent switches mode with the `set_mode` tool and keeps solving questions until you stop it or tell it to stop. You can add preferences in chat (for example "go autopilot, be quick").
- **`playwright_batch`** runs several `click`, `fill`, and `wait` actions in one tool call, with a pause after each action (`delay_ms`, default 150 ms). This saves tokens and round trips compared with one tool call per click. Set `delay_ms: 60` to press buttons in short succession, or click, wait, then click. There is no JavaScript/evaluate tool: the agent reads `interactiveElements` and text from `get_screenshot_and_html`, then fills and clicks.
- If a model request fails or is rate-limited mid-question, autopilot keeps the same conversation and progress, then retries after a short delay. It no longer restarts the question and loses what it already did.
- **`get_screenshot_and_html`** accepts `include_screenshot: false` to skip the image and save tokens when only the element list is needed. The prompt tells the agent to scan once per screen, then act (no repeated scans or script calls).
- **Human waits:** the agent is told in every question to request at least 30 seconds of thinking time, with 1-2 minutes (60-120 seconds) as the sweet spot. The defaults are 30-180 seconds. **Debug mode** in the settings replaces the wait with 1-3 seconds for testing.
- Chat history keeps the last 4 user turns so token use stays bounded.

## Mobile build

The mobile engine is bundled and minified from `src/browserBridge.ts` into `mobile_app/assets/sparx_engine_bridge.js` (it includes `mathjs` and the embedded QuickJS sandbox):

```bash
npm run build:bridge
```

Then build the Flutter app in `mobile_app/` as usual (`flutter pub get`, `flutter build apk`).

For local desktop testing, `mobile_app` also has a Windows target: `cd mobile_app && flutter run -d windows`. This is for development only and is not built or released by any workflow. Linux and macOS desktop targets are not included because the WebView plugin has no Linux implementation and the macOS target is not maintained here.

## How to Use

1. Start the app with `npm start`. Chromium opens `http://localhost:3000` automatically and closes the empty launch tab.
2. Open your Sparx homework in another tab and log in.
3. Pick a provider and model on the page, paste your API keys, and press **Save AI Settings**.
4. Chat with the agent, or press **Autopilot** (or type "go autopilot") to solve questions continuously.
5. Watch the live tool calls and bookwork on the same page. Click the extension icon at any time to pair the solver page with the homework tab in split view.
