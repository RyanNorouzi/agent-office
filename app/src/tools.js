'use strict';
// A small tool server for agents. It only listens on this computer, and every agent gets a secret key of its own, which opens only what that agent may use.
const http = require('http'), { randomBytes } = require('crypto');
const tool = (name, description, properties = {}, required = []) => ({ name, description, inputSchema: { type: 'object', properties, required } });

class Tools {
  // list(who): the tools this agent has. use(who, name, args): text, or a list of MCP content
  constructor({ name, list, use }) { this.name = name; this.list = list; this.use = use; this.keys = new Map(); this.port = 0; this.server = http.createServer((q, r) => this.serve(q, r).catch(e => { console.error(name + ' tools:', e.message); try { r.writeHead(500).end(); } catch { } })); this.server.on('error', e => console.error(name + ' tools:', e.message)); this.ready = new Promise(ok => this.server.listen(0, '127.0.0.1', () => { this.port = this.server.address().port; ok(); })); }
  // what goes into the agent's list of servers
  entry(sid) { if (!this.port) return null; for (const [k, s] of this.keys) if (s === sid) this.keys.delete(k); const key = randomBytes(24).toString('hex'); this.keys.set(key, sid); return { type: 'http', url: `http://127.0.0.1:${this.port}/`, headers: { Authorization: 'Bearer ' + key } }; }
  done(sid) { for (const [k, s] of this.keys) if (s === sid) this.keys.delete(k); }
  close() { this.server.close(); this.server.closeAllConnections?.(); }
  async serve(q, r) {
    const send = (code, body) => { r.writeHead(code, body ? { 'content-type': 'application/json' } : {}); r.end(body ? JSON.stringify(body) : undefined); };
    if (q.headers.host !== `127.0.0.1:${this.port}` || q.headers.origin) return send(403); const sid = this.keys.get((/^Bearer ([0-9a-f]{48})$/.exec(q.headers.authorization || '') || [])[1]); if (!sid) return send(401); if (q.method !== 'POST') return send(405);
    const parts = []; let size = 0; for await (const p of q) { size += p.length; if (size > 1e6) return send(413); parts.push(p); } let m; try { m = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON' } }); }
    const all = Array.isArray(m) ? m : [m], out = []; for (const x of all) if (x && x.id != null && x.method) out.push(await this.answer(sid, x)); return out.length ? send(200, Array.isArray(m) ? out : out[0]) : send(202);
  }
  async answer(sid, m) {
    const ok = result => ({ jsonrpc: '2.0', id: m.id, result }), no = (code, message) => ({ jsonrpc: '2.0', id: m.id, error: { code, message } }), p = m.params || {};
    if (m.method === 'initialize') return ok({ protocolVersion: p.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: this.name, version: '1.0.0' } }); if (m.method === 'ping') return ok({}); if (m.method === 'tools/list') return ok({ tools: this.list(sid) });
    if (m.method !== 'tools/call') return no(-32601, 'Unknown method'); if (!this.list(sid).some(t => t.name === p.name)) return no(-32602, 'Unknown tool');
    try { const c = await this.use(sid, p.name, p.arguments || {}); return ok({ content: typeof c === 'string' ? [{ type: 'text', text: c }] : c }); } catch (e) { return ok({ isError: true, content: [{ type: 'text', text: String(e.message).slice(0, 600) }] }); }
  }
}
module.exports = { Tools, tool };
