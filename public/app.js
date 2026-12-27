// The web client. No framework: fetch the match once, then keep it current over a WebSocket.
const $ = (id) => document.getElementById(id);
const M = '/api/matches/demo';
// All text from people or AI goes through this before being put in the page.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let session = JSON.parse(localStorage.getItem('session') || 'null');
let match = null;
let lastSeq = 0;
let loaded = false;
let feed = []; // newest first
let picks = [];
let retry = 0;
let shown = null; // the score last drawn, to animate only what changed
const still = matchMedia('(prefers-reduced-motion: reduce)');

async function api(path, body) {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body && { 'content-type': 'application/json' }),
      ...(session && { authorization: `Bearer ${session.token}` }),
    },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && session) signOut();
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { status: res.status });
  return data;
}

// ---------- scoreboard, feed, scorecard ----------
const ballClass = (s) => (s === '4' ? 'f' : s === '6' ? 'x' : s === 'W' ? 'w' : '');
const chip = (s) => `<span class="b ${ballClass(s)}">${esc(s)}</span>`;
const symbol = (b) => (b.wicket ? 'W' : b.extra === 'wide' ? 'Wd' : b.extra === 'noball' ? 'Nb' : String(b.runs));
const overs = (legal) => `${Math.floor(legal / 6)}.${legal % 6}`;

function renderBoard() {
  const [first, second] = match.innings;
  const now = second ?? first;
  const s = match.score;
  const need = s.target ? s.target - now.runs : 0;
  const line = match.result
    ? esc(match.result)
    : s.target ? `${esc(now.team)} need ${need} from ${s.ballsLeft} balls` : `${esc(now.team)} are batting first`;
  const rate = `Run rate ${s.runRate}${s.target && !match.result && s.ballsLeft ? `, required ${((need * 6) / s.ballsLeft).toFixed(2)}` : ''}`;
  const big = `<div style="text-align:right"><span class="soft">${esc(now.team)}, batting</span><span class="num">${now.runs}/${now.wickets}</span><span class="soft">${overs(now.legal)} overs</span></div>`;
  const small = second
    ? `<div><span class="soft">${esc(first.team)}</span><span class="mid">${first.runs}/${first.wickets}</span><span class="soft">${overs(first.legal)} overs</span></div>`
    : '<div><span class="soft">First innings</span></div>';
  const top = Math.max(12, ...now.overs.filter(Boolean).map((o) => o.runs));
  const bars = Array.from({ length: 20 }, (_, i) => {
    const o = now.overs[i];
    const current = i === now.overs.length - 1;
    return `<i class="${current ? 'now' : ''} ${o?.wickets ? 'w' : ''}" style="height:${o ? (o.runs / top) * 100 : 0}%"></i>`;
  }).join('');
  $('board').innerHTML = `<div class="row">${small}${big}</div><p class="need">${line}</p><p class="soft">${rate}</p>
    <div class="sky" role="img" aria-label="Runs in each over. A dot marks a wicket.">${bars}</div>`;

  animateScore(now);

  const over = now.overs.at(-1);
  $('thisover').innerHTML = over ? `<b>Over ${over.over}</b>${over.balls.map(chip).join('')}` : '<span class="dim">The first ball is coming.</span>';
}

function animateScore(now) {
  const next = { key: `${match.game}-${match.innings.length}`, total: `${now.runs}/${now.wickets}`, over: now.overs.length, runs: now.overs.at(-1)?.runs ?? 0 };
  const before = shown;
  shown = next;
  if (!before || before.key !== next.key || still.matches) return;
  const ease = 'cubic-bezier(.23,1,.32,1)';
  if (before.total !== next.total) {
    $('board').querySelector('.num').animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: ease });
  }
  const bar = $('board').querySelector('.sky i.now');
  if (bar && next.runs > (before.over === next.over ? before.runs : 0)) {
    const from = before.over === next.over ? before.runs / next.runs : 0;
    bar.style.transformOrigin = 'bottom';
    bar.animate([{ transform: `scaleY(${from})` }, { transform: 'scaleY(1)' }], { duration: 280, easing: ease });
  }
}

// Fours, sixes and wickets take over the scoreboard for a moment.
function celebrate(b) {
  const [word, kind] = b.wicket ? ['WICKET', 'out'] : b.runs === 6 ? ['SIX', 'six'] : b.runs === 4 ? ['FOUR', 'four'] : [];
  if (!word) return;
  const el = $('flash');
  el.textContent = word;
  el.className = `flash ${kind}`;
  const from = still.matches ? 'none' : 'translateX(-32px)';
  el.animate([
    { opacity: 0, transform: from },
    { opacity: 1, transform: 'none', offset: 0.18 },
    { opacity: 1, transform: 'none', offset: 0.8 },
    { opacity: 0, transform: 'none' },
  ], { duration: 1200, easing: 'cubic-bezier(.23,1,.32,1)' });
}

function ballItem(b, fresh) {
  return `<li data-seq="${b.seq}" class="${fresh ? 'new' : ''} ${fresh && (b.wicket || b.runs >= 4) ? 'big' : ''}"><b>${b.over - 1}.${b.ball}</b>${chip(symbol(b))}<p>${esc(b.commentary || `${b.batter} facing ${b.bowler}`)}</p></li>`;
}

function renderFeed() {
  $('feed').innerHTML = feed.length
    ? feed.map((x) => (x.note ? `<li class="note">${esc(x.note)}</li>` : ballItem(x))).join('')
    : '<li class="note">No balls yet.</li>';
}

function renderCard() {
  const rows = (inn) => Object.entries(inn.batters).map(([name, s]) =>
    `<tr><td><b>${esc(name)}</b><br><span class="dim">${esc(s.out || 'not out')}</span></td><td><b>${s.runs}</b></td><td>${s.balls}</td><td>${s.fours}</td><td>${s.sixes}</td></tr>`).join('');
  const bowlers = (inn) => Object.entries(inn.bowlers).map(([name, s]) =>
    `<tr><td>${esc(name)}</td><td>${overs(s.balls)}</td><td>${s.runs}</td><td>${s.wickets}</td></tr>`).join('');
  const summaries = (match.summaries || []).map((s) =>
    `<div class="pad" style="background:var(--chip)"><h3>${esc(s.team)} innings</h3><p>${esc(s.text)}</p><p class="dim">${s.highlights.map(esc).join(' ')}</p></div>`).join('');
  $('card').innerHTML = summaries + [...match.innings].reverse().map((inn) => `<div class="pad">
    <h2>${esc(inn.team)} ${inn.runs}/${inn.wickets} <span class="dim">(${overs(inn.legal)} overs, ${inn.extras} extras)</span></h2>
    <table><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th></tr>${rows(inn)}</table>
    <table><tr><th>Bowler</th><th>O</th><th>R</th><th>W</th></tr>${bowlers(inn)}</table></div>`).join('');
}

async function loadMatch() {
  match = await api(M);
  // Set the starting point once. Later, only balls from the socket may move it, or a reconnect would skip some.
  if (!loaded) {
    feed = match.recent.slice().reverse();
    lastSeq = match.lastSeq;
    loaded = true;
  }
  renderBoard();
  renderFeed();
  renderCard();
  renderCall();
}

// Many balls can arrive at once (a replay), so refresh the totals at most once per moment.
let pending;
const refresh = () => (pending ??= setTimeout(() => { pending = null; loadMatch().catch(() => {}); }, 120));

// ---------- live connection ----------
function connect() {
  const since = lastSeq;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?matchId=demo&since=${since}`);
  let replayed = 0;
  const openedAt = Date.now();
  ws.onopen = () => {
    retry = 0;
    $('conn').textContent = 'Live';
    $('conn').className = 'on';
  };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'ball') {
      if (msg.seq <= lastSeq) return; // never show a ball twice
      lastSeq = msg.seq;
      if (msg.at < openedAt) replayed += 1;
      else celebrate(msg);
      feed.unshift(msg);
      feed = feed.slice(0, 60);
      $('feed').querySelector('.note:only-child')?.remove();
      $('feed').insertAdjacentHTML('afterbegin', ballItem(msg, true));
      if (msg.wicket || msg.runs >= 4) $('announce').textContent = `${symbol(msg) === 'W' ? 'Wicket' : msg.runs}. ${msg.score.team} ${msg.score.runs} for ${msg.score.wickets}.`;
      refresh();
    } else if (msg.type === 'commentary') {
      const ball = feed.find((b) => b.seq === msg.seq);
      if (ball) ball.commentary = msg.text;
      const p = $('feed').querySelector(`[data-seq="${msg.seq}"] p`);
      if (p) {
        p.textContent = msg.text;
        if (!still.matches) p.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 220 });
      }
    } else if (msg.type === 'chat') addMessage(msg, true);
    else if (msg.type === 'over') { loadPicks(); loadRanks(); }
    else if (msg.type === 'summary') refresh();
  };
  ws.onclose = () => {
    $('conn').textContent = 'Reconnecting';
    $('conn').className = '';
    setTimeout(connect, Math.min(5000, 500 * 2 ** retry++));
  };
  if (since && retry) {
    setTimeout(() => {
      if (!replayed) return;
      feed.splice(replayed, 0, { note: `Back online. ${replayed} missed ${replayed === 1 ? 'ball' : 'balls'} added above this line.` });
      renderFeed();
    }, 800);
  }
}

// ---------- predictions and ranks ----------
function renderCall() {
  const open = match.openOver;
  const mine = picks.find((p) => p.game === open.game && p.innings === open.innings && p.over === open.over);
  $('calltitle').textContent = `Call over ${open.over}${match.innings.length !== open.innings ? (open.innings === 2 ? ', second innings' : ', next match') : ''}`;
  for (const b of $('buckets').children) {
    b.setAttribute('aria-pressed', String(mine?.bucket === b.dataset.b));
    b.disabled = Boolean(mine);
  }
  const key = `${open.game}-${open.innings}-${open.over}`;
  if ($('callmsg').dataset.key !== key || mine) {
    $('callmsg').dataset.key = key;
    $('callmsg').textContent = mine ? `You picked ${mine.bucket} runs. Locked in.` : 'Pick before the over starts.';
  }
}

async function loadPicks() {
  if (!session) picks = [];
  else picks = (await api(`${M}/predictions/mine`).catch(() => ({ predictions: picks }))).predictions;
  $('mine').innerHTML = picks.length
    ? `<h2 class="pad">Your last picks</h2><ol class="ranks">${picks.map((p) => `<li><span>Over ${p.over}, innings ${p.innings}: ${esc(p.bucket)}</span><span>${p.points === null ? 'waiting' : `${p.points} points`}</span></li>`).join('')}</ol>`
    : '';
  if (match) renderCall();
}

async function loadRanks() {
  if ($('ranks').hidden) return;
  try {
    const { leaderboard } = await api(`${M}/leaderboard`);
    $('board-list').innerHTML = leaderboard.length
      ? leaderboard.map((r) => `<li class="${r.userId === session?.user.id ? 'me' : ''}"><span>${r.rank}. ${esc(r.name)}</span><span>${r.points} points</span></li>`).join('')
      : '<li>No predictions yet. Call the next over to get on the board.</li>';
  } catch (e) {
    $('board-list').innerHTML = `<li>${esc(e.message)}</li>`;
  }
}

$('buckets').addEventListener('click', async (e) => {
  const button = e.target.closest('button');
  if (!button || !match) return;
  if (!session) return openAuth();
  const { innings, over } = match.openOver;
  try {
    await api(`${M}/predictions`, { innings, over, bucket: button.dataset.b });
    await loadPicks();
  } catch (err) {
    $('callmsg').textContent = err.message;
  }
});

// ---------- chat and ask ----------
function bubble(list, name, text, mine, fresh = true) {
  const near = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  list.insertAdjacentHTML('beforeend', `<li class="bubble ${mine ? 'me' : ''} ${fresh ? 'new' : ''}">${name ? `<b>${esc(name)}</b>` : ''}${esc(text)}</li>`);
  if (near || mine) list.scrollTop = list.scrollHeight;
  return list.lastElementChild;
}

const seen = new Set();
function addMessage(m, fresh) {
  if (seen.has(m.id)) return;
  seen.add(m.id);
  $('messages').querySelector('.empty')?.remove();
  bubble($('messages'), m.name, m.text, m.userId === session?.user.id, Boolean(fresh));
}

async function loadChat() {
  try {
    const { messages } = await api(`${M}/chat`);
    seen.clear();
    $('messages').innerHTML = messages.length ? '' : '<li class="bubble empty">No messages yet. Say something about the match.</li>';
    messages.forEach((m) => addMessage(m));
    $('messages').scrollTop = $('messages').scrollHeight;
  } catch (e) {
    $('chatmsg').textContent = e.message;
  }
}

$('chatform').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('chattext').value.trim();
  if (!text) return;
  if (!session) return openAuth();
  $('chatmsg').textContent = '';
  try {
    const { message } = await api(`${M}/chat`, { text });
    $('chattext').value = '';
    addMessage(message, true);
  } catch (err) {
    $('chatmsg').textContent = err.message; // the text stays in the box to edit
  }
});

async function ask(question) {
  if (!session) return openAuth();
  bubble($('answers'), '', question, true);
  const waiting = bubble($('answers'), '', 'Checking the match…');
  try {
    waiting.textContent = (await api(`${M}/ask`, { question })).answer;
  } catch (e) {
    waiting.textContent = e.message;
  }
  $('answers').scrollTop = $('answers').scrollHeight;
  return waiting.textContent;
}

$('askform').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('asktext').value.trim();
  if (!q) return;
  if (session) $('asktext').value = '';
  ask(q);
});

// Voice question (bonus): speech to text in the browser, answer read aloud.
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Speech) {
  $('mic').hidden = false;
  $('mic').addEventListener('click', () => {
    if (!session) return openAuth();
    const listener = new Speech();
    listener.lang = 'en-IN';
    $('mic').textContent = 'Listening';
    listener.onresult = async (e) => {
      const answer = await ask(e.results[0][0].transcript);
      if (answer) speechSynthesis.speak(new SpeechSynthesisUtterance(answer));
    };
    listener.onerror = () => bubble($('answers'), '', 'I couldn’t hear that. Check the microphone permission, or type the question.');
    listener.onend = () => ($('mic').textContent = 'Speak');
    listener.start();
  });
}

// ---------- tabs and layout ----------
// Phones show one section at a time. Wider screens keep Live (and on desktop the Scorecard)
// always on screen, and the tabs switch only the side column.
const tabs = [...document.querySelectorAll('[role=tab]')];
const panel = (t) => $(t.getAttribute('aria-controls'));
const wide = matchMedia('(min-width: 1080px) and (min-height: 560px)');
const mid = matchMedia('(min-width: 720px) and (min-height: 560px)');
const PINNED = { phone: [], mid: ['t-live'], wide: ['t-live', 't-card'] };
let layout = 'phone';
let selected = tabs[0];
let chosen = tabs[0]; // what the person picked, remembered across layout changes

function show(tab, animate) {
  const pinned = PINNED[layout];
  selected = pinned.includes(tab.id) ? tabs.find((t) => t.id === 't-chat') : tab;
  for (const t of tabs) {
    const fixed = pinned.includes(t.id);
    const on = t === selected;
    t.hidden = fixed;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    const p = panel(t);
    p.hidden = !fixed && !on;
    p.setAttribute('role', fixed ? 'region' : 'tabpanel');
    p.classList.toggle('enter', Boolean(animate) && on);
  }
  if (selected.id === 't-ranks') { loadRanks(); loadPicks(); }
  if (selected.id === 't-chat') $('messages').scrollTop = $('messages').scrollHeight;
}
function applyLayout() {
  layout = wide.matches ? 'wide' : mid.matches ? 'mid' : 'phone';
  document.documentElement.dataset.layout = layout;
  show(chosen);
}
tabs.forEach((t) => {
  // e.detail is 0 for keyboard activation, which should not animate.
  t.addEventListener('click', (e) => show((chosen = t), e.detail > 0));
  t.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const open = tabs.filter((x) => !x.hidden);
    const next = open[(open.indexOf(t) + step + open.length) % open.length];
    show((chosen = next));
    next.focus();
  });
});
wide.addEventListener('change', applyLayout);
mid.addEventListener('change', applyLayout);
applyLayout();

// ---------- account ----------
let creating = false;
function setAuthMode(signup) {
  creating = signup;
  $('authtitle').textContent = $('authsubmit').textContent = signup ? 'Create account' : 'Log in';
  $('authswitch').textContent = signup ? 'Already have an account? Log in' : 'New here? Create an account';
  $('namefield').hidden = !signup;
  $('namefield').querySelector('input').required = signup;
  $('autherror').textContent = '';
}
const openAuth = () => $('auth').showModal();
function renderAccount() {
  $('account').textContent = session ? 'Log out' : 'Log in';
  $('simulate').hidden = session?.user.role !== 'admin';
}
function signOut() {
  session = null;
  localStorage.removeItem('session');
  renderAccount();
  loadPicks();
}
$('account').addEventListener('click', () => (session ? signOut() : openAuth()));
$('authswitch').addEventListener('click', () => setAuthMode(!creating));
$('authclose').addEventListener('click', () => $('auth').close());
$('authx').addEventListener('click', () => $('auth').close());
$('authform').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('authsubmit').disabled = true;
  try {
    session = await api(`/api/auth/${creating ? 'signup' : 'login'}`, Object.fromEntries(new FormData(e.target)));
    localStorage.setItem('session', JSON.stringify(session));
    e.target.reset();
    $('auth').close();
    renderAccount();
    await loadPicks();
    await loadChat();
  } catch (err) {
    $('autherror').textContent = err.message;
  } finally {
    $('authsubmit').disabled = false;
  }
});

$('simulate').addEventListener('click', () => api(`${M}/simulate`, {}).catch((e) => ($('callmsg').textContent = e.message)));

// ---------- wicket alerts (bonus) ----------
$('alerts').addEventListener('click', async () => {
  const say = (t) => ($('alertmsg').textContent = t);
  if (!session) return openAuth();
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return say('This browser can’t show alerts. On iPhone, add the app to your home screen first.');
  try {
    if ((await Notification.requestPermission()) !== 'granted') return say('Alerts are blocked. Allow notifications in your browser settings.');
    const registration = await navigator.serviceWorker.ready;
    const { key } = await api('/api/push/key');
    const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
    await api('/api/push/subscribe', sub.toJSON());
    say('Wicket alerts are on for this device.');
  } catch (e) {
    say(`Could not turn alerts on: ${e.message}`);
  }
});

// ---------- start ----------
async function start() {
  renderAccount();
  try {
    await loadMatch();
  } catch {
    $('board').innerHTML = '<p>Could not load the match. Retrying…</p>';
    return setTimeout(start, 3000);
  }
  loadPicks();
  loadChat();
  connect();
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
addEventListener('online', () => match && loadMatch().catch(() => {}));
start();
