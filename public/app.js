'use strict';

const CATEGORIES = ['家事', '連絡', '時間', 'お金', '言葉づかい', 'スキンシップ', 'その他'];

const REACTIONS = [
  { type: 'gomen', emoji: '🙏', label: 'ごめんね' },
  { type: 'naosu', emoji: '💪', label: 'なおすね' },
  { type: 'arigato', emoji: '🥰', label: 'ありがとう' },
  { type: 'sumun', emoji: '🤔', label: 'うーん' },
];

const STATUS_INFO = {
  open: { label: 'つたえた', emoji: '💌' },
  working: { label: 'なおしてる途中', emoji: '🛠️' },
  resolved: { label: 'なおせた！', emoji: '✨' },
};

// やわらかい言い換えのヒント（簡易ルール）
const SOFTEN_RULES = [
  [/(いつも|毎回|絶対|必ず)/g, ''],
  [/しない(で|でよ)?/g, 'してくれると嬉しいな'],
  [/してくれない/g, 'してくれると嬉しいな'],
  [/やめて(よ)?/g, '控えてくれると助かるな'],
  [/遅い/g, 'もう少し早いと嬉しいな'],
  [/うるさい/g, '少し静かだと落ち着くな'],
  [/最悪/g, 'ちょっと残念だったな'],
  [/ムカつく/g, 'もやっとしちゃった'],
  [/(嫌だ|イヤだ|嫌い)/g, '苦手かも'],
  [/ちゃんと/g, 'できれば'],
];

const SOFT_PREFIXES = ['', 'できればなんだけど、', 'ささいなことなんだけど、', 'わがままかもだけど、'];
const SOFT_SUFFIXES = ['', ' いつもありがとう☺️', ' 無理しない範囲でね🌱', ' お願いできたら嬉しいな🙏'];

let state = {
  code: localStorage.getItem('ft_code') || null,
  userId: localStorage.getItem('ft_userId') || null,
  data: null,
  composer: { category: 'その他', level: 1 },
  filter: 'all',
  pollTimer: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

// ---------- API ----------
async function api(path, method = 'GET', body) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'ERROR'), { code: data.error });
  return data;
}

// ---------- 初期化 ----------
function init() {
  setupOnboarding();
  setupComposer();
  setupFilters();
  setupModal();

  if (state.code && state.userId) {
    enterMain();
  } else {
    show('onboarding');
  }
}

function show(screen) {
  $('#screen-onboarding').classList.toggle('hidden', screen !== 'onboarding');
  $('#screen-main').classList.toggle('hidden', screen !== 'main');
}

// ---------- オンボーディング ----------
function setupOnboarding() {
  $$('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      $$('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      const target = tab.dataset.tab;
      $$('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== target));
      $('#onboarding-error').classList.add('hidden');
    });
  });

  $('#btn-create').addEventListener('click', async () => {
    const name = $('#create-name').value.trim();
    if (!name) return onbError('お名前を入力してね');
    try {
      const r = await api('/api/rooms', 'POST', { name });
      saveSession(r.code, r.userId);
      enterMain();
      setTimeout(() => openShare(), 400);
    } catch (e) {
      onbError('部屋を作れませんでした');
    }
  });

  $('#btn-join').addEventListener('click', async () => {
    const name = $('#join-name').value.trim();
    const code = $('#join-code').value.trim().toUpperCase();
    if (!name) return onbError('お名前を入力してね');
    if (code.length !== 6) return onbError('コードは6文字だよ');
    try {
      const r = await api(`/api/rooms/${code}/join`, 'POST', { name });
      saveSession(r.code, r.userId);
      enterMain();
    } catch (e) {
      if (e.code === 'NOT_FOUND') onbError('その部屋が見つかりません');
      else if (e.code === 'FULL') onbError('この部屋はもう満員です（2人まで）');
      else onbError('入室できませんでした');
    }
  });

  $('#join-code').addEventListener('input', (e) => {
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  });
}

function onbError(msg) {
  const el = $('#onboarding-error');
  el.textContent = msg;
  el.classList.remove('hidden');
}

function saveSession(code, userId) {
  state.code = code;
  state.userId = userId;
  localStorage.setItem('ft_code', code);
  localStorage.setItem('ft_userId', userId);
}

function leaveSession() {
  localStorage.removeItem('ft_code');
  localStorage.removeItem('ft_userId');
  state.code = null;
  state.userId = null;
  state.data = null;
  if (state.pollTimer) clearInterval(state.pollTimer);
  show('onboarding');
}

// ---------- メイン ----------
async function enterMain() {
  show('main');
  $('#room-code').textContent = state.code;
  await refresh();
  if (state.pollTimer) clearInterval(state.pollTimer);
  state.pollTimer = setInterval(refresh, 4000);

  $('#btn-share').onclick = openShare;
  $('#btn-leave').onclick = () => {
    if (confirm('この端末からログアウトします。同じコードでまた入れます。')) leaveSession();
  };
}

async function refresh() {
  try {
    const data = await api(`/api/rooms/${state.code}?userId=${state.userId}`);
    state.data = data;
    render();
  } catch (e) {
    if (e.code === 'NOT_FOUND' || e.code === 'FORBIDDEN') leaveSession();
  }
}

function render() {
  if (!state.data) return;
  renderPartnerBanner();
  renderStats();
  renderTimeline();
}

function renderPartnerBanner() {
  const banner = $('#partner-banner');
  if (state.data.partner) {
    banner.className = 'partner-banner connected';
    banner.textContent = `💑 ${state.data.partner.name} さんとつながっています`;
  } else {
    banner.className = 'partner-banner waiting';
    banner.textContent = '⏳ 相手の参加を待っています…コードを共有してね';
  }
  banner.classList.remove('hidden');
}

function renderStats() {
  const posts = state.data.posts;
  const open = posts.filter((p) => p.status === 'open').length;
  const working = posts.filter((p) => p.status === 'working').length;
  const resolved = posts.filter((p) => p.status === 'resolved').length;
  $('#stats').innerHTML = `
    <div class="stat open"><div class="stat-num">${open}</div><div class="stat-label">つたえた</div></div>
    <div class="stat working"><div class="stat-num">${working}</div><div class="stat-label">なおし中</div></div>
    <div class="stat resolved"><div class="stat-num">${resolved}</div><div class="stat-label">なおせた</div></div>
  `;
}

function filterPosts(posts) {
  switch (state.filter) {
    case 'from-partner': return posts.filter((p) => p.authorId !== state.userId);
    case 'mine': return posts.filter((p) => p.authorId === state.userId);
    case 'open': return posts.filter((p) => p.status !== 'resolved');
    default: return posts;
  }
}

function renderTimeline() {
  const timeline = $('#timeline');
  const posts = filterPosts(state.data.posts);
  $('#empty-state').classList.toggle('hidden', posts.length > 0);
  timeline.innerHTML = '';
  posts.forEach((p) => timeline.appendChild(renderPost(p)));
}

function renderPost(p) {
  const mine = p.authorId === state.userId;
  const el = document.createElement('div');
  el.className = `post ${mine ? 'mine' : 'from-partner'} status-${p.status}`;

  const levelHearts = ['', '🩷', '💗', '❤️‍🔥'][p.level] || '🩷';
  const status = STATUS_INFO[p.status];

  // リアクション集計
  const reactRow = REACTIONS.map((r) => {
    const list = p.reactions.filter((x) => x.type === r.type);
    const mineReacted = list.some((x) => x.userId === state.userId);
    const count = list.length;
    return `<button class="react-btn ${mineReacted ? 'active' : ''}" data-react="${r.type}" data-post="${p.id}">
      ${r.emoji}<span class="react-label">${r.label}</span>${count ? `<span class="react-count">${count}</span>` : ''}
    </button>`;
  }).join('');

  // 相手の投稿に対してだけステータス操作を出す（直された側＝自分が改善するので）
  let actions = '';
  if (!mine) {
    if (p.status === 'open') {
      actions = `<button class="action-btn work" data-status="working" data-post="${p.id}">🛠️ なおしてみる</button>`;
    } else if (p.status === 'working') {
      actions = `<button class="action-btn done" data-status="resolved" data-post="${p.id}">✨ なおせた！</button>
                 <button class="action-btn reopen" data-status="open" data-post="${p.id}">戻す</button>`;
    } else {
      actions = `<button class="action-btn reopen" data-status="open" data-post="${p.id}">↺ まだかも</button>`;
    }
  } else if (p.status === 'resolved') {
    actions = `<button class="action-btn reopen" data-status="open" data-post="${p.id}">↺ まだ気になる</button>`;
  }

  const replies = p.replies.map((r) => `
    <div class="reply"><span class="reply-who">${esc(r.authorName)}</span>${esc(r.text)}</div>
  `).join('');

  el.innerHTML = `
    <div class="post-head">
      <span class="who ${mine ? 'me' : 'partner'}">${mine ? 'わたし' : esc(p.authorName)}</span>
      <span class="cat-tag">${esc(p.category)}</span>
      <span class="post-level">${levelHearts}</span>
      <span class="post-time">${timeAgo(p.createdAt)}</span>
    </div>
    <span class="status-badge ${p.status}">${status.emoji} ${status.label}</span>
    <p class="post-text">${esc(p.text)}</p>
    <div class="reactions">${reactRow}</div>
    ${actions ? `<div class="post-actions">${actions}</div>` : ''}
    ${replies ? `<div class="replies">${replies}</div>` : ''}
    <div class="reply-form">
      <input type="text" placeholder="ひとこと返す…" maxlength="300" data-reply-input="${p.id}" />
      <button data-reply-btn="${p.id}">送信</button>
    </div>
  `;

  // イベント
  el.querySelectorAll('[data-react]').forEach((btn) => {
    btn.addEventListener('click', () => doReact(p.id, btn.dataset.react));
  });
  el.querySelectorAll('[data-status]').forEach((btn) => {
    btn.addEventListener('click', () => doStatus(p.id, btn.dataset.status));
  });
  const replyBtn = el.querySelector(`[data-reply-btn="${p.id}"]`);
  const replyInput = el.querySelector(`[data-reply-input="${p.id}"]`);
  const sendReply = () => doReply(p.id, replyInput.value, replyInput);
  replyBtn.addEventListener('click', sendReply);
  replyInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendReply(); });

  return el;
}

async function doReact(postId, type) {
  try {
    await api(`/api/rooms/${state.code}/posts/${postId}/react`, 'POST', { userId: state.userId, type });
    await refresh();
  } catch { toast('うまくいきませんでした'); }
}

async function doStatus(postId, status) {
  try {
    await api(`/api/rooms/${state.code}/posts/${postId}/status`, 'POST', { userId: state.userId, status });
    await refresh();
    if (status === 'resolved') toast('なおせたね、ありがとう✨');
  } catch { toast('うまくいきませんでした'); }
}

async function doReply(postId, text, input) {
  if (!text.trim()) return;
  try {
    await api(`/api/rooms/${state.code}/posts/${postId}/reply`, 'POST', { userId: state.userId, text });
    input.value = '';
    await refresh();
  } catch { toast('送信できませんでした'); }
}

// ---------- 投稿フォーム ----------
function setupComposer() {
  const chips = $('#category-chips');
  CATEGORIES.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'chip' + (c === 'その他' ? ' active' : '');
    b.textContent = c;
    b.addEventListener('click', () => {
      $$('#category-chips .chip').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      state.composer.category = c;
    });
    chips.appendChild(b);
  });

  $$('.level-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('.level-btn').forEach((x) => x.classList.remove('active'));
      btn.classList.add('active');
      state.composer.level = Number(btn.dataset.level);
    });
  });

  $('#btn-post').addEventListener('click', submitPost);
  $('#btn-soften').addEventListener('click', softenText);
}

async function submitPost() {
  const ta = $('#post-text');
  const text = ta.value.trim();
  if (!text) return toast('呟きを入力してね');
  try {
    await api(`/api/rooms/${state.code}/posts`, 'POST', {
      userId: state.userId,
      text,
      category: state.composer.category,
      level: state.composer.level,
    });
    ta.value = '';
    await refresh();
    toast('そっと伝えました💌');
  } catch {
    toast('送信できませんでした');
  }
}

function softenText() {
  const ta = $('#post-text');
  let t = ta.value.trim();
  if (!t) return toast('先に呟きを入力してね');
  SOFTEN_RULES.forEach(([re, rep]) => { t = t.replace(re, rep); });
  t = t.replace(/\s+/g, ' ').trim();
  const pre = SOFT_PREFIXES[Math.floor(Math.random() * SOFT_PREFIXES.length)];
  const suf = SOFT_SUFFIXES[Math.floor(Math.random() * SOFT_SUFFIXES.length)];
  ta.value = pre + t + suf;
  toast('やわらかくしてみたよ✨ 自由に直してね');
}

// ---------- フィルタ ----------
function setupFilters() {
  $$('.filter').forEach((f) => {
    f.addEventListener('click', () => {
      $$('.filter').forEach((x) => x.classList.remove('active'));
      f.classList.add('active');
      state.filter = f.dataset.filter;
      renderTimeline();
    });
  });
}

// ---------- 共有モーダル ----------
function setupModal() {
  $('#btn-close-share').addEventListener('click', () => $('#share-modal').classList.add('hidden'));
  $('#btn-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(state.code);
      toast('コードをコピーしました📋');
    } catch {
      toast(`コード: ${state.code}`);
    }
  });
}

function openShare() {
  $('#share-code').textContent = state.code;
  $('#share-modal').classList.remove('hidden');
}

// ---------- ユーティリティ ----------
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function timeAgo(ts) {
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'たった今';
  if (m < 60) return `${m}分前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}時間前`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}日前`;
  return new Date(ts).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });
}

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  requestAnimationFrame(() => el.classList.add('show'));
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.classList.add('hidden'), 300);
  }, 2200);
}

document.addEventListener('DOMContentLoaded', init);
