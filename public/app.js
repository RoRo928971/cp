const COLUMNS = [
  { key: 'todo', label: '未着手' },
  { key: 'in_progress', label: '進行中' },
  { key: 'done', label: '完了' },
];
const PRIORITY_LABEL = { low: '低', medium: '中', high: '高' };

let state = { tasks: [], members: [], filterAssignee: '' };

// --- API helpers ----------------------------------------------------------
async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const loadMembers = () => api('/api/members').then((m) => (state.members = m));
const loadTasks = () => {
  const q = state.filterAssignee ? `?assignee_id=${state.filterAssignee}` : '';
  return api(`/api/tasks${q}`).then((t) => (state.tasks = t));
};

// --- Rendering ------------------------------------------------------------
const initials = (name) =>
  name ? name.trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase() : '?';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function taskCard(task) {
  const due = task.due_date
    ? `<span class="due ${isOverdue(task) ? 'overdue' : ''}">📅 ${task.due_date}</span>`
    : '';
  const assignee = task.assignee_name
    ? `<span class="avatar" title="${esc(task.assignee_name)}">${initials(task.assignee_name)}</span>`
    : '';
  return `
    <div class="card prio-${task.priority}" draggable="true" data-id="${task.id}">
      <div class="card-title">${esc(task.title)}</div>
      <div class="card-meta">
        <span class="badge prio-${task.priority}">${PRIORITY_LABEL[task.priority]}</span>
        ${due}
        ${assignee}
      </div>
    </div>`;
}

function isOverdue(task) {
  if (!task.due_date || task.status === 'done') return false;
  return task.due_date < new Date().toISOString().slice(0, 10);
}

function render() {
  const board = document.getElementById('board');
  board.innerHTML = COLUMNS.map((col) => {
    const items = state.tasks.filter((t) => t.status === col.key);
    const cards = items.length
      ? items.map(taskCard).join('')
      : '<div class="empty">タスクなし</div>';
    return `
      <section class="column" data-status="${col.key}">
        <div class="column-header"><span>${col.label}</span><span class="count">${items.length}</span></div>
        <div class="cards">${cards}</div>
      </section>`;
  }).join('');
  attachDnD();
}

function renderAssigneeOptions() {
  const opts = state.members
    .map((m) => `<option value="${m.id}">${esc(m.name)}</option>`)
    .join('');
  document.getElementById('task-assignee').innerHTML =
    `<option value="">未割り当て</option>${opts}`;
  const filter = document.getElementById('filter-assignee');
  filter.innerHTML = `<option value="">全員</option>${opts}`;
  filter.value = state.filterAssignee;
}

function renderMembers() {
  const list = document.getElementById('members-list');
  list.innerHTML = state.members.length
    ? state.members
        .map(
          (m) => `<li>
            <span><strong>${esc(m.name)}</strong> <span class="meta">${esc(m.email || '')}</span></span>
            <button class="link-danger" data-del-member="${m.id}">削除</button>
          </li>`
        )
        .join('')
    : '<div class="empty">メンバーがいません</div>';
}

// --- Drag & drop ----------------------------------------------------------
function attachDnD() {
  document.querySelectorAll('.card').forEach((card) => {
    card.addEventListener('dragstart', (e) => {
      card.classList.add('dragging');
      e.dataTransfer.setData('text/plain', card.dataset.id);
    });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
    card.addEventListener('click', () => openTaskModal(Number(card.dataset.id)));
  });
  document.querySelectorAll('.column').forEach((col) => {
    col.addEventListener('dragover', (e) => {
      e.preventDefault();
      col.classList.add('drag-over');
    });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', async (e) => {
      e.preventDefault();
      col.classList.remove('drag-over');
      const id = Number(e.dataTransfer.getData('text/plain'));
      const newStatus = col.dataset.status;
      const task = state.tasks.find((t) => t.id === id);
      if (!task || task.status === newStatus) return;
      try {
        await api(`/api/tasks/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: newStatus }),
        });
        await refresh();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

// --- Task modal -----------------------------------------------------------
function openTaskModal(id = null) {
  const form = document.getElementById('task-form');
  form.reset();
  document.getElementById('task-id').value = id ?? '';
  const deleteBtn = document.getElementById('delete-task-btn');
  if (id) {
    const t = state.tasks.find((x) => x.id === id);
    if (!t) return;
    document.getElementById('task-modal-title').textContent = 'タスク編集';
    document.getElementById('task-title').value = t.title;
    document.getElementById('task-description').value = t.description;
    document.getElementById('task-status').value = t.status;
    document.getElementById('task-priority').value = t.priority;
    document.getElementById('task-assignee').value = t.assignee_id || '';
    document.getElementById('task-due').value = t.due_date || '';
    deleteBtn.classList.remove('hidden');
  } else {
    document.getElementById('task-modal-title').textContent = 'タスク追加';
    deleteBtn.classList.add('hidden');
  }
  show('task-modal');
}

async function submitTask(e) {
  e.preventDefault();
  const id = document.getElementById('task-id').value;
  const payload = {
    title: document.getElementById('task-title').value,
    description: document.getElementById('task-description').value,
    status: document.getElementById('task-status').value,
    priority: document.getElementById('task-priority').value,
    assignee_id: document.getElementById('task-assignee').value || null,
    due_date: document.getElementById('task-due').value || null,
  };
  try {
    if (id) {
      await api(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    } else {
      await api('/api/tasks', { method: 'POST', body: JSON.stringify(payload) });
    }
    hide('task-modal');
    await refresh();
  } catch (err) {
    alert(err.message);
  }
}

async function deleteTask() {
  const id = document.getElementById('task-id').value;
  if (!id || !confirm('このタスクを削除しますか？')) return;
  try {
    await api(`/api/tasks/${id}`, { method: 'DELETE' });
    hide('task-modal');
    await refresh();
  } catch (err) {
    alert(err.message);
  }
}

// --- Members modal --------------------------------------------------------
async function submitMember(e) {
  e.preventDefault();
  const name = document.getElementById('member-name').value.trim();
  const email = document.getElementById('member-email').value.trim();
  if (!name) return;
  try {
    await api('/api/members', { method: 'POST', body: JSON.stringify({ name, email }) });
    document.getElementById('member-form').reset();
    await loadMembers();
    renderMembers();
    renderAssigneeOptions();
  } catch (err) {
    alert(err.message);
  }
}

async function deleteMember(id) {
  if (!confirm('このメンバーを削除しますか？担当タスクは未割り当てになります。')) return;
  try {
    await api(`/api/members/${id}`, { method: 'DELETE' });
    await Promise.all([loadMembers(), loadTasks()]);
    renderMembers();
    renderAssigneeOptions();
    render();
  } catch (err) {
    alert(err.message);
  }
}

// --- Utilities ------------------------------------------------------------
const show = (id) => document.getElementById(id).classList.remove('hidden');
const hide = (id) => document.getElementById(id).classList.add('hidden');

async function refresh() {
  await loadTasks();
  render();
}

// --- Init -----------------------------------------------------------------
function init() {
  document.getElementById('add-task-btn').addEventListener('click', () => openTaskModal());
  document.getElementById('manage-members-btn').addEventListener('click', () => {
    renderMembers();
    show('members-modal');
  });
  document.getElementById('task-form').addEventListener('submit', submitTask);
  document.getElementById('delete-task-btn').addEventListener('click', deleteTask);
  document.getElementById('member-form').addEventListener('submit', submitMember);

  document.getElementById('filter-assignee').addEventListener('change', async (e) => {
    state.filterAssignee = e.target.value;
    await refresh();
  });

  document.getElementById('members-list').addEventListener('click', (e) => {
    const id = e.target.dataset.delMember;
    if (id) deleteMember(Number(id));
  });

  document.querySelectorAll('.close-modal').forEach((btn) =>
    btn.addEventListener('click', (e) => e.target.closest('.modal').classList.add('hidden'))
  );
  document.querySelectorAll('.modal').forEach((m) =>
    m.addEventListener('click', (e) => {
      if (e.target === m) m.classList.add('hidden');
    })
  );

  Promise.all([loadMembers(), loadTasks()])
    .then(() => {
      renderAssigneeOptions();
      render();
    })
    .catch((err) => alert('読み込みに失敗しました: ' + err.message));
}

document.addEventListener('DOMContentLoaded', init);
