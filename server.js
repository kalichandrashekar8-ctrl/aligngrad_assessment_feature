// AlignGrad Assessment server. Node.js 18+, no packages needed.
// Run:  ADMIN_PASSWORD=... HANDOFF_KEY=... node server.js
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Core = require('./public/core.js');

const PORT = Number(process.env.PORT) || 3000;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'change-me-admin';
const HANDOFF_KEY = process.env.HANDOFF_KEY || 'change-me-handoff-key';
const SELF_APPLY = process.env.SELF_APPLY !== 'false'; // turn off once AlignGrad uses /api/handoff
const TRUST_PROXY = process.env.TRUST_PROXY === 'true';  // set when nginx sits in front and sends X-Real-IP
const HOST = process.env.HOST || '127.0.0.1';             // only nginx on the same machine can reach it
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data', 'db.json');
const SNAP_DIR = process.env.SNAP_DIR || path.join(__dirname, 'data', 'snapshots');
const REQUIRE_CAMERA = process.env.REQUIRE_CAMERA !== 'false';

if (!process.env.ADMIN_PASSWORD || !process.env.HANDOFF_KEY) {
  console.warn('Warning: using default ADMIN_PASSWORD / HANDOFF_KEY. Set both before going live.');
}

// --- storage: one JSON file, written atomically (swap for a real database later) ---
function load() {
  if (fs.existsSync(DB_FILE)) return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'seed.json'), 'utf8'));
  return { jobs: seed.jobs, questions: seed.questions, attempts: [] };
}
const db = load();
function save() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}
save();
// Webcam photos are stored as files, one folder per attempt. Tokens are server-made UUIDs.
const snapPath = (token, n) => path.join(SNAP_DIR, token.replace(/[^a-zA-Z0-9-]/g, ''), n + '.jpg');
const core = Core.create(db, save, undefined, {
  requireCamera: REQUIRE_CAMERA,
  storeImage(token, n, base64) {
    const f = snapPath(token, n);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, Buffer.from(base64, 'base64'));
  },
  loadImage(token, n) {
    const f = snapPath(token, n);
    return fs.existsSync(f) ? fs.readFileSync(f).toString('base64') : null;
  }
});

// --- helpers ---
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'"
};

function send(res, status, body, type) {
  res.writeHead(status, Object.assign({ 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, SECURITY_HEADERS));
  res.end(type ? body : JSON.stringify(body));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Core.HttpError(413, 'Request too large.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Core.HttpError(400, 'Invalid JSON.')); } });
    req.on('error', reject);
  });
}

// Simple per-IP limit: 300 API calls a minute.
const hits = new Map();
setInterval(() => hits.clear(), 60000).unref();
function limited(ip) { const n = (hits.get(ip) || 0) + 1; hits.set(ip, n); return n > 300; }

const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/admin': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/core.js': ['core.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/vendor/face-api.js': ['vendor/face-api.js', 'text/javascript; charset=utf-8'],
  '/vendor/models/tiny_face_detector_model-weights_manifest.json': ['vendor/models/tiny_face_detector_model-weights_manifest.json', 'application/json'],
  '/vendor/models/tiny_face_detector_model.bin': ['vendor/models/tiny_face_detector_model.bin', 'application/octet-stream']
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, BASE_URL);
  try {
    if (req.method === 'GET' && STATIC[url.pathname]) {
      const [file, type] = STATIC[url.pathname];
      const cache = file.startsWith('vendor/') ? { 'Cache-Control': 'public, max-age=604800' } : {};
      res.writeHead(200, Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-store' }, SECURITY_HEADERS, cache));
      return res.end(fs.readFileSync(path.join(__dirname, 'public', file)));
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const ip = (TRUST_PROXY && req.headers['x-real-ip']) || req.socket.remoteAddress;
      if (limited(ip)) return send(res, 429, { error: 'Too many requests. Wait a minute.' });
      const route = url.pathname.slice(5);
      const body = await readBody(req, route === 'snapshot' ? 512 * 1024 : 64 * 1024);
      const auth = {
        admin: safeEqual(req.headers['x-admin-password'], ADMIN_PASSWORD),
        partner: safeEqual(req.headers['x-api-key'], HANDOFF_KEY),
        selfApply: SELF_APPLY
      };
      const data = core.handle(route, body, auth);
      if (route === 'handoff') data.url = `${BASE_URL}/?t=${encodeURIComponent(data.token)}`;
      return send(res, 200, data);
    }
    send(res, 404, { error: 'Not found.' });
  } catch (e) {
    if (e instanceof Core.HttpError) return send(res, e.status, { error: e.message });
    console.error(e);
    send(res, 500, { error: 'Server error.' });
  }
}).listen(PORT, HOST, () => console.log(`AlignGrad Assessment listening on ${HOST}:${PORT}, public address ${BASE_URL}`));
