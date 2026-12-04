---
name: generative_ui
description: How to render rich interactive HTML widgets inline in the chat or as full-height side-pane dashboards via the sandboxed Generative UI MCP App. Use this skill when you want to show the user diagrams, data visualizations, 2D/3D math or WebGL scenes, interactive controls, educational walkthroughs, or any rich visual content beyond plain text and markdown.
---

# Generative UI (MCP App Edition — Zero Electron Patching)

> [!IMPORTANT]
> **Precedence & Architecture:** Supersedes the built-in `generative_ui` skill. Interactive widgets render through the sandboxed SEP-1865 **`generative-ui`** MCP App (`ServerName: "generative-ui_generative_ui"`), which declares allowlisted CDN origins via `_meta.ui.csp.resourceDomains` on an isolated unique origin—no Electron CSP patching and no `<agent-embed>` workarounds required.

## 1. 1-Turn Delivery Workflow & Critical Invariants

1. **Choose the right MCP App tool (`ServerName: "generative-ui_generative_ui"`):**
   - **Inline chat widget (`<= 430px` tall, max 800px):** call `call_mcp_tool` with `ToolName: "render_widget"`:
     ```json
     {
       "title": "Vector Projection Explorer",
       "libraries": ["jsxgraph", "katex"],
       "height": 380,
       "html": "<style>...</style><div class=\"wrap\">...</div><script>...</script>"
     }
     ```
   - **Full-height side-pane dashboard (`> 450px` tall, multi-tab explorers, wide tables):** call `call_mcp_tool` with `ToolName: "open_dashboard"` (same arguments; `html` is optional when reopening the most recent widget).
   - **Optional `.html` mirror:** pass `savePath: "/abs/path/widget.html"` only if the user explicitly wants a standalone HTML file or on-demand `visual_snapshot.mjs` capture.
2. **FINAL TOOL CALL RULE (CRITICAL FOR INLINE VISIBILITY):**
   - Always make `render_widget` the **final tool call of your turn** (do not invoke `read_file`, `run_command`, `schedule`, etc. after `render_widget`). Calling another tool afterward causes Antigravity to collapse earlier tool steps in chat, hiding the inline card.
   - Immediately after `render_widget` returns, write your concise explanatory prose directly.
3. **Strict Native MCP App CSP Guardrails (Verified on Clean Antigravity):**
   - **Allowed:** inline `<script>` / `<style>`, WebGL2 (`THREE.WebGLRenderer`), Canvas, SVG, `data:`/`blob:` images & media, `data:` fonts, and allowlisted CDN origins (`cdn.jsdelivr.net`, `cdn.plot.ly`, `unpkg.com`, `www.gstatic.com`, `cdnjs.cloudflare.com`).
   - **Blocked by strict CSP (never use):**
     - No `eval()` or `new Function()`. For JSXGraph, the viewer automatically sets `JXG.Options.jc.compile = false` (switching JessieCode to its CSP-safe AST interpreter so `functiongraph` works); still prefer JS arrow functions `(x) => Math.sin(x)` over string expressions for 60fps performance, and never override `jc: { compile: true }`.
     - No `blob:` Web Workers (`worker-src` blocks `blob:`).
     - No `fetch()` / XHR / WebSocket calls (`connect-src 'none'`). Inline all data directly in your widget script.
     - No nested `<iframe>` tags (`frame-src 'none'`).
4. **No Raw `<svg>` Pixel Guessing or ASCII Art:**
   - Never output ASCII box art (`┌───┐`) or guess `<polygon>` / `<line>` pixel coordinates for math/geometry—delegate to **JSXGraph**, **Plotly.js**, **Three.js**, **Chart.js**, **Mermaid**, or **D3.js**.
   - Never put raw `<svg>` tags inside `.md` artifacts (stripped by Markdown renderer); use ` ```mermaid ` in `.md` and `render_widget` for interactive visuals.
5. **Wide & Non-Scrollable Inline Sizing (`width: 100%`, Height `<= 430px`):**
   - Inline widgets render flush (`margin: 0; padding: 0; background: transparent;`) with zero extra chrome.
   - Keep inline layouts **under 430px tall** using a 2-column grid (`grid-template-columns: 1fr 276px; gap: 10px;`) instead of stacking vertically. Never use `h-screen`, `100vh`, or `height: 100%` on a top-level inline container (reserve full-viewport height for `open_dashboard`).
6. **Zero Raw `$...$` in Static HTML:**
   - Plain HTML elements do not parse `$...$`. Use semantic HTML/Unicode (`<i>x</i> → <i>a</i>⁻`, `<b>v</b>`, `δ`) for static labels, and render dynamic math via `katex.render(latex, el, { throwOnError: true })` inside a native `try / catch`.

## 2. Library Presets (`libraries` Parameter) & Topic Routing Matrix

Pass preset names in the `libraries` array so the viewer preloads CSS/JS in deterministic order (deduplicated across views). Explicit `<script src="...">` / `<link rel="stylesheet">` tags from allowlisted CDNs also work.

| Preset Key | Loaded Assets | Primary Use Cases |
| :--- | :--- | :--- |
| **`jsxgraph`** | `jsxgraph.css` + `jsxgraphcore.js` | **2D Linear Algebra, Calculus, Geometry**: vectors, subspaces, projections, draggable points (`JXG.JSXGraph.initBoard`). |
| **`plotly`** | `plotly-2.35.2.min.js` | **3D Subspaces, Scientific & Statistical Plots**: 3D planes/vectors (`scatter3d`, `mesh3d`, `surface`), regression, distributions. |
| **`three`** | `three@0.160.0/build/three.min.js` | **Custom 3D / WebGL2**: custom shaders, 3D manifolds, physics & particle simulations. |
| **`chartjs`** + **`jstat`** | `chart.js` + `jstat.min.js` | **Statistics & 2D Dashboards**: PDFs/CDFs, hypothesis tests, multi-mode interactive charts. |
| **`mermaid`** / **`d3`** | `mermaid@10` / `d3@7` | **Block Diagrams, Force Graphs & Trees**: mappings, state machines, graph algorithms. |
| **`katex`** | `katex@0.16.9` CSS + JS + `auto-render` | **LaTeX Math Hydration**: crisp equations via `katex.render(...)` or `renderMathInElement(...)`. |
| **`tailwind`** | `gstatic` `tailwindcss.min.js` | Optional utility classes—always still inline core structural layout CSS in `<style>` so geometry never depends on CDN timing. |

## 3. Host Theme Sync, Two-Way Bridge & Teardown Hook

The `ui://generative-ui/app.html` viewer automatically bridges Antigravity's MCP App host context onto classic semantic CSS variables, `<html>` classes (`.dark` / `.light`), and `themechange` events:

- **CSS Variables (WCAG 2.1 AA, adapt automatically on theme switch):**
  `--background`, `--card`, `--secondary`, `--border`, `--card-border`, `--foreground`, `--muted-foreground`, `--primary`, `--primary-foreground`, `--accent`, `--success`, `--warning`, `--error`, `--chart-1`..`--chart-6` (plus standard `--color-background-*`, `--color-text-*`, `--color-border-*`).
- **Live Canvas/Plot Theme Listener:**
  ```javascript
  window.addEventListener('themechange', ({ detail }) => {
    // detail.theme === 'dark' | 'light', detail.isDark === boolean
    redrawCanvasForTheme(detail.isDark);
  });
  ```
- **Official Two-Way Chat Bridge (Replaces Legacy `postMessage`):**
  ```javascript
  window.askAgent('Explain the eigenvalue behavior at lambda = 2'); // Sends a real user message via app.sendMessage()
  window.updateModelContext('Current slider state: sigma=1.4, mu=0.5'); // Attaches context pill for user's next turn
  window.openExternalLink('https://example.com'); // Opens external http(s) URL
  window.openFileInSidePane('file:///abs/path/to/file.ts'); // Opens workspace file in side pane
  ```
- **Clean Teardown (Especially for `open_dashboard` / Three.js WebGL):**
  ```javascript
  window.__GENUI_CLEANUP__ = () => {
    cancelAnimationFrame(rafId);
    renderer?.dispose();
    // or JXG.JSXGraph.freeBoard(board);
  };
  ```

## 4. Zero-Flicker Interactive Graph Updates (`SKILL-08`)

Never tear down and recreate a chart or canvas (`chart.destroy(); new Chart(...)` or `Plotly.newPlot(...)`) inside slider `input` or pointer drag events. Always enforce **both**:

1. **Frame-Rate Coalescing via `requestAnimationFrame` (V-Sync):**
   ```javascript
   let updateRafId = null;
   function scheduleUpdate() {
     if (updateRafId) cancelAnimationFrame(updateRafId);
     updateRafId = requestAnimationFrame(() => { updateRafId = null; renderOrUpdateChart(); });
   }
   sliderEl.addEventListener('input', scheduleUpdate);
   ```
2. **In-Place Dataset Mutation (0ms Redraw, No Canvas Wipe):**
   ```javascript
   // Chart.js: mutate arrays in memory + update('none')
   activeChart.data.labels = labels;
   activeChart.data.datasets[0].data = pdfData;
   activeChart.update('none');
   // Plotly.js: mutate existing plot div via Plotly.react (never Plotly.newPlot on drag)
   Plotly.react('plotly-container', updatedTraces, layout, { responsive: true, displayModeBar: false });
   // JSXGraph: batch coordinate updates in a single suspended frame
   board.suspendUpdate(); pointA.setPosition(JXG.COORDS_BY_USER, [newX, newY]); board.unsuspendUpdate();
   ```

## 5. Engine Recipes & Guardrails

### JSXGraph (2D Vectors, Subspaces, Calculus — `<div id="jxgbox" style="height: 340px;">`)
```javascript
const board = JXG.JSXGraph.initBoard('jxgbox', {
  boundingbox: [-5, 5, 5, -5], axis: true, keepaspectratio: true,
  showCopyright: false, showNavigation: false, pan: { enabled: false }, zoom: { enabled: false }
});
const vecXr = board.create('arrow', [[0, 0], [2, 1]], { strokeColor: '#38bdf8', strokeWidth: 3 });

// Prefer JS arrow functions over string expressions for 60fps performance (viewer sets JXG.Options.jc.compile = false for strict CSP)
// and use a reactive hidden direction point for dynamic tangents:
const pTangentDir = board.create('point', [
  () => gliderP.X() + 1.0,
  () => gliderP.Y() + active.df(gliderP.X())
], { visible: false, name: '' });
board.create('line', [gliderP, pTangentDir], { strokeColor: '#dc2626', strokeWidth: 2.5 });
```

### Plotly.js + jStat (Scientific, 3D `scatter3d`/`mesh3d` & Statistical Curves)
```javascript
const JS = window.jStat || window.jstat;
const x = Array.from({ length: 120 }, (_, i) => -4 + (i * 8) / 119);
Plotly.newPlot('plotly-container', [{ x, y: x.map(v => JS.normal.pdf(v, 0, 1)), type: 'scatter', mode: 'lines' }], {
  height: 350, margin: { t: 25, r: 15, l: 35, b: 35 },
  paper_bgcolor: 'transparent', plot_bgcolor: 'transparent',
  font: { color: getComputedStyle(document.documentElement).getPropertyValue('--foreground').trim() || '#e2e8f0', size: 11 }
}, { responsive: true, displayModeBar: false });
```

### Three.js (`three@0.160.0` — WebGL2 Guard, Offscreen Sleep & Cleanup)
```javascript
let renderer, rafId = 0, isVisible = true;
try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
catch { container.innerHTML = '<div style="padding:12px;font-size:12px;">WebGL Unavailable</div>'; return; }
new IntersectionObserver(([e]) => { isVisible = e.isIntersecting && document.visibilityState !== 'hidden'; }, { threshold: 0.05 }).observe(container);
document.addEventListener('visibilitychange', () => { isVisible = document.visibilityState !== 'hidden'; });
function animate() { rafId = requestAnimationFrame(animate); if (isVisible) renderer.render(scene, camera); }
animate();
window.__GENUI_CLEANUP__ = () => { cancelAnimationFrame(rafId); renderer.dispose(); };
```

### Mermaid, D3.js & Anti-Squish Responsive Sizing
```javascript
// Mermaid: match active theme & cap SVG height (.mermaid svg { max-width: 100% !important; max-height: 350px !important; })
const isDark = document.documentElement.classList.contains('dark');
mermaid.initialize({ startOnLoad: false, theme: isDark ? 'dark' : 'neutral', securityLevel: 'loose' });
mermaid.run();

// D3.js: viewBox-first responsive SVG
const svg = d3.select('#d3-box').append('svg').attr('viewBox', '0 0 800 360').attr('preserveAspectRatio', 'xMidYMid meet');

// JSXGraph fixed-height horizontal reflow (never feed dynamic contentRect.height into resizeContainer)
let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const box = document.getElementById('jxgbox');
    if (board && box) board.resizeContainer(box.clientWidth, 340);
  }, 150);
});
```

### Fault-Tolerant KaTeX Hydration
- Never nest `\begin{bmatrix}` / `\begin{array}` inside `\underbrace{...}` or `\overbrace{...}`; prefer `\Vert` over `\|`.
- Always use `{ throwOnError: true }` inside a native `try / catch` with semantic HTML fallback to keep the console clean.

## 6. Studio Aesthetics, Frame-Zero Pre-Seeding & Helper Scripts

- **Self-Contained Styling:** Inline structural grid/flex CSS and custom range-slider styles directly inside `<style>`.
- **Frame-Zero Pre-Seeding:** For ODE flows, chaotic attractors, or particle fields, pre-compute 1,500–3,500 steps synchronously on load so frame 0 already shows the complete geometry (`window.__UI_READY__ = true;`).
- **On-Demand Visual Debugging (`visual_snapshot.mjs` — Opt-In Only):** Only run if the user asks for a screenshot or to debug a layout bug (pass `savePath` to `render_widget`, then run `node ~/.gemini/config/plugins/generative-ui/skills/generative_ui/scripts/visual_snapshot.mjs <path.html>`).
- **Fast Python Vector SVG Studio (`scripts/svg_studio.py`):** Available for deterministic sub-2ms `drawsvg` mathematical proof figures when generating static SVG/HTML cards from Python.
