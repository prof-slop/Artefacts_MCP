import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://generative-ui/app.html';
const APP_HTML_PATH = process.env.GENUI_APP_HTML || path.join(__dirname, 'dist', 'app.html');
const DATA_DIR = process.env.GENUI_DATA_DIR || path.join(__dirname, '.data');
const WIDGETS_DIR = path.join(DATA_DIR, 'widgets');
const MAX_STORED_WIDGETS = 100;
const INLINE_PAYLOAD_LIMIT = 850_000;

export const ALLOWED_LIBRARIES = [
  'jsxgraph',
  'plotly',
  'three',
  'chartjs',
  'jstat',
  'mermaid',
  'd3',
  'katex',
  'tailwind',
];

const CSP_META = {
  ui: {
    prefersBorder: false,
    csp: {
      resourceDomains: [
        'https://cdn.jsdelivr.net',
        'https://cdn.plot.ly',
        'https://unpkg.com',
        'https://www.gstatic.com',
        'https://cdnjs.cloudflare.com',
      ],
    },
  },
};

const LIBRARY_TAG_MAP = {
  jsxgraph: [
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/jsxgraph/distrib/jsxgraph.css">',
    '<script src="https://cdn.jsdelivr.net/npm/jsxgraph/distrib/jsxgraphcore.js"></script>',
    '<script>if (window.JXG && JXG.Options && JXG.Options.jc) { JXG.Options.jc.compile = false; }</script>',
  ],
  plotly: ['<script src="https://cdn.plot.ly/plotly-2.35.2.min.js"></script>'],
  three: ['<script src="https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js"></script>'],
  chartjs: ['<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>'],
  jstat: ['<script src="https://cdn.jsdelivr.net/npm/jstat@latest/dist/jstat.min.js"></script>'],
  mermaid: ['<script src="https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js"></script>'],
  d3: ['<script src="https://cdn.jsdelivr.net/npm/d3@7"></script>'],
  katex: [
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css">',
    '<script src="https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.js"></script>',
    '<script src="https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/contrib/auto-render.min.js"></script>',
  ],
  tailwind: ['<script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>'],
};

function ensureStore() {
  mkdirSync(WIDGETS_DIR, { recursive: true });
}

function sanitizeLibraries(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const key = String(item || '').trim().toLowerCase();
    if (ALLOWED_LIBRARIES.includes(key) && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

function clampHeight(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.max(120, Math.min(780, Math.round(raw)));
}

function safeWidgetId(raw) {
  const id = String(raw || '').trim();
  return /^[a-zA-Z0-9_-]{4,80}$/.test(id) ? id : null;
}

function saveWidget(record) {
  ensureStore();
  const filePath = path.join(WIDGETS_DIR, `${record.id}.json`);
  writeFileSync(filePath, JSON.stringify(record), 'utf8');
  pruneOldWidgets();
}

function pruneOldWidgets() {
  try {
    const files = readdirSync(WIDGETS_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        const full = path.join(WIDGETS_DIR, f);
        try {
          const parsed = JSON.parse(readFileSync(full, 'utf8'));
          return { full, createdAt: String(parsed.createdAt || '') };
        } catch {
          return { full, createdAt: '' };
        }
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    for (const stale of files.slice(MAX_STORED_WIDGETS)) {
      rmSync(stale.full, { force: true });
    }
  } catch {
    // Best-effort pruning only
  }
}

function loadWidget(id) {
  const validId = safeWidgetId(id);
  if (!validId) return null;
  const filePath = path.join(WIDGETS_DIR, `${validId}.json`);
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function listRecentWidgets(limit = 30) {
  ensureStore();
  const items = [];
  for (const file of readdirSync(WIDGETS_DIR)) {
    if (!file.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(readFileSync(path.join(WIDGETS_DIR, file), 'utf8'));
      items.push({
        id: parsed.id,
        title: parsed.title || 'Untitled widget',
        createdAt: parsed.createdAt || '',
        mode: parsed.mode || 'inline',
      });
    } catch {
      // Ignore malformed entry
    }
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
}

function buildStandaloneHtml(html, libraries, title) {
  const trimmed = String(html || '').trim();
  const libTags = libraries.flatMap((lib) => LIBRARY_TAG_MAP[lib] || []).join('\n  ');
  if (/<!doctype\s+html/i.test(trimmed) || /<html[\s>]/i.test(trimmed)) {
    if (!libTags) return trimmed;
    if (/<head[\s>]/i.test(trimmed)) {
      return trimmed.replace(/<head([^>]*)>/i, (m) => `${m}\n  ${libTags}`);
    }
    return `${libTags}\n${trimmed}`;
  }
  const safeTitle = String(title || 'Generative UI Widget').replace(/</g, '&lt;');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  ${libTags}
</head>
<body style="margin:0;padding:0;">
${trimmed}
</body>
</html>`;
}

function maybeMirrorHtml(savePath, html, libraries, title) {
  if (typeof savePath !== 'string' || !savePath.trim()) return null;
  const normalized = path.resolve(savePath.trim());
  if (normalized.includes('\0') || !normalized.toLowerCase().endsWith('.html')) {
    throw new Error('savePath must be an absolute path ending in .html');
  }
  mkdirSync(path.dirname(normalized), { recursive: true });
  writeFileSync(normalized, buildStandaloneHtml(html, libraries, title), 'utf8');
  return normalized;
}

function buildWidgetResult(mode, args) {
  const html = typeof args.html === 'string' ? args.html : '';
  const requestedId = safeWidgetId(args.id);
  const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'Interactive Widget';
  const libraries = sanitizeLibraries(args.libraries);
  const height = clampHeight(args.height);

  if (mode === 'pane' && !html) {
    const recent = listRecentWidgets(30);
    const chosen = requestedId ? loadWidget(requestedId) : recent[0] ? loadWidget(recent[0].id) : null;
    if (!chosen) {
      return {
        content: [{ type: 'text', text: 'Opened Generative UI side pane (no saved widgets yet).' }],
        structuredContent: { mode: 'pane', empty: true, recent },
      };
    }
    const payload = {
      mode: 'pane',
      id: chosen.id,
      title: chosen.title,
      html: chosen.html,
      libraries: chosen.libraries || [],
      height: chosen.height,
      recent,
    };
    const serializedLen = Buffer.byteLength(JSON.stringify(payload), 'utf8');
    return {
      content: [{ type: 'text', text: `Opened "${chosen.title}" in the Generative UI side pane.` }],
      structuredContent:
        serializedLen <= INLINE_PAYLOAD_LIMIT
          ? payload
          : { mode: 'pane', id: chosen.id, title: chosen.title, large: true, recent },
    };
  }

  if (!html.trim()) {
    return {
      isError: true,
      content: [{ type: 'text', text: 'Missing required "html" content for widget rendering.' }],
    };
  }

  const id = requestedId || `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
  const record = {
    id,
    mode,
    title,
    html,
    libraries,
    height,
    createdAt: new Date().toISOString(),
  };
  saveWidget(record);

  const mirroredPath = maybeMirrorHtml(args.savePath, html, libraries, title);
  const recent = mode === 'pane' ? listRecentWidgets(30) : undefined;
  const fullPayload = { mode, id, title, html, libraries, height, ...(recent ? { recent } : {}) };
  const serializedLen = Buffer.byteLength(JSON.stringify(fullPayload), 'utf8');

  const structuredContent =
    serializedLen <= INLINE_PAYLOAD_LIMIT
      ? fullPayload
      : { mode, id, title, large: true, ...(recent ? { recent } : {}) };

  const locationNote = mirroredPath ? ` (mirrored to ${mirroredPath})` : '';
  const text =
    mode === 'pane'
      ? `Opened "${title}" (${id}) in the Generative UI side pane${locationNote}.`
      : `Rendered "${title}" (${id}) inline${locationNote}.`;

  return {
    content: [{ type: 'text', text }],
    structuredContent,
  };
}

const server = new Server(
  { name: 'generative-ui', version: '1.0.0' },
  { capabilities: { tools: {}, resources: {} } },
);

const sharedWidgetProperties = {
  title: {
    type: 'string',
    description: 'Short descriptive title for the widget.',
  },
  html: {
    type: 'string',
    description:
      'Self-contained HTML fragment or full HTML document (<style>, markup, <script>). Runs in a sandboxed MCP App iframe with allowlisted CDNs (no eval/new Function or blob: workers).',
  },
  libraries: {
    type: 'array',
    items: { type: 'string', enum: ALLOWED_LIBRARIES },
    description:
      'Optional preset libraries to preload in order before executing widget scripts: jsxgraph, plotly, three, chartjs, jstat, mermaid, d3, katex, tailwind.',
  },
  height: {
    type: 'number',
    description: 'Optional initial min-height hint in pixels (120-780). Inline widgets target <= 430px.',
  },
  savePath: {
    type: 'string',
    description: 'Optional absolute .html path to mirror a standalone copy (e.g. for visual_snapshot.mjs).',
  },
};

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'render_widget',
      title: 'Render Inline Widget',
      description:
        'Render a compact interactive HTML/JS/CSS widget inline in the conversation (target height <= 430px, max 800px). Make this the final tool call of the turn so the inline card remains expanded in chat.',
      inputSchema: {
        type: 'object',
        properties: sharedWidgetProperties,
        required: ['html'],
      },
      _meta: {
        ui: {
          resourceUri: APP_URI,
        },
      },
    },
    {
      name: 'open_dashboard',
      title: 'Generative UI',
      description:
        'Open a full-height interactive widget or multi-panel dashboard (> 450px) in the Antigravity side pane. Calling with {} opens the most recent saved widget.',
      inputSchema: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            description: 'Optional previously rendered widget ID to open in the side pane.',
          },
          ...sharedWidgetProperties,
        },
      },
      _meta: {
        ui: {
          resourceUri: APP_URI,
        },
        'com.google.antigravity/ui': {
          entrypoints: [{ type: 'aux_pane', title: 'Generative UI' }],
        },
      },
    },
    {
      name: 'app_get_widget',
      title: 'Fetch Stored Widget',
      description: 'App-only tool for loading large (>850KB) or historical widgets into the viewer.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
        },
      },
      _meta: {
        ui: {
          visibility: ['app'],
        },
      },
    },
  ],
}));

server.setRequestHandler(ListResourcesRequestSchema, async () => ({
  resources: [
    {
      uri: APP_URI,
      name: 'Generative UI Viewer',
      mimeType: 'text/html;profile=mcp-app',
      _meta: CSP_META,
    },
  ],
}));

server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
  if (req.params.uri !== APP_URI) {
    throw new Error(`Unknown resource: ${req.params.uri}`);
  }
  const html = readFileSync(APP_HTML_PATH, 'utf8');
  return {
    contents: [
      {
        uri: APP_URI,
        mimeType: 'text/html;profile=mcp-app',
        text: html,
        _meta: CSP_META,
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params;
  if (name === 'render_widget') {
    return buildWidgetResult('inline', args);
  }
  if (name === 'open_dashboard') {
    return buildWidgetResult('pane', args);
  }
  if (name === 'app_get_widget') {
    const recent = listRecentWidgets(30);
    const widget = args.id ? loadWidget(args.id) : recent[0] ? loadWidget(recent[0].id) : null;
    if (!widget) {
      return {
        content: [{ type: 'text', text: 'Widget not found.' }],
        structuredContent: { empty: true, recent },
      };
    }
    return {
      content: [{ type: 'text', text: `Loaded widget ${widget.id}` }],
      structuredContent: { ...widget, recent },
    };
  }
  throw new Error(`Unknown tool: ${name}`);
});

function normalizeToolCallMessage(message) {
  if (
    message &&
    typeof message === 'object' &&
    message.method === 'tools/call' &&
    message.params &&
    typeof message.params === 'object' &&
    typeof message.params.arguments === 'string'
  ) {
    const trimmed = message.params.arguments.trim();
    if (!trimmed) {
      return { ...message, params: { ...message.params, arguments: {} } };
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ...message, params: { ...message.params, arguments: parsed } };
      }
    } catch {
      // Leave invalid JSON string untouched so MCP SDK returns standard Zod validation error
    }
  }
  return message;
}

class CoercingStdioServerTransport extends StdioServerTransport {
  set onmessage(handler) {
    this._wrappedOnMessage = handler
      ? (message, extra) => handler(normalizeToolCallMessage(message), extra)
      : undefined;
  }

  get onmessage() {
    return this._wrappedOnMessage;
  }
}

const transport = new CoercingStdioServerTransport();
await server.connect(transport);
