import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

interface RecentWidgetItem {
  id: string;
  title: string;
  createdAt: string;
  mode: string;
}

interface WidgetPayload {
  mode?: 'inline' | 'pane';
  id?: string;
  title?: string;
  html?: string;
  libraries?: string[];
  height?: number;
  large?: boolean;
  empty?: boolean;
  recent?: RecentWidgetItem[];
}

interface LibraryPreset {
  styles?: string[];
  scripts?: string[];
}

const LIBRARY_PRESETS: Record<string, LibraryPreset> = {
  jsxgraph: {
    styles: ['https://cdn.jsdelivr.net/npm/jsxgraph/distrib/jsxgraph.css'],
    scripts: ['https://cdn.jsdelivr.net/npm/jsxgraph/distrib/jsxgraphcore.js'],
  },
  plotly: {
    scripts: ['https://cdn.plot.ly/plotly-2.35.2.min.js'],
  },
  three: {
    scripts: ['https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js'],
  },
  chartjs: {
    scripts: ['https://cdn.jsdelivr.net/npm/chart.js'],
  },
  jstat: {
    scripts: ['https://cdn.jsdelivr.net/npm/jstat@latest/dist/jstat.min.js'],
  },
  mermaid: {
    scripts: ['https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js'],
  },
  d3: {
    scripts: ['https://cdn.jsdelivr.net/npm/d3@7'],
  },
  katex: {
    styles: ['https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css'],
    scripts: [
      'https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.js',
      'https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/contrib/auto-render.min.js',
    ],
  },
  tailwind: {
    scripts: ['https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js'],
  },
};

const loadedStyles = new Map<string, Promise<void>>();
const loadedScripts = new Map<string, Promise<void>>();

const rootEl = document.getElementById('widget-root') as HTMLElement;
const loadingEl = document.getElementById('genui-loading') as HTMLElement;
const loadingTextEl = document.getElementById('genui-loading-text') as HTMLElement;
const errorBannerEl = document.getElementById('genui-error-banner') as HTMLElement;
const paneTitleEl = document.getElementById('genui-pane-title') as HTMLElement;
const historySelectEl = document.getElementById('genui-history-select') as HTMLSelectElement;

const app = new App({ name: 'Generative UI', version: '1.0.0' }, {});
let activeRenderToken = 0;

function showError(message: string) {
  errorBannerEl.textContent = errorBannerEl.textContent
    ? `${errorBannerEl.textContent}\n${message}`
    : message;
  errorBannerEl.classList.add('visible');
}

function clearErrors() {
  errorBannerEl.textContent = '';
  errorBannerEl.classList.remove('visible');
}

window.addEventListener('error', (event) => {
  if (event.message) {
    showError(`Runtime error: ${event.message}`);
  }
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason instanceof Error ? event.reason.message : String(event.reason ?? '');
  if (reason) {
    showError(`Async error: ${reason}`);
  }
});

window.addEventListener('securitypolicyviolation', (event) => {
  const source = event.sourceFile ? ` from ${event.sourceFile.split('/').pop()}` : '';
  showError(`CSP blocked (${event.effectiveDirective}): ${event.blockedURI || 'inline'}${source}`);
});

function configureLoadedLibraries() {
  const w = window as unknown as { JXG?: { Options?: { jc?: { compile?: boolean } } } };
  if (w.JXG?.Options?.jc) {
    w.JXG.Options.jc.compile = false;
  }
}

function loadStylesheet(href: string): Promise<void> {
  const existing = loadedStyles.get(href);
  if (existing) return existing;
  const promise = new Promise<void>((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    const timer = window.setTimeout(() => reject(new Error(`Timed out loading stylesheet ${href}`)), 15000);
    link.onload = () => {
      window.clearTimeout(timer);
      resolve();
    };
    link.onerror = () => {
      window.clearTimeout(timer);
      loadedStyles.delete(href);
      reject(new Error(`Failed to load stylesheet ${href}`));
    };
    document.head.appendChild(link);
  });
  loadedStyles.set(href, promise);
  return promise;
}

function loadScript(src: string, type?: string): Promise<void> {
  const cacheKey = `${type || 'classic'}:${src}`;
  const existing = loadedScripts.get(cacheKey);
  if (existing) return existing;
  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    if (type) script.type = type;
    script.async = false;
    const timer = window.setTimeout(() => reject(new Error(`Timed out loading script ${src}`)), 20000);
    script.onload = () => {
      window.clearTimeout(timer);
      configureLoadedLibraries();
      resolve();
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      loadedScripts.delete(cacheKey);
      reject(new Error(`Failed to load script ${src}`));
    };
    document.head.appendChild(script);
  });
  loadedScripts.set(cacheKey, promise);
  return promise;
}

async function preloadLibraries(libraries: string[] = []): Promise<void> {
  const styles: string[] = [];
  const scripts: string[] = [];
  for (const lib of libraries) {
    const preset = LIBRARY_PRESETS[lib.toLowerCase()];
    if (!preset) continue;
    if (preset.styles) styles.push(...preset.styles);
    if (preset.scripts) scripts.push(...preset.scripts);
  }
  await Promise.all(styles.map((href) => loadStylesheet(href)));
  for (const src of scripts) {
    await loadScript(src);
  }
}

function syncTheme(theme?: string, variables?: Record<string, string>) {
  if (theme) {
    applyDocumentTheme(theme as 'light' | 'dark');
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.classList.toggle('light', !isDark);
    window.dispatchEvent(new CustomEvent('themechange', { detail: { theme, isDark } }));
  }
  if (variables) {
    applyHostStyleVariables(variables);
  }
}

function installWidgetBridge() {
  const w = window as unknown as Record<string, unknown>;
  w.mcpApp = app;
  w.askAgent = async (prompt: string) => {
    if (!prompt || typeof prompt !== 'string') return;
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: prompt }],
    });
  };
  w.updateModelContext = async (text: string) => {
    const trimmed = typeof text === 'string' ? text.trim() : '';
    await app.updateModelContext({
      content: trimmed ? [{ type: 'text', text: trimmed }] : [],
    });
  };
  w.openExternalLink = async (url: string) => {
    if (!url || typeof url !== 'string') return;
    await app.openLink({ url });
  };
  w.openFileInSidePane = async (fileUri: string) => {
    if (!fileUri || typeof fileUri !== 'string') return;
    try {
      await (app as unknown as {
        request: (req: { method: string; params: Record<string, unknown> }, schema: unknown) => Promise<unknown>;
      }).request(
        {
          method: 'com.google.antigravity/toggle-aux-pane',
          params: { tabType: 'fileView', uri: fileUri },
        },
        { parse: (v: unknown) => v },
      );
    } catch {
      // Host surface does not support aux pane toggling
    }
  };
}

function runCleanupHook() {
  const w = window as unknown as Record<string, unknown>;
  if (typeof w.__GENUI_CLEANUP__ === 'function') {
    try {
      (w.__GENUI_CLEANUP__ as () => void)();
    } catch {
      // Ignore cleanup errors from previous widget
    }
    delete w.__GENUI_CLEANUP__;
  }
  document.querySelectorAll('[data-genui-widget="1"]').forEach((el) => el.remove());
  rootEl.innerHTML = '';
}

function updatePaneChrome(payload: WidgetPayload) {
  const isPane = payload.mode === 'pane';
  document.body.classList.toggle('genui-pane-mode', isPane);
  if (!isPane) return;

  paneTitleEl.textContent = payload.title || 'Generative UI';
  const recent = Array.isArray(payload.recent) ? payload.recent : [];
  if (recent.length > 0) {
    historySelectEl.hidden = false;
    historySelectEl.innerHTML = '';
    for (const item of recent) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.title || item.id;
      if (item.id === payload.id) opt.selected = true;
      historySelectEl.appendChild(opt);
    }
  } else {
    historySelectEl.hidden = true;
  }
}

async function mountHtmlDocument(rawHtml: string, token: number): Promise<void> {
  const trimmed = rawHtml.trim();
  const isFullDoc = /<!doctype\s+html/i.test(trimmed) || /<html[\s>]/i.test(trimmed);

  const externalStyles: string[] = [];
  const inlineStyles: string[] = [];
  const scriptsToRun: Array<{ src?: string; type?: string; code?: string; attrs: Array<[string, string]> }> = [];

  if (isFullDoc) {
    const doc = new DOMParser().parseFromString(trimmed, 'text/html');
    const bodyClass = doc.body?.getAttribute('class');
    const bodyStyle = doc.body?.getAttribute('style');
    if (bodyClass) rootEl.className = bodyClass;
    if (bodyStyle) rootEl.setAttribute('style', bodyStyle);

    for (const link of Array.from(doc.querySelectorAll('link[rel="stylesheet"][href]'))) {
      const href = link.getAttribute('href');
      if (href) externalStyles.push(href);
      link.remove();
    }
    for (const style of Array.from(doc.querySelectorAll('style'))) {
      inlineStyles.push(style.textContent || '');
      style.remove();
    }
    for (const script of Array.from(doc.querySelectorAll('script'))) {
      scriptsToRun.push({
        src: script.getAttribute('src') || undefined,
        type: script.getAttribute('type') || undefined,
        code: script.textContent || '',
        attrs: Array.from(script.attributes).map((a) => [a.name, a.value]),
      });
      script.remove();
    }
    if (doc.body) {
      while (doc.body.firstChild) {
        rootEl.appendChild(document.adoptNode(doc.body.firstChild));
      }
    }
  } else {
    rootEl.className = '';
    rootEl.removeAttribute('style');
    const tpl = document.createElement('template');
    tpl.innerHTML = trimmed;
    for (const link of Array.from(tpl.content.querySelectorAll('link[rel="stylesheet"][href]'))) {
      const href = link.getAttribute('href');
      if (href) externalStyles.push(href);
      link.remove();
    }
    for (const style of Array.from(tpl.content.querySelectorAll('style'))) {
      inlineStyles.push(style.textContent || '');
      style.remove();
    }
    for (const script of Array.from(tpl.content.querySelectorAll('script'))) {
      scriptsToRun.push({
        src: script.getAttribute('src') || undefined,
        type: script.getAttribute('type') || undefined,
        code: script.textContent || '',
        attrs: Array.from(script.attributes).map((a) => [a.name, a.value]),
      });
      script.remove();
    }
    rootEl.appendChild(tpl.content);
  }

  for (const cssText of inlineStyles) {
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-genui-widget', '1');
    styleEl.textContent = cssText;
    document.head.appendChild(styleEl);
  }

  if (externalStyles.length > 0) {
    await Promise.all(externalStyles.map((href) => loadStylesheet(href)));
  }
  if (token !== activeRenderToken) return;

  configureLoadedLibraries();

  for (const item of scriptsToRun) {
    if (token !== activeRenderToken) return;
    if (item.src) {
      await loadScript(item.src, item.type);
    } else if (item.code && item.code.trim()) {
      const el = document.createElement('script');
      el.setAttribute('data-genui-widget', '1');
      for (const [name, value] of item.attrs) {
        if (name.toLowerCase() !== 'src') el.setAttribute(name, value);
      }
      el.textContent = item.code;
      rootEl.appendChild(el);
    }
  }

  if (token !== activeRenderToken) return;
  document.dispatchEvent(new Event('DOMContentLoaded'));
  window.dispatchEvent(new Event('load'));
}

async function renderPayload(initialPayload: WidgetPayload) {
  const token = ++activeRenderToken;
  clearErrors();
  let payload = initialPayload;

  updatePaneChrome(payload);

  if (payload.large && payload.id) {
    loadingEl.hidden = false;
    loadingTextEl.textContent = `Loading "${payload.title || 'widget'}"…`;
    try {
      const res = await app.callServerTool({
        name: 'app_get_widget',
        arguments: { id: payload.id },
      });
      if (token !== activeRenderToken) return;
      const fetched = (res as { structuredContent?: WidgetPayload })?.structuredContent;
      if (fetched) {
        payload = { ...fetched, mode: payload.mode || fetched.mode };
        updatePaneChrome(payload);
      }
    } catch (err) {
      loadingEl.hidden = true;
      showError(`Failed to fetch widget payload: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
  }

  if (payload.empty || !payload.html) {
    loadingEl.hidden = true;
    runCleanupHook();
    rootEl.innerHTML =
      '<div style="padding:20px;text-align:center;color:var(--muted-foreground);font-size:13px;">No widget selected yet. Ask the agent to generate an interactive chart, diagram, or 3D visualization.</div>';
    return;
  }

  loadingEl.hidden = false;
  loadingTextEl.textContent = payload.title ? `Rendering ${payload.title}…` : 'Rendering widget…';

  if (payload.height && payload.mode !== 'pane') {
    rootEl.style.minHeight = `${payload.height}px`;
  }

  try {
    runCleanupHook();
    if (payload.libraries && payload.libraries.length > 0) {
      await preloadLibraries(payload.libraries);
      if (token !== activeRenderToken) return;
    }
    await mountHtmlDocument(payload.html, token);
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  } finally {
    if (token === activeRenderToken) {
      loadingEl.hidden = true;
    }
  }
}

historySelectEl.addEventListener('change', async () => {
  const selectedId = historySelectEl.value;
  if (!selectedId) return;
  await renderPayload({ mode: 'pane', id: selectedId, large: true });
});

installWidgetBridge();

app.ontoolinput = ({ arguments: args }) => {
  const title = typeof args?.title === 'string' && args.title.trim() ? args.title.trim() : 'widget';
  loadingEl.hidden = false;
  loadingTextEl.textContent = `Preparing ${title}…`;
};

app.ontoolresult = (result) => {
  if (result.isError) {
    loadingEl.hidden = true;
    const text =
      result.content
        ?.map((block) => ('text' in block ? block.text : ''))
        .filter(Boolean)
        .join(' ') || 'Widget tool returned an error.';
    showError(text);
    return;
  }
  const sc = (result as { structuredContent?: WidgetPayload }).structuredContent;
  if (sc) {
    void renderPayload(sc);
  }
};

app.onhostcontextchanged = (ctx) => {
  syncTheme(ctx.theme, ctx.styles?.variables as Record<string, string> | undefined);
};

async function bootstrap() {
  await app.connect();
  const ctx = app.getHostContext();
  syncTheme(ctx?.theme, ctx?.styles?.variables as Record<string, string> | undefined);
}

void bootstrap();
