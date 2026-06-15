import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = join(__dirname, '..', 'data');
mkdirSync(dataDir, { recursive: true });

const dbPath = process.env.DB_PATH || join(dataDir, 'tasks.db');
export const db = new DatabaseSync(dbPath);

// Schema -------------------------------------------------------------------
db.exec(`
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS members (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    email      TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    title       TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'todo',      -- todo | in_progress | done
    priority    TEXT NOT NULL DEFAULT 'medium',    -- low | medium | high
    assignee_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
    due_date    TEXT,
    position    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Seed a couple of demo members on first run so the board isn't empty.
const memberCount = db.prepare('SELECT COUNT(*) AS c FROM members').get().c;
if (memberCount === 0) {
  const insert = db.prepare('INSERT INTO members (name, email) VALUES (?, ?)');
  insert.run('Alice', 'alice@example.com');
  insert.run('Bob', 'bob@example.com');
}

// Members ------------------------------------------------------------------
export const members = {
  all() {
    return db.prepare('SELECT * FROM members ORDER BY name COLLATE NOCASE').all();
  },
  create({ name, email = null }) {
    const info = db.prepare('INSERT INTO members (name, email) VALUES (?, ?)').run(name, email);
    return db.prepare('SELECT * FROM members WHERE id = ?').get(info.lastInsertRowid);
  },
  remove(id) {
    return db.prepare('DELETE FROM members WHERE id = ?').run(id).changes > 0;
  },
};

// Tasks --------------------------------------------------------------------
const VALID_STATUS = new Set(['todo', 'in_progress', 'done']);
const VALID_PRIORITY = new Set(['low', 'medium', 'high']);

function rowToTask(row) {
  if (!row) return row;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    assignee_id: row.assignee_id,
    assignee_name: row.assignee_name ?? null,
    due_date: row.due_date,
    position: row.position,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

const SELECT_WITH_ASSIGNEE = `
  SELECT t.*, m.name AS assignee_name
  FROM tasks t
  LEFT JOIN members m ON m.id = t.assignee_id
`;

export const tasks = {
  all({ status, assignee_id } = {}) {
    const where = [];
    const params = [];
    if (status) { where.push('t.status = ?'); params.push(status); }
    if (assignee_id) { where.push('t.assignee_id = ?'); params.push(assignee_id); }
    const sql =
      SELECT_WITH_ASSIGNEE +
      (where.length ? ` WHERE ${where.join(' AND ')}` : '') +
      ' ORDER BY t.status, t.position, t.id';
    return db.prepare(sql).all(...params).map(rowToTask);
  },

  get(id) {
    return rowToTask(db.prepare(`${SELECT_WITH_ASSIGNEE} WHERE t.id = ?`).get(id));
  },

  create(data) {
    const { title } = data;
    if (!title || !title.trim()) throw new ValidationError('title is required');
    const status = VALID_STATUS.has(data.status) ? data.status : 'todo';
    const priority = VALID_PRIORITY.has(data.priority) ? data.priority : 'medium';
    const nextPos =
      db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM tasks WHERE status = ?').get(status).p;
    const info = db
      .prepare(
        `INSERT INTO tasks (title, description, status, priority, assignee_id, due_date, position)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        title.trim(),
        data.description ?? '',
        status,
        priority,
        data.assignee_id || null,
        data.due_date || null,
        nextPos
      );
    return this.get(info.lastInsertRowid);
  },

  update(id, data) {
    const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!existing) return null;
    if (data.status !== undefined && !VALID_STATUS.has(data.status)) {
      throw new ValidationError('invalid status');
    }
    if (data.priority !== undefined && !VALID_PRIORITY.has(data.priority)) {
      throw new ValidationError('invalid priority');
    }
    if (data.title !== undefined && !data.title.trim()) {
      throw new ValidationError('title cannot be empty');
    }
    const merged = {
      title: data.title !== undefined ? data.title.trim() : existing.title,
      description: data.description !== undefined ? data.description : existing.description,
      status: data.status !== undefined ? data.status : existing.status,
      priority: data.priority !== undefined ? data.priority : existing.priority,
      assignee_id:
        data.assignee_id !== undefined ? data.assignee_id || null : existing.assignee_id,
      due_date: data.due_date !== undefined ? data.due_date || null : existing.due_date,
      position: data.position !== undefined ? data.position : existing.position,
    };
    db.prepare(
      `UPDATE tasks
       SET title = ?, description = ?, status = ?, priority = ?, assignee_id = ?,
           due_date = ?, position = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      merged.title,
      merged.description,
      merged.status,
      merged.priority,
      merged.assignee_id,
      merged.due_date,
      merged.position,
      id
    );
    return this.get(id);
  },

  remove(id) {
    return db.prepare('DELETE FROM tasks WHERE id = ?').run(id).changes > 0;
  },
};

export class ValidationError extends Error {}
