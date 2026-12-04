import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = process.env.GENUI_SERVER_PATH || path.join(__dirname, 'server.mjs');

class McpTestClient {
  constructor(serverPath, dataDir) {
    this.proc = spawn(process.execPath, [serverPath], {
      env: { ...process.env, GENUI_DATA_DIR: dataDir },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.stderr = '';

    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      let idx;
      while ((idx = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.id !== undefined && this.pending.has(msg.id)) {
          const resolve = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          resolve(msg);
        }
      }
    });

    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', (chunk) => {
      this.stderr += chunk;
    });
  }

  request(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out waiting for ${method} response. stderr: ${this.stderr}`));
      }, 5000);
      this.pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      this.proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  notify(method, params) {
    this.proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  async initialize() {
    const res = await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    assert.equal(res.error, undefined, `initialize failed: ${JSON.stringify(res.error)}`);
    this.notify('notifications/initialized', {});
    return res;
  }

  close() {
    this.proc.kill();
  }
}

describe('generative-ui MCP server tools/call argument handling', () => {
  let tmpDir;
  let client;

  afterEach(() => {
    client?.close();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
    client = undefined;
    tmpDir = undefined;
  });

  async function setup() {
    tmpDir = mkdtempSync(path.join(tmpdir(), 'genui-test-'));
    client = new McpTestClient(SERVER_PATH, tmpDir);
    await client.initialize();
    return client;
  }

  it('handles render_widget when params.arguments is a standard JSON object', async () => {
    const c = await setup();
    const res = await c.request('tools/call', {
      name: 'render_widget',
      arguments: {
        title: 'Object Payload',
        libraries: ['three', 'katex'],
        height: 400,
        html: '<div>ok</div>',
      },
    });

    assert.equal(res.error, undefined);
    assert.equal(res.result.isError, undefined);
    assert.equal(res.result.structuredContent.title, 'Object Payload');
    assert.deepEqual(res.result.structuredContent.libraries, ['three', 'katex']);
    assert.equal(res.result.structuredContent.height, 400);
    assert.equal(res.result.structuredContent.html, '<div>ok</div>');
  });

  it('parses render_widget when params.arguments is a JSON-encoded object string', async () => {
    const c = await setup();
    const res = await c.request('tools/call', {
      name: 'render_widget',
      arguments: JSON.stringify({
        title: 'Stringified Payload',
        libraries: ['three', 'katex'],
        height: 400,
        html: '<div>from custom model</div>',
      }),
    });

    assert.equal(res.error, undefined, `Unexpected JSON-RPC error: ${JSON.stringify(res.error)}`);
    assert.equal(res.result.isError, undefined);
    assert.equal(res.result.structuredContent.title, 'Stringified Payload');
    assert.deepEqual(res.result.structuredContent.libraries, ['three', 'katex']);
    assert.equal(res.result.structuredContent.height, 400);
    assert.equal(res.result.structuredContent.html, '<div>from custom model</div>');
  });

  it('parses open_dashboard when params.arguments is an empty JSON object string "{}"', async () => {
    const c = await setup();
    const seed = await c.request('tools/call', {
      name: 'render_widget',
      arguments: { title: 'Saved Widget', html: '<div>saved</div>' },
    });
    assert.equal(seed.error, undefined);

    const res = await c.request('tools/call', {
      name: 'open_dashboard',
      arguments: '{}',
    });

    assert.equal(res.error, undefined, `Unexpected JSON-RPC error: ${JSON.stringify(res.error)}`);
    assert.equal(res.result.structuredContent.mode, 'pane');
    assert.equal(res.result.structuredContent.title, 'Saved Widget');
    assert.equal(res.result.structuredContent.html, '<div>saved</div>');
  });

  it('rejects malformed non-JSON string in params.arguments', async () => {
    const c = await setup();
    const res = await c.request('tools/call', {
      name: 'render_widget',
      arguments: 'not-valid-json',
    });

    assert.ok(res.error, 'Expected JSON-RPC error for invalid non-JSON string arguments');
  });
});
