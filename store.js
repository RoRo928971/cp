// シンプルなJSONファイルストア（外部DB不要）
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, 'data');
const DB_PATH = join(DATA_DIR, 'db.json');

function load() {
  if (!existsSync(DB_PATH)) return { rooms: {} };
  try {
    return JSON.parse(readFileSync(DB_PATH, 'utf8'));
  } catch {
    return { rooms: {} };
  }
}

let db = load();
let saveTimer = null;

function save() {
  // 連続書き込みをまとめて永続化
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
  }, 50);
}

// 紛らわしい文字を避けた6桁のルームコード
function makeRoomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = '';
    for (let i = 0; i < 6; i++) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
  } while (db.rooms[code]);
  return code;
}

export function createRoom(name) {
  const code = makeRoomCode();
  const user = { id: randomUUID(), name: cleanName(name), joinedAt: Date.now() };
  db.rooms[code] = {
    code,
    createdAt: Date.now(),
    members: [user],
    posts: [],
  };
  save();
  return { code, userId: user.id };
}

export function joinRoom(code, name) {
  const room = db.rooms[code];
  if (!room) return { error: 'NOT_FOUND' };
  if (room.members.length >= 2) {
    // すでに2人いる場合は同じ部屋への再入室のみ許可（コード共有の都合上は新規参加不可）
    return { error: 'FULL' };
  }
  const user = { id: randomUUID(), name: cleanName(name), joinedAt: Date.now() };
  room.members.push(user);
  save();
  return { code, userId: user.id };
}

export function getRoom(code) {
  return db.rooms[code] || null;
}

function findMember(room, userId) {
  return room.members.find((m) => m.id === userId) || null;
}

export function getState(code, userId) {
  const room = db.rooms[code];
  if (!room) return { error: 'NOT_FOUND' };
  const me = findMember(room, userId);
  if (!me) return { error: 'FORBIDDEN' };
  const partner = room.members.find((m) => m.id !== userId) || null;
  return {
    code: room.code,
    me: { id: me.id, name: me.name },
    partner: partner ? { id: partner.id, name: partner.name } : null,
    posts: room.posts
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((p) => publicPost(p, room)),
  };
}

function publicPost(p, room) {
  const author = room.members.find((m) => m.id === p.authorId);
  return {
    id: p.id,
    authorId: p.authorId,
    authorName: author ? author.name : '退出した人',
    text: p.text,
    category: p.category,
    level: p.level,
    status: p.status,
    createdAt: p.createdAt,
    reactions: p.reactions,
    replies: p.replies.map((r) => ({
      ...r,
      authorName: (room.members.find((m) => m.id === r.userId) || {}).name || '相手',
    })),
  };
}

export function addPost(code, userId, { text, category, level }) {
  const room = db.rooms[code];
  if (!room) return { error: 'NOT_FOUND' };
  if (!findMember(room, userId)) return { error: 'FORBIDDEN' };
  const clean = String(text || '').trim().slice(0, 500);
  if (!clean) return { error: 'EMPTY' };
  const post = {
    id: randomUUID(),
    authorId: userId,
    text: clean,
    category: VALID_CATEGORIES.includes(category) ? category : 'その他',
    level: [1, 2, 3].includes(Number(level)) ? Number(level) : 1,
    status: 'open',
    createdAt: Date.now(),
    reactions: [],
    replies: [],
  };
  room.posts.push(post);
  save();
  return { post: publicPost(post, room) };
}

export function setStatus(code, userId, postId, status) {
  const room = db.rooms[code];
  if (!room) return { error: 'NOT_FOUND' };
  if (!findMember(room, userId)) return { error: 'FORBIDDEN' };
  const post = room.posts.find((p) => p.id === postId);
  if (!post) return { error: 'NOT_FOUND' };
  if (!['open', 'working', 'resolved'].includes(status)) return { error: 'BAD_STATUS' };
  post.status = status;
  save();
  return { post: publicPost(post, room) };
}

export function react(code, userId, postId, type) {
  const room = db.rooms[code];
  if (!room) return { error: 'NOT_FOUND' };
  if (!findMember(room, userId)) return { error: 'FORBIDDEN' };
  const post = room.posts.find((p) => p.id === postId);
  if (!post) return { error: 'NOT_FOUND' };
  if (!VALID_REACTIONS.includes(type)) return { error: 'BAD_REACTION' };
  // 同じ人の同じ種類はトグル
  const existing = post.reactions.findIndex((r) => r.userId === userId && r.type === type);
  if (existing >= 0) {
    post.reactions.splice(existing, 1);
  } else {
    post.reactions.push({ userId, type, at: Date.now() });
  }
  save();
  return { post: publicPost(post, room) };
}

export function addReply(code, userId, postId, text) {
  const room = db.rooms[code];
  if (!room) return { error: 'NOT_FOUND' };
  if (!findMember(room, userId)) return { error: 'FORBIDDEN' };
  const post = room.posts.find((p) => p.id === postId);
  if (!post) return { error: 'NOT_FOUND' };
  const clean = String(text || '').trim().slice(0, 300);
  if (!clean) return { error: 'EMPTY' };
  post.replies.push({ userId, text: clean, at: Date.now() });
  save();
  return { post: publicPost(post, room) };
}

function cleanName(name) {
  const clean = String(name || '').trim().slice(0, 20);
  return clean || 'わたし';
}

export const VALID_CATEGORIES = ['家事', '連絡', '時間', 'お金', '言葉づかい', 'スキンシップ', 'その他'];
export const VALID_REACTIONS = ['gomen', 'naosu', 'arigato', 'sumun'];
