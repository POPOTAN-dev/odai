'use strict';

const PRESET_GAMES = ['大喜利', '全員一致'];
const FIREBASE_VER = '10.12.2';
const LS_ITEMS = 'odai-items-v1';
const LS_GAMES = 'odai-games-v1';
const LS_SEL = 'odai-selected-game';

const $ = id => document.getElementById(id);
let items = [];               // {id, text, game, star, used, created}
let selectedGame = lsGet(LS_SEL) || '';   // '' = すべて
let extraGames = JSON.parse(lsGet(LS_GAMES) || '[]');
let favOnly = false, unusedOnly = false;
let editingId = null, confirmId = null;
let store = null;

/* ---------- 小物 ---------- */
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function btn(cls, label, title, fn) {
  const b = el('button', cls, label); b.type = 'button';
  if (title) { b.title = title; b.setAttribute('aria-label', title); }
  b.addEventListener('click', fn); return b;
}
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1800);
}
function newId() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/-/g, '');
}
function fmt(ms) { const d = new Date(ms); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; }
function setSync(state, text) {
  $('syncDot').className = 'dot ' + (state || '');
  $('syncText').textContent = text;
}
function failed(e) {
  console.error(e);
  toast('保存できませんでした。もう一度試してください');
}
function clean(x) {
  return {
    id: String(x.id || newId()),
    text: String(x.text || ''),
    game: String(x.game || PRESET_GAMES[0]),
    star: !!x.star, used: !!x.used,
    created: Number(x.created) || Date.now(),
  };
}

/* ---------- 保存先：この端末 ---------- */
function localStore() {
  let data = [];
  try { data = JSON.parse(lsGet(LS_ITEMS) || '[]').map(clean); } catch (e) {}
  let cb = () => {};
  const commit = () => { lsSet(LS_ITEMS, JSON.stringify(data)); cb(data.slice()); };
  return {
    kind: 'local',
    subscribe(f) { cb = f; f(data.slice()); setSync('', 'この端末に保存'); },
    add(it) { data.unshift(it); commit(); },
    update(id, p) { const t = data.find(x => x.id === id); if (t) Object.assign(t, p); commit(); },
    remove(id) { data = data.filter(x => x.id !== id); commit(); },
    all() { return data.slice(); },
    clear() { data = []; commit(); },
  };
}

/* ---------- 保存先：Firebase（オフラインでも書ける） ---------- */
function cloudStore(db, uid) {
  const col = db.collection('users').doc(uid).collection('odai');
  return {
    kind: 'cloud',
    subscribe(f) {
      return col.onSnapshot({ includeMetadataChanges: true }, snap => {
        f(snap.docs.map(d => clean({ id: d.id, ...d.data() })));
        if (snap.metadata.hasPendingWrites) setSync('wait', '送信待ち');
        else if (snap.metadata.fromCache) setSync('wait', navigator.onLine ? '接続中…' : 'オフライン');
        else setSync('ok', '同期済み');
      }, err => { console.error(err); setSync('', '同期エラー'); toast('同期できませんでした。設定手順の「ルール」を確認してください'); });
    },
    // オフラインでは書き込みの完了を待たない（つながったら自動で送られる）
    add(it) { const { id, ...rest } = it; col.doc(id).set(rest).catch(failed); },
    update(id, p) { col.doc(id).update(p).catch(failed); },
    remove(id) { col.doc(id).delete().catch(failed); },
  };
}

/* ---------- ゲーム一覧 ---------- */
function gameList() {
  const set = new Set(PRESET_GAMES);
  extraGames.forEach(g => set.add(g));
  items.forEach(i => set.add(i.game));
  return [...set];
}
function rememberGame(name) {
  if (!gameList().includes(name)) { extraGames.push(name); lsSet(LS_GAMES, JSON.stringify(extraGames)); }
}
function fillGameSelect(sel, current) {
  sel.replaceChildren();
  for (const g of gameList()) { const o = el('option', null, g); o.value = g; sel.append(o); }
  const o = el('option', null, '＋ 新しいゲーム…'); o.value = '__new'; sel.append(o);
  sel.value = current && gameList().includes(current) ? current : PRESET_GAMES[0];
}

/* ---------- 表示 ---------- */
function render() {
  // タブ
  const nav = $('games'); nav.replaceChildren();
  const counts = {}; items.forEach(i => counts[i.game] = (counts[i.game] || 0) + 1);
  const chip = (label, value, n) => {
    const b = btn('game-chip', label, null, () => {
      selectedGame = value; lsSet(LS_SEL, value);
      if (value) $('newGame').value = value;
      render();
    });
    b.setAttribute('aria-pressed', String(selectedGame === value));
    b.append(el('span', 'n', String(n)));
    return b;
  };
  nav.append(chip('すべて', '', items.length));
  for (const g of gameList()) nav.append(chip(g, g, counts[g] || 0));
  if (selectedGame && !gameList().includes(selectedGame)) selectedGame = '';

  // 入力欄のゲーム選択（入力途中の値は保つ）
  const sel = $('newGame');
  const keep = sel.value && sel.value !== '__new' ? sel.value : (selectedGame || PRESET_GAMES[0]);
  if (sel.value !== '__new') fillGameSelect(sel, selectedGame || keep);

  // 一覧
  const q = $('search').value.trim().toLowerCase();
  const shown = items
    .filter(i => !selectedGame || i.game === selectedGame)
    .filter(i => !favOnly || i.star)
    .filter(i => !unusedOnly || !i.used)
    .filter(i => !q || q.split(/\s+/).every(w => i.text.toLowerCase().includes(w)))
    .sort((a, b) => b.created - a.created);

  const list = $('list'); list.replaceChildren();
  if (!shown.length) {
    const li = el('li', 'empty');
    if (items.length) li.append(el('b', null, '見つかりません'), '絞り込みを変えてみてください');
    else li.append(el('b', null, 'まだお題がありません'), '上の欄に書いて、ゲームを選んで「追加」');
    list.append(li); return;
  }
  for (const it of shown) list.append(row(it));
  const ta = list.querySelector('.edit-box textarea');
  if (ta && document.activeElement !== ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
}

function row(it) {
  const li = el('li', 'item' + (it.used ? ' used' : ''));
  if (editingId === it.id) {
    const box = el('div', 'edit-box');
    const ta = el('textarea'); ta.value = it.text; ta.id = 'edit-text';
    const gs = el('select'); gs.id = 'edit-game'; gs.setAttribute('aria-label', 'ゲーム');
    fillGameSelect(gs, it.game);
    const gname = el('input'); gname.type = 'text'; gname.placeholder = 'ゲーム名'; gname.hidden = true;
    gs.addEventListener('change', () => { gname.hidden = gs.value !== '__new'; if (!gname.hidden) gname.focus(); });
    const save = () => {
      const text = ta.value.trim();
      let game = gs.value === '__new' ? gname.value.trim() : gs.value;
      if (!game) game = it.game;
      editingId = null;
      if (text && (text !== it.text || game !== it.game)) { rememberGame(game); store.update(it.id, { text, game }); }
      render();
    };
    ta.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (e.key === 'Escape') { editingId = null; render(); }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
    });
    const btns = el('div', 'btns');
    btns.append(gs, gname, btn('', 'やめる', null, () => { editingId = null; render(); }), btn('primary', '保存', null, save));
    box.append(ta, btns); li.append(box); return li;
  }

  li.append(el('div', 'text', it.text));
  const r = el('div', 'row');
  const meta = el('span', 'meta');
  if (!selectedGame) meta.append(el('span', 'badge', it.game));
  meta.append(el('span', null, fmt(it.created)));
  if (it.used) meta.append(el('span', 'used-badge', '使用済み'));
  r.append(meta);

  if (confirmId === it.id) {
    r.append(
      btn('icon', 'やめる', null, () => { confirmId = null; render(); }),
      btn('icon danger', '削除する', null, () => { confirmId = null; store.remove(it.id); toast('削除しました'); })
    );
  } else {
    r.append(
      btn('icon star' + (it.star ? ' on' : ''), it.star ? '★' : '☆', it.star ? '★を外す' : '★を付ける', () => store.update(it.id, { star: !it.star })),
      btn('icon' + (it.used ? ' on-ok' : ''), it.used ? '✓使用' : '使った', it.used ? '使用済みを外す' : '使用済みにする', () => store.update(it.id, { used: !it.used })),
      btn('icon', 'コピー', 'お題をコピー', () => copy(it.text)),
      btn('icon', '編集', 'お題を編集', () => { editingId = it.id; confirmId = null; render(); }),
      btn('icon', '削除', 'お題を削除', () => { confirmId = it.id; editingId = null; render(); })
    );
  }
  li.append(r); return li;
}

function copy(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => toast('コピーしました'), () => toast('コピーできませんでした'));
  } else toast('コピーできませんでした');
}

/* ---------- 入力 ---------- */
$('newGame').addEventListener('change', () => {
  const isNew = $('newGame').value === '__new';
  $('newGameName').hidden = !isNew;
  if (isNew) $('newGameName').focus();
});
$('form').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('newText').value.trim();
  if (!text) { $('newText').focus(); return; }
  let game = $('newGame').value;
  if (game === '__new') {
    game = $('newGameName').value.trim();
    if (!game) { toast('ゲーム名を入れてください'); $('newGameName').focus(); return; }
    rememberGame(game);
    $('newGameName').value = ''; $('newGameName').hidden = true;
    $('newGame').value = PRESET_GAMES[0];
    if (selectedGame) { selectedGame = game; lsSet(LS_SEL, game); }
  }
  store.add({ id: newId(), text, game, star: false, used: false, created: Date.now() });
  $('newText').value = '';
  fillGameSelect($('newGame'), game);
  toast(`「${game}」に追加しました`);
});
$('newText').addEventListener('keydown', e => {
  if (e.isComposing) return;
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('form').requestSubmit(); }
});
$('search').addEventListener('input', render);
for (const [id, set] of [['favOnly', v => favOnly = v], ['unusedOnly', v => unusedOnly = v]]) {
  $(id).addEventListener('click', () => {
    const v = $(id).getAttribute('aria-pressed') !== 'true';
    set(v); $(id).setAttribute('aria-pressed', String(v)); render();
  });
}

/* ---------- バックアップ ---------- */
$('exportBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ version: 1, items }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  const d = new Date();
  a.href = URL.createObjectURL(blob);
  a.download = `odai-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('importBtn').addEventListener('click', () => $('importFile').click());
$('importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    const arr = Array.isArray(d) ? d : (d.items || d.odai || []);
    const have = new Set(items.map(i => i.id));
    let n = 0;
    for (const x of arr) {
      if (!x || typeof x.text !== 'string') continue;
      const it = clean(x);
      if (have.has(it.id)) continue;
      store.add(it); n++;
    }
    toast(n ? `${n}個のお題を読み込みました` : '新しいお題はありませんでした');
  } catch (err) { toast('このファイルは読み込めません'); }
});

/* ---------- 起動 ---------- */
function start(s) {
  store = s;
  $('login').hidden = true; $('main').hidden = false;
  store.subscribe(list => { items = list; render(); });
}

function loadScript(src) {
  return new Promise((ok, ng) => {
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = ng;
    document.head.append(s);
  });
}

async function boot() {
  const cfg = window.ODAI_FIREBASE_CONFIG;
  if (!cfg) {
    start(localStore());
    $('accountInfo').textContent = '保存先：この端末だけ（Firebaseを設定するとスマホとPCで同期できます）';
    return;
  }
  setSync('wait', '準備中…');
  try {
    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VER}/`;
    await loadScript(base + 'firebase-app-compat.js');
    await Promise.all([loadScript(base + 'firebase-auth-compat.js'), loadScript(base + 'firebase-firestore-compat.js')]);
  } catch (e) {
    setSync('', 'オフライン');
    $('main').hidden = false;
    $('list').replaceChildren(Object.assign(el('li', 'empty'), { textContent: '初回はネットにつないで開いてください' }));
    return;
  }
  firebase.initializeApp(cfg);
  const db = firebase.firestore();
  try { await db.enablePersistence({ synchronizeTabs: true }); } catch (e) { /* 別タブ等。オンライン時は問題なし */ }
  const auth = firebase.auth();

  let unsub = null;
  auth.onAuthStateChanged(async user => {
    if (unsub) { unsub(); unsub = null; }
    if (!user) {
      $('main').hidden = true; $('login').hidden = false; $('logoutBtn').hidden = true;
      setSync('', '未ログイン');
      return;
    }
    const cloud = cloudStore(db, user.uid);
    // この端末だけに保存していたお題があれば、クラウドへ移す
    const local = localStore();
    const old = local.all();
    if (old.length) { old.forEach(it => cloud.add(it)); local.clear(); toast(`この端末の${old.length}個を同期に移しました`); }
    $('accountInfo').textContent = `ログイン中：${user.email || ''}`;
    $('logoutBtn').hidden = false;
    store = cloud;
    $('login').hidden = true; $('main').hidden = false;
    unsub = cloud.subscribe(list => { items = list; render(); });
  });

  $('login').addEventListener('submit', async e => {
    e.preventDefault();
    $('loginErr').textContent = ''; $('loginBtn').disabled = true;
    try {
      await auth.signInWithEmailAndPassword($('email').value.trim(), $('password').value);
      $('password').value = '';
    } catch (err) {
      const c = err && err.code || '';
      $('loginErr').textContent =
        /invalid-credential|wrong-password|user-not-found|invalid-email/.test(c) ? 'メールアドレスかパスワードが違います' :
        /too-many-requests/.test(c) ? '失敗が続いたので少し待ってからもう一度試してください' :
        /network/.test(c) ? 'ネットにつながっていません' : 'ログインできませんでした（' + c + '）';
    } finally { $('loginBtn').disabled = false; }
  });
  $('resetBtn').addEventListener('click', async () => {
    const email = $('email').value.trim();
    if (!email) { $('loginErr').textContent = '先にメールアドレスを入れてください'; return; }
    try { await auth.sendPasswordResetEmail(email); $('loginErr').textContent = 'パスワード再設定のメールを送りました'; }
    catch (err) { $('loginErr').textContent = 'メールを送れませんでした'; }
  });
  $('logoutBtn').addEventListener('click', () => auth.signOut());
}

boot();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
