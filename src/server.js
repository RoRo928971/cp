import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { members, tasks, ValidationError } from './db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, '..', 'public');
const PORT = process.env.PORT || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 1_000_000) reject(new Error('payload too large'));
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new ValidationError('invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

async function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const filePath = normalize(join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    return sendJson(res, 403, { error: 'forbidden' });
  }
  try {
    const data = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
}

async function handleApi(req, res, pathname) {
  const idMatch = pathname.match(/^\/api\/(tasks|members)\/(\d+)$/);
  const collection = pathname.match(/^\/api\/(tasks|members)$/);
  const method = req.method;

  // /api/tasks
  if (collection && collection[1] === 'tasks') {
    if (method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      return sendJson(res, 200, tasks.all({
        status: url.searchParams.get('status') || undefined,
        assignee_id: url.searchParams.get('assignee_id') || undefined,
      }));
    }
    if (method === 'POST') {
      const body = await readBody(req);
      return sendJson(res, 201, tasks.create(body));
    }
  }

  // /api/tasks/:id
  if (idMatch && idMatch[1] === 'tasks') {
    const id = Number(idMatch[2]);
    if (method === 'GET') {
      const task = tasks.get(id);
      return task ? sendJson(res, 200, task) : sendJson(res, 404, { error: 'task not found' });
    }
    if (method === 'PATCH' || method === 'PUT') {
      const body = await readBody(req);
      const updated = tasks.update(id, body);
      return updated ? sendJson(res, 200, updated) : sendJson(res, 404, { error: 'task not found' });
    }
    if (method === 'DELETE') {
      return tasks.remove(id)
        ? sendJson(res, 204, {})
        : sendJson(res, 404, { error: 'task not found' });
    }
  }

  // /api/members
  if (collection && collection[1] === 'members') {
    if (method === 'GET') return sendJson(res, 200, members.all());
    if (method === 'POST') {
      const body = await readBody(req);
      if (!body.name || !body.name.trim()) throw new ValidationError('name is required');
      return sendJson(res, 201, members.create({ name: body.name.trim(), email: body.email || null }));
    }
  }

  // /api/members/:id
  if (idMatch && idMatch[1] === 'members' && method === 'DELETE') {
    const id = Number(idMatch[2]);
    return members.remove(id)
      ? sendJson(res, 204, {})
      : sendJson(res, 404, { error: 'member not found' });
  }

  return sendJson(res, 404, { error: 'not found' });
}

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  try {
    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname);
    } else {
      await serveStatic(req, res, pathname);
    }
  } catch (err) {
    if (err instanceof ValidationError) {
      return sendJson(res, 400, { error: err.message });
    }
    console.error(err);
    sendJson(res, 500, { error: 'internal server error' });
  }
});

server.listen(PORT, () => {
  console.log(`Team Task Manager running at http://localhost:${PORT}`);
});

export { server };
