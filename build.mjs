import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const result = await build({
  entryPoints: [path.join(__dirname, 'client.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  write: false,
});

const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Generative UI</title>
  <style id="genui-shell-style">
    :root {
      --background: var(--color-background-primary, #ffffff);
      --content: var(--color-background-primary, #ffffff);
      --card: var(--color-background-secondary, #f8fafc);
      --secondary: var(--color-background-tertiary, rgba(148, 163, 184, 0.14));
      --sidebar: var(--color-background-secondary, #f8fafc);
      --border: var(--color-border-primary, rgba(148, 163, 184, 0.25));
      --card-border: var(--color-border-primary, rgba(148, 163, 184, 0.25));
      --foreground: var(--color-text-primary, #0f172a);
      --muted-foreground: var(--color-text-secondary, #475569);
      --placeholder: var(--color-text-tertiary, #64748b);
      --code-foreground: var(--color-text-primary, #0f172a);
      --primary: var(--color-ring-primary, #2563eb);
      --primary-foreground: var(--color-text-inverse, #ffffff);
      --secondary-foreground: var(--color-text-primary, #0f172a);
      --accent: var(--color-ring-primary, #7c3aed);
      --link: var(--color-text-info, #2563eb);
      --success: var(--color-text-success, #16a34a);
      --warning: var(--color-text-warning, #d97706);
      --error: var(--color-text-danger, #dc2626);
      --chart-1: #38bdf8;
      --chart-2: #a855f7;
      --chart-3: #10b981;
      --chart-4: #f59e0b;
      --chart-5: #f43f5e;
      --chart-6: #6366f1;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      background: transparent;
      color: var(--foreground);
      font-family: var(--font-sans, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
      font-size: 14px;
      -webkit-font-smoothing: antialiased;
    }
    body.genui-pane-mode {
      min-height: 100vh;
      background: var(--background);
      display: flex;
      flex-direction: column;
    }
    #genui-pane-bar {
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 12px;
      border-bottom: 1px solid var(--border);
      background: var(--card);
      font-size: 12px;
    }
    body.genui-pane-mode #genui-pane-bar {
      display: flex;
    }
    #genui-pane-title {
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #genui-history-select {
      max-width: 240px;
      padding: 3px 8px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--background);
      color: var(--foreground);
      font-size: 11px;
      cursor: pointer;
    }
    #genui-loading {
      padding: 12px 14px;
      font-size: 12px;
      color: var(--muted-foreground);
      display: flex;
      align-items: center;
      gap: 8px;
    }
    #genui-loading[hidden] { display: none; }
    .genui-spinner {
      width: 13px;
      height: 13px;
      border-radius: 999px;
      border: 2px solid var(--border);
      border-top-color: var(--primary);
      animation: genui-spin 0.7s linear infinite;
    }
    @keyframes genui-spin { to { transform: rotate(360deg); } }
    #genui-error-banner {
      display: none;
      margin: 6px 8px;
      padding: 6px 10px;
      border-radius: 6px;
      border: 1px solid var(--color-border-danger, #ef4444);
      background: var(--color-background-danger, rgba(239, 68, 68, 0.12));
      color: var(--error);
      font-size: 11px;
      line-height: 1.4;
      white-space: pre-wrap;
      word-break: break-word;
    }
    #genui-error-banner.visible { display: block; }
    #widget-root {
      width: 100%;
    }
    body.genui-pane-mode #widget-root {
      flex: 1 1 auto;
      padding: 12px;
      box-sizing: border-box;
    }
  </style>
</head>
<body>
  <div id="genui-pane-bar">
    <span id="genui-pane-title">Generative UI</span>
    <select id="genui-history-select" aria-label="Switch saved widget" hidden></select>
  </div>
  <div id="genui-loading">
    <span class="genui-spinner"></span>
    <span id="genui-loading-text">Loading interactive widget…</span>
  </div>
  <div id="genui-error-banner" role="alert"></div>
  <div id="widget-root"></div>
  <script>${js}</script>
</body>
</html>`;

mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
writeFileSync(path.join(__dirname, 'dist', 'app.html'), html, 'utf8');
console.log(`Built dist/app.html (${html.length} bytes)`);
