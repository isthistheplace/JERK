// JERK UI: screens, rendering and player actions.
(function () {
  'use strict';
  const E = window.JerkEngine;
  const Net = window.JerkNet;
  const $app = document.getElementById('app');

  const AVATARS = ['🦊', '🐻', '🐼', '🐸', '🐯', '🦁', '🐵', '🐧', '🦉', '🐙', '🦄', '🐲',
    '🐶', '🐱', '🐰', '🐨', '🦖', '🐢', '🦈', '🐝', '🤠', '👑', '🎩', '😎',
    '🤓', '👻', '🤖', '👽', '🎃', '🍕', '🌮', '🚀'];

  const BOT_NAMES = ['Robo Rita', 'Chip', 'Sprocket', 'Gizmo', 'Bolt', 'Pixel', 'Widget', 'Cog'];
  const BOT_LEVEL_INFO = {
    easy: { label: 'Easy', about: 'Bids loosely and sometimes plays a careless card.' },
    normal: { label: 'Normal', about: 'Judges its own hand and tries to take exactly its bid.' },
    hard: { label: 'Hard', about: 'Remembers the cards played and thinks ahead before each bid and card.' },
  };

  // ---------- identity (kept on this device) ----------
  const store = Net.mode === 'local' ? sessionStorage : localStorage; // local mode: one player per tab
  function myId() {
    let id = store.getItem('jerk:id');
    if (!id) { id = Math.random().toString(36).slice(2, 10); store.setItem('jerk:id', id); }
    return id;
  }
  const ME = myId();
  const prefs = {
    get name() { return localStorage.getItem('jerk:name') || ''; },
    set name(v) { localStorage.setItem('jerk:name', v); },
    get avatar() { return localStorage.getItem('jerk:avatar') || AVATARS[Math.floor(Math.random() * AVATARS.length)]; },
    set avatar(v) { localStorage.setItem('jerk:avatar', v); },
    get lastCode() { return store.getItem('jerk:code') || ''; },
    set lastCode(v) { if (v) store.setItem('jerk:code', v); else store.removeItem('jerk:code'); },
  };
  let chosenAvatar = prefs.avatar;

  let session = null;
  let showScores = false;
  let lastDealKey = null;
  let shuffling = false;
  let busy = false;

  // ---------- helpers ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2800);
  }
  function cardHTML(c, extra, attrs) {
    if (!c) return '';
    const red = c.suit === 'H' || c.suit === 'D' ? ' red' : '';
    return `<div class="card${red} ${extra || ''}" ${attrs || ''}><span class="rank">${E.rankLabel(c.rank)}</span><span class="suit">${E.SUIT_SYMBOL[c.suit]}</span></div>`;
  }
  const who = (p) => `${esc(p.avatar || '🙂')} ${esc(p.name)}`;
  function setHash(code) { history.replaceState(null, '', code ? '#' + code : location.pathname + location.search); }
  async function act(fn) {
    if (busy) return;
    busy = true;
    try { await session.mutate(fn); } catch (e) { toast(e.message || String(e)); } finally { busy = false; render(); }
  }

  // ---------- Home ----------
  function renderHome(prefillCode) {
    const code = prefillCode || '';
    $app.innerHTML = `
      <div class="logo"><h1>JERK</h1><div class="suits">♠<span class="r">♥</span>♣<span class="r">♦</span></div></div>
      <div class="panel">
        <label for="name">Your name</label>
        <input id="name" type="text" maxlength="16" autocomplete="nickname" value="${esc(prefs.name)}" placeholder="e.g. Grandma">
        <label style="margin-top:12px">Pick your avatar</label>
        <div class="avatars">${AVATARS.map((a) => `<button class="av${a === chosenAvatar ? ' sel' : ''}" data-av="${a}">${a}</button>`).join('')}</div>
      </div>
      <div class="panel">
        <button id="create" class="block">Start a new game</button>
        <div class="or">or join a game</div>
        <div class="row">
          <input id="code" class="code" type="text" maxlength="4" placeholder="CODE" value="${esc(code)}" autocapitalize="characters">
          <button id="join" style="flex:0 0 auto">Join</button>
        </div>
        ${prefs.lastCode && !code ? `<div class="center" style="margin-top:10px"><button class="link" id="rejoin">Rejoin game ${esc(prefs.lastCode)}</button></div>` : ''}
      </div>
      <p class="mode-note">${Net.mode === 'local' ? 'Local test mode: games only sync between tabs in this browser.' : 'Everyone joins from their own phone with the game code.'}</p>`;
    const nameEl = document.getElementById('name');
    $app.querySelectorAll('.av').forEach((b) => b.onclick = () => {
      chosenAvatar = b.dataset.av; prefs.avatar = chosenAvatar;
      $app.querySelectorAll('.av').forEach((x) => x.classList.toggle('sel', x === b));
    });
    const needName = () => {
      const n = nameEl.value.trim();
      if (!n) { toast('Enter your name first'); nameEl.focus(); return null; }
      prefs.name = n; prefs.avatar = chosenAvatar; return n;
    };
    document.getElementById('create').onclick = async () => {
      const name = needName(); if (!name) return;
      try {
        const code = await Net.createGame({
          lobby: { hostId: ME, players: [{ id: ME, name, avatar: chosenAvatar }], rules: { mustFollowSuit: true } },
          game: null,
        });
        openGame(code);
      } catch (e) { toast('Could not create game: ' + (e.message || e)); }
    };
    const join = async (c) => {
      const name = needName(); if (!name) return;
      c = (c || '').trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(c)) { toast('Game codes are 4 letters'); return; }
      try {
        if (!(await Net.exists(c))) { toast('No game with code ' + c); return; }
        openGame(c);
      } catch (e) { toast('Could not join: ' + (e.message || e)); }
    };
    document.getElementById('join').onclick = () => join(document.getElementById('code').value);
    document.getElementById('code').onkeydown = (e) => { if (e.key === 'Enter') join(e.target.value); };
    const rj = document.getElementById('rejoin');
    if (rj) rj.onclick = () => join(prefs.lastCode);
  }

  async function openGame(code) {
    if (session) session.stop();
    session = new Net.Session(code);
    session.onChange(onState);
    try { await session.start(); } catch (e) { toast(e.message); session = null; prefs.lastCode = ''; setHash(''); renderHome(); return; }
    prefs.lastCode = code;
    setHash(code);
    // Join the lobby (or update name/avatar) if the game hasn't started.
    const s = session.state;
    const inLobby = s.lobby.players.some((p) => p.id === ME);
    const inGame = s.game && s.game.players.some((p) => p.id === ME);
    if (!s.game && (!inLobby || needsProfileUpdate(s))) {
      await act((st) => {
        if (st.game) return;
        const me = st.lobby.players.find((p) => p.id === ME);
        if (me) { me.name = prefs.name; me.avatar = prefs.avatar; }
        else {
          if (st.lobby.players.length >= 52) throw new Error('This game is full (52 players)');
          st.lobby.players.push({ id: ME, name: prefs.name, avatar: prefs.avatar });
        }
      });
    } else if (s.game && !inGame) {
      toast('This game already started. You are watching.');
    }
    render();
  }
  function needsProfileUpdate(s) {
    const me = s.lobby.players.find((p) => p.id === ME);
    return me && prefs.name && (me.name !== prefs.name || me.avatar !== prefs.avatar);
  }
  function leave() {
    if (session) session.stop();
    session = null; prefs.lastCode = ''; setHash(''); lastDealKey = null; renderHome();
  }

  function onState(s) {
    // Trigger the shuffle animation whenever a new deal appears.
    if (s.game && s.game.round) {
      const key = s.game.id + ':' + s.game.roundIndex;
      if (lastDealKey !== null && key !== lastDealKey) startShuffle(s);
      else if (lastDealKey === null && s.game.phase === 'bidding' && s.game.round.bidsPlaced === 0) startShuffle(s);
      lastDealKey = key;
    }
    const g = s.game;
    if (g && (g.phase === 'bidding' || g.phase === 'playing')) {
      const mine = g.players[g.round.turn] && g.players[g.round.turn].id === ME;
      document.title = mine ? '● Your turn · JERK' : 'JERK';
      if (mine && !onState.wasMine && navigator.vibrate) navigator.vibrate(120);
      onState.wasMine = mine;
    } else document.title = 'JERK';
    render();
    scheduleBot(s);
  }

  // ---------- Bot players ----------
  // The host's phone makes the bots' moves after a short pause. If the host's
  // phone is asleep or closed, any other phone at the table steps in.
  function scheduleBot(s) {
    clearTimeout(scheduleBot.t);
    const g = s.game;
    if (!g || (g.phase !== 'bidding' && g.phase !== 'playing')) return;
    const r = g.round;
    const p = g.players[r.turn];
    if (!p || !p.bot) return;
    const step = [g.id, g.roundIndex, g.phase, r.turn, r.bidsPlaced, r.trick.length, r.hands[r.turn].length].join(':');
    let wait = g.phase === 'bidding' ? 1100 : 1300;
    if (g.phase === 'bidding' && r.bidsPlaced === 0) wait += 2300; // let the shuffle finish
    if (g.phase === 'playing' && r.trick.length === 0 && r.lastTrick) wait += 900; // time to see the last trick
    if (s.lobby.hostId !== ME) wait += 6000 + Math.random() * 2000;
    scheduleBot.t = setTimeout(() => botMove(step), wait);
  }
  async function botMove(step) {
    if (!session || !session.state) return;
    try {
      await session.mutate((st) => {
        const g = st.game;
        const r = g && g.round;
        // Someone else already moved for this bot: change nothing.
        if (!g || [g.id, g.roundIndex, g.phase, r.turn, r.bidsPlaced, r.trick.length, r.hands[r.turn].length].join(':') !== step) {
          throw new Error('stale');
        }
        if (g.phase === 'bidding') E.placeBid(g, E.botBid(g, g.botLevel));
        else E.playCard(g, E.botPlay(g, g.botLevel));
      });
    } catch (e) { /* stale or a sync error; the next state change reschedules */ }
    render();
    if (session && session.state) scheduleBot(session.state);
  }

  // ---------- Shuffle animation ----------
  function startShuffle(s) {
    shuffling = true;
    const g = s.game;
    const dealer = g.players[g.dealer];
    let el = document.getElementById('shuffle');
    if (el) el.remove();
    el = document.createElement('div');
    el.id = 'shuffle';
    el.className = 'shuffle';
    let cards = '';
    for (let i = 0; i < 12; i++) cards += `<div class="back" style="--i:${i}"></div>`;
    el.innerHTML = `<div class="deck">${cards}</div>
      <div class="shuffle-text">${who(dealer)} is shuffling…<br><small>Round ${g.roundIndex + 1}: ${g.round.cards} card${g.round.cards > 1 ? 's' : ''} each</small></div>`;
    document.body.appendChild(el);
    el.onclick = endShuffle;
    clearTimeout(startShuffle.t);
    startShuffle.t = setTimeout(endShuffle, 2300);
  }
  function endShuffle() {
    const el = document.getElementById('shuffle');
    if (el) el.remove();
    if (shuffling) { shuffling = false; render(true); }
  }

  // ---------- Render ----------
  function render(dealIn) {
    if (!session || !session.state) return;
    const s = session.state;
    if (!s.game) renderLobby(s);
    else renderGame(s, dealIn === true);
  }

  function renderLobby(s) {
    const L = s.lobby;
    const isHost = L.hostId === ME;
    const n = L.players.length;
    const sched = n >= 2 ? E.roundSchedule(n, L.rules) : [];
    const full = E.fullRoundCount(Math.max(2, n), L.rules);
    const wantRounds = +(L.rules.rounds || 0);
    const roundsValue = wantRounds >= 1 && wantRounds < full ? wantRounds : 0;
    const peakFor = (k) => Math.ceil(k / 2);
    const roundOptions = [`<option value="0" ${roundsValue === 0 ? 'selected' : ''}>Full game (${full} rounds)</option>`];
    for (let k = 1; k < full; k++) {
      roundOptions.push(`<option value="${k}" ${roundsValue === k ? 'selected' : ''}>${k} round${k > 1 ? 's' : ''} (up to ${peakFor(k)} card${peakFor(k) > 1 ? 's' : ''})</option>`);
    }
    const botLevel = BOT_LEVEL_INFO[L.botLevel] ? L.botLevel : 'normal';
    const hasBots = L.players.some((p) => p.bot);
    $app.innerHTML = `
      <div class="topbar"><span class="title">JERK</span><button class="secondary small" id="leave">Leave</button></div>
      <div class="panel center">
        <div class="hint">Game code</div>
        <div class="bigcode">${esc(session.code)}</div>
        <div class="hint">Others go to this site and join with this code.</div>
        <button class="secondary small" id="share" style="margin-top:8px">Share invite link</button>
      </div>
      <div class="panel">
        <h3>Players (${n})</h3>
        <p class="hint">Seats go in this order around the table.${isHost ? ' Use the arrows to match where people sit. Bots bid and play on their own.' : ''}</p>
        <ol class="seats">${L.players.map((p, i) => `
          <li><span class="name">${who(p)}${p.id === L.hostId ? '<span class="tag gold">host</span>' : ''}${p.id === ME ? '<span class="tag">you</span>' : ''}${p.bot ? '<span class="tag">bot</span>' : ''}</span>
          ${isHost ? `<button class="secondary small" data-up="${i}" ${i === 0 ? 'disabled' : ''}>▲</button>
            <button class="secondary small" data-down="${i}" ${i === n - 1 ? 'disabled' : ''}>▼</button>
            ${p.id !== ME ? `<button class="secondary small" data-kick="${i}">✕</button>` : ''}` : ''}</li>`).join('')}
        </ol>
        ${isHost ? `<button class="secondary small" id="addbot" ${n >= 52 ? 'disabled' : ''}>🤖 Add a bot player</button>` : ''}
      </div>
      <div class="panel">
        <h3>Rules</h3>
        <label class="check"><input type="checkbox" id="follow" ${L.rules.mustFollowSuit ? 'checked' : ''} ${isHost ? '' : 'disabled'}> Must follow suit</label>
        <div class="setting">
          <label for="rounds">Number of rounds</label>
          <select id="rounds" ${isHost ? '' : 'disabled'}>${roundOptions.join('')}</select>
          ${n >= 2 ? `<p class="hint">${n} players: ${sched.length} round${sched.length > 1 ? 's' : ''}, going up to ${Math.max(...sched)} card${Math.max(...sched) > 1 ? 's' : ''} and back down.</p>` : ''}
        </div>
        <div class="setting">
          <label for="botlevel">Bot difficulty</label>
          <select id="botlevel" ${isHost ? '' : 'disabled'}>${E.BOT_LEVELS.map((lv) => `<option value="${lv}" ${lv === botLevel ? 'selected' : ''}>${BOT_LEVEL_INFO[lv].label}</option>`).join('')}</select>
          <p class="hint">${BOT_LEVEL_INFO[botLevel].about}${hasBots ? '' : ' Applies to any bots you add.'}</p>
        </div>
      </div>
      ${isHost ? `<button class="block" id="start" ${n < 2 ? 'disabled' : ''}>Deal the first hand</button>
        ${n < 2 ? '<p class="hint center">Waiting for at least 2 players…</p>' : ''}`
        : '<p class="center hint">Waiting for the host to start…</p>'}`;
    document.getElementById('leave').onclick = leave;
    document.getElementById('share').onclick = async () => {
      const url = location.origin + location.pathname + '#' + session.code;
      try {
        if (navigator.share) await navigator.share({ title: 'Play JERK', text: 'Join my JERK game, code ' + session.code, url });
        else { await navigator.clipboard.writeText(url); toast('Link copied'); }
      } catch (e) { /* cancelled */ }
    };
    if (!isHost) return;
    const move = (i, j) => act((st) => { const p = st.lobby.players; [p[i], p[j]] = [p[j], p[i]]; });
    $app.querySelectorAll('[data-up]').forEach((b) => b.onclick = () => move(+b.dataset.up, +b.dataset.up - 1));
    $app.querySelectorAll('[data-down]').forEach((b) => b.onclick = () => move(+b.dataset.down, +b.dataset.down + 1));
    $app.querySelectorAll('[data-kick]').forEach((b) => b.onclick = () => act((st) => { st.lobby.players.splice(+b.dataset.kick, 1); }));
    document.getElementById('addbot').onclick = () => act((st) => {
      if (st.game) return;
      const ps = st.lobby.players;
      if (ps.length >= 52) throw new Error('This game is full (52 players)');
      const used = new Set(ps.map((p) => p.name));
      const name = BOT_NAMES.find((nm) => !used.has(nm)) || 'Bot ' + (ps.filter((p) => p.bot).length + 1);
      ps.push({ id: 'bot-' + Math.random().toString(36).slice(2, 8), name, avatar: '🤖', bot: true });
    });
    document.getElementById('follow').onchange = (e) => act((st) => { st.lobby.rules.mustFollowSuit = e.target.checked; });
    document.getElementById('rounds').onchange = (e) => act((st) => { if (!st.game) st.lobby.rules.rounds = +e.target.value; });
    document.getElementById('botlevel').onchange = (e) => act((st) => {
      if (!st.game && E.BOT_LEVELS.includes(e.target.value)) st.lobby.botLevel = e.target.value;
    });
    const start = document.getElementById('start');
    if (start) start.onclick = () => act((st) => {
      if (st.game) return;
      const ps = st.lobby.players;
      const g = E.newGame(ps.map((p) => p.name), st.lobby.rules);
      g.players = ps.map((p) => (p.bot ? { id: p.id, name: p.name, avatar: p.avatar, bot: true } : { id: p.id, name: p.name, avatar: p.avatar }));
      g.id = Math.random().toString(36).slice(2, 8);
      g.botLevel = E.BOT_LEVELS.includes(st.lobby.botLevel) ? st.lobby.botLevel : 'normal';
      E.startRound(g);
      st.game = g;
    });
  }

  function renderGame(s, dealIn) {
    const g = s.game;
    const r = g.round;
    const n = g.players.length;
    const meIdx = g.players.findIndex((p) => p.id === ME);
    const isHost = s.lobby.hostId === ME;
    const turnP = g.players[r.turn];
    const myTurn = r.turn === meIdx && (g.phase === 'bidding' || g.phase === 'playing');
    const totalBid = r.bids.reduce((a, b) => a + (b || 0), 0);
    const roundOver = g.phase === 'roundEnd' || g.phase === 'gameOver';

    // Status line
    let status = '';
    if (shuffling) status = 'Shuffling…';
    else if (g.phase === 'bidding') status = myTurn ? 'Your bid!' : `${who(turnP)} is bidding…`;
    else if (g.phase === 'playing') status = myTurn ? 'Your turn, play a card' : `${who(turnP)} is playing…`;
    else if (g.phase === 'roundEnd') status = 'Round over';
    else status = 'Game over';

    // Players table: seat order starting left of the dealer
    const order = [];
    for (let k = 1; k <= n; k++) order.push((g.dealer + k) % n);
    const rows = order.map((i) => {
      const p = g.players[i];
      const bid = r.bids[i];
      const took = r.tricks[i];
      const cls = [i === r.turn && !roundOver ? 'turn' : '', i === meIdx ? 'me' : ''].join(' ');
      let tookCls = '';
      if (bid !== null) tookCls = took === bid ? 'made' : took > bid ? 'over' : '';
      return `<tr class="${cls}"><td>${who(p)}${i === g.dealer ? '<span class="tag">dealer</span>' : ''}</td>
        <td>${bid === null ? '–' : bid}</td><td class="${tookCls}">${took}</td><td><b>${g.scores[i]}</b></td></tr>`;
    }).join('');

    // Trick area
    let tableHTML = '';
    let tableCls = '';
    if (r.trick.length) {
      tableHTML = r.trick.map((t) => `<div class="play"><div class="who">${who(g.players[t.player])}</div>${cardHTML(t.card)}</div>`).join('');
    } else if (r.lastTrick) {
      tableCls = 'done';
      const w = r.lastTrick.winner;
      tableHTML = `<div style="width:100%" class="center hint">${who(g.players[w])} took the trick</div>` +
        r.lastTrick.plays.map((t) => `<div class="play${t.player === w ? ' win' : ''}"><div class="who">${who(g.players[t.player])}</div>${cardHTML(t.card)}</div>`).join('');
    } else if (g.phase === 'bidding') {
      tableHTML = `<div class="empty">Bids so far: <b>${totalBid}</b> for <b>${r.cards}</b> trick${r.cards > 1 ? 's' : ''}</div>`;
    } else if (g.phase === 'playing') {
      tableHTML = `<div class="empty">${who(turnP)} leads. Bids total ${totalBid} for ${r.cards}.</div>`;
    }

    // My hand
    let handHTML = '';
    if (meIdx >= 0 && !shuffling) {
      const hand = r.hands[meIdx];
      const legal = myTurn && g.phase === 'playing' ? E.legalPlays(g) : [];
      const isLegal = (c) => legal.some((x) => x.suit === c.suit && x.rank === c.rank);
      handHTML = `<div class="hand ${myTurn && g.phase === 'playing' ? 'active' : ''}">` +
        hand.map((c, k) => cardHTML(c,
          [myTurn && g.phase === 'playing' ? (isLegal(c) ? 'legal' : 'illegal') : '', r.trump && c.suit === r.trump ? 'trumpcard' : '', dealIn ? 'dealt' : ''].join(' '),
          `data-card="${E.cardId(c)}" style="--k:${k}"`)).join('') +
        (hand.length === 0 && !roundOver ? '<div class="hint">No cards left</div>' : '') + '</div>';
    } else if (meIdx < 0) handHTML = '<p class="hint center">You are watching this game.</p>';

    // Bid buttons
    let bidHTML = '';
    if (myTurn && g.phase === 'bidding' && !shuffling) {
      const legal = E.legalBids(g);
      const btns = [];
      for (let b = 0; b <= r.cards; b++) btns.push(`<button data-bid="${b}" ${legal.includes(b) ? '' : 'disabled'}>${b}</button>`);
      bidHTML = `<div class="panel"><h3>How many tricks will you take?</h3><div class="hint">Bids so far total ${totalBid} of ${r.cards}.</div><div class="bids">${btns.join('')}</div></div>`;
    }

    // Round summary
    let summaryHTML = '';
    if (roundOver) {
      const h = g.history[g.history.length - 1];
      summaryHTML = `<div class="panel"><h3>Round ${g.roundIndex + 1} results</h3>
        <table class="summary"><tr><th>Player</th><th>Bid</th><th>Took</th><th>Points</th><th>Total</th></tr>
        ${order.map((i) => `<tr><td>${who(g.players[i])}</td><td>${h.bids[i]}</td><td>${h.tricks[i]}</td>
          <td class="${h.points[i] ? 'pts-pos' : 'pts-zero'}">${h.points[i] ? '+' + h.points[i] : '0'}</td><td><b>${g.scores[i]}</b></td></tr>`).join('')}
        </table>`;
      if (g.phase === 'roundEnd') {
        const nextDealer = g.players[(g.dealer + 1) % n];
        summaryHTML += `<button class="block" id="next" style="margin-top:12px">Deal round ${g.roundIndex + 2} (${who(nextDealer)} deals)</button>`;
      } else {
        const top = E.leaders(g).map((i) => who(g.players[i])).join(' & ');
        summaryHTML += `<div class="winner">🏆 ${top} win${E.leaders(g).length > 1 ? '' : 's'}!</div>
          ${isHost ? '<button class="block" id="again">Play again with the same players</button>' : '<p class="hint center">The host can start a new game.</p>'}`;
      }
      summaryHTML += '</div>';
    }

    const trumpBox = r.upCard
      ? `<div class="trump">${cardHTML(r.upCard, 'lg')}Trump: ${E.SUIT_NAME[r.trump]}</div>`
      : '<div class="trump"><div class="card lg" style="color:#888"><span class="rank">∅</span></div>No trump</div>';

    $app.innerHTML = `
      <div class="topbar"><span class="title">JERK · ${esc(session.code)}</span>
        <span class="actions"><button class="secondary small" id="scores">Scoreboard</button><button class="secondary small" id="leave">Leave</button></span></div>
      <div class="panel info">
        <div class="meta"><div class="big">Round ${g.roundIndex + 1} of ${g.schedule.length}</div>
          <div class="hint">${r.cards} card${r.cards > 1 ? 's' : ''} each · ${who(g.players[g.dealer])} dealt</div>
          <div class="hint">Bids: ${totalBid} of ${r.cards}</div>
          ${g.players.some((p) => p.bot) ? `<div class="hint">🤖 ${(BOT_LEVEL_INFO[g.botLevel] || BOT_LEVEL_INFO.normal).label} bots</div>` : ''}</div>
        ${trumpBox}
      </div>
      <div class="status ${myTurn ? 'mine' : ''}">${status}</div>
      <div class="table ${tableCls}">${tableHTML}</div>
      ${bidHTML}
      ${summaryHTML}
      ${handHTML}
      <div class="panel players-wrap"><table class="players">
        <tr><th>Player</th><th>Bid</th><th>Took</th><th>Score</th></tr>${rows}</table></div>
      ${showScores ? scoreboardHTML(g) : ''}`;

    document.getElementById('leave').onclick = () => { if (confirmLeave()) leave(); };
    document.getElementById('scores').onclick = () => { showScores = true; render(); };
    const close = document.getElementById('closeScores');
    if (close) close.onclick = () => { showScores = false; render(); };
    $app.querySelectorAll('[data-bid]').forEach((b) => b.onclick = () => {
      const bid = +b.dataset.bid;
      act((st) => {
        if (st.game.phase !== 'bidding' || st.game.round.turn !== meIdx) throw new Error('Not your turn to bid');
        E.placeBid(st.game, bid);
      });
    });
    if (myTurn && g.phase === 'playing') {
      $app.querySelectorAll('.hand .card.legal').forEach((el) => el.onclick = () => {
        const card = r.hands[meIdx].find((c) => E.cardId(c) === el.dataset.card);
        act((st) => {
          if (st.game.phase !== 'playing' || st.game.round.turn !== meIdx) throw new Error('Not your turn');
          E.playCard(st.game, card);
        });
      });
    }
    const next = document.getElementById('next');
    if (next) next.onclick = () => act((st) => { if (st.game.phase === 'roundEnd') E.nextRound(st.game); });
    const again = document.getElementById('again');
    if (again) again.onclick = () => act((st) => { st.game = null; });
  }
  function confirmLeave() {
    // Avoid native dialogs where possible; a second tap within 3s confirms.
    if (confirmLeave.armed) { confirmLeave.armed = false; return true; }
    confirmLeave.armed = true; toast('Tap Leave again to leave the game');
    setTimeout(() => { confirmLeave.armed = false; }, 3000);
    return false;
  }

  function scoreboardHTML(g) {
    const ps = g.players;
    const head = `<tr><th>Round</th><th>Cards</th><th>Trump</th>${ps.map((p) => `<th>${who(p)}</th>`).join('')}</tr>`;
    const body = g.history.map((h, k) => `<tr><td>${k + 1}</td><td>${h.cards}</td><td>${h.trump ? E.SUIT_SYMBOL[h.trump] : '–'}</td>${
      h.points.map((pt, i) => `<td class="${pt ? 'pts-pos' : 'pts-zero'}">${h.tricks[i]}/${h.bids[i]} ${pt ? '+' + pt : '0'}</td>`).join('')}</tr>`).join('');
    const foot = `<tr><td>Total</td><td></td><td></td>${g.scores.map((s) => `<td>${s}</td>`).join('')}</tr>`;
    return `<div class="modal"><div class="box">
      <div class="topbar"><h3 style="margin:0">Scoreboard</h3><button class="secondary small" id="closeScores">Close</button></div>
      <p class="hint" style="margin:0 0 8px">Each cell: tricks taken / bid, then points.</p>
      <div class="scroll"><table class="history"><thead>${head}</thead><tbody>${body || `<tr><td colspan="${ps.length + 3}">No rounds finished yet</td></tr>`}</tbody><tfoot>${foot}</tfoot></table></div>
    </div></div>`;
  }

  // ---------- boot ----------
  const hashCode = location.hash.replace('#', '').toUpperCase();
  if (/^[A-Z]{4}$/.test(hashCode) && prefs.name) {
    openGame(hashCode);
  } else if (!hashCode && prefs.lastCode && prefs.name) {
    openGame(prefs.lastCode);
  } else {
    renderHome(/^[A-Z]{4}$/.test(hashCode) ? hashCode : '');
  }
})();
