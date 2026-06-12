// 依存ゼロ・Node標準モジュールのみのHTTPサーバー
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createRoom,
  joinRoom,
  getState,
  addPost,
  setStatus,
  react,
  addReply,
} from './store.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, 'public');
const PORT = process.env.PORT || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) req.destroy(); // 1MB上限
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

const ERROR_STATUS = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  FULL: 409,
  EMPTY: 400,
  BAD_STATUS: 400,
  BAD_REACTION: 400,
};

function respond(res, result) {
  if (result && result.error) {
    return sendJSON(res, ERROR_STATUS[result.error] || 400, { error: result.error });
  }
  return sendJSON(res, 200, result);
}

async function handleApi(req, res, pathname) {
  const parts = pathname.split('/').filter(Boolean); // ['api', 'rooms', ...]
  const body = req.method === 'GET' ? {} : await readBody(req);
  const query = new URL(req.url, 'http://x').searchParams;

  // POST /api/rooms  -> 部屋を作る
  if (req.method === 'POST' && parts.length === 2 && parts[1] === 'rooms') {
    return respond(res, createRoom(body.name));
  }

  // POST /api/rooms/:code/join
  if (req.method === 'POST' && parts.length === 4 && parts[1] === 'rooms' && parts[3] === 'join') {
    return respond(res, joinRoom(parts[2].toUpperCase(), body.name));
  }

  // GET /api/rooms/:code?userId=
  if (req.method === 'GET' && parts.length === 3 && parts[1] === 'rooms') {
    return respond(res, getState(parts[2].toUpperCase(), query.get('userId')));
  }

  // POST /api/rooms/:code/posts
  if (req.method === 'POST' && parts.length === 4 && parts[1] === 'rooms' && parts[3] === 'posts') {
    return respond(res, addPost(parts[2].toUpperCase(), body.userId, body));
  }

  // POST /api/rooms/:code/posts/:id/status | react | reply
  if (req.method === 'POST' && parts.length === 6 && parts[1] === 'rooms' && parts[3] === 'posts') {
    const code = parts[2].toUpperCase();
    const postId = parts[4];
    const action = parts[5];
    if (action === 'status') return respond(res, setStatus(code, body.userId, postId, body.status));
    if (action === 'react') return respond(res, react(code, body.userId, postId, body.type));
    if (action === 'reply') return respond(res, addReply(code, body.userId, postId, body.text));
  }

  return sendJSON(res, 404, { error: 'NOT_FOUND' });
}

async function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  const filePath = normalize(join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not Found');
  }
  try {
    const content = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
    res.end(content);
  } catch {
    res.writeHead(500);
    res.end('Server Error');
  }
}

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  try {
    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname);
    } else {
      await serveStatic(req, res, pathname);
    }
  } catch (err) {
    sendJSON(res, 500, { error: 'INTERNAL', message: String(err && err.message) });
  }
});

server.listen(PORT, () => {
  console.log(`ふたりのつぶやき が起動しました → http://localhost:${PORT}`);
});
