// JERK UI: screens, rendering and player actions.
(function () {
  'use strict';
  const E = window.JerkEngine;
  const Net = window.JerkNet;
  const Art = window.JerkArt;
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

  // ---------- identity ----------
  // Signing in is optional. Guests play with a name and emoji kept on this phone;
  // signed-in players get a saved profile (with photo) and statistics.
  const store = Net.mode === 'local' ? sessionStorage : localStorage; // local mode: one player per tab
  const AUTH_MODE = (window.JERK_CONFIG || {}).AUTH_MODE === 'code' ? 'code' : 'password';
  function deviceId() {
    let id = store.getItem('jerk:id');
    if (!id) { id = Math.random().toString(36).slice(2, 12); store.setItem('jerk:id', id); }
    return id;
  }
  function guestProfile() {
    let avatar = store.getItem('jerk:avatar');
    if (!avatar) { avatar = AVATARS[Math.floor(Math.random() * AVATARS.length)]; store.setItem('jerk:avatar', avatar); }
    return { id: deviceId(), name: store.getItem('jerk:name') || '', avatar, photo_url: null, guest: true };
  }
  let user = null;               // signed-in account {id, email}, or null for a guest
  let profile = guestProfile();  // {id, name, avatar, photo_url}
  let ME = profile.id;           // player id: account id, or this phone's id for a guest
  const prefs = {
    get lastCode() { return store.getItem('jerk:code') || ''; },
    set lastCode(v) { if (v) store.setItem('jerk:code', v); else store.removeItem('jerk:code'); },
  };
  // What this player looks like inside a game.
  const mePlayer = () => ({ id: ME, name: profile.name, avatar: profile.avatar, photo: profile.photo_url || null });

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
  // Tells the stylesheet which screen this is, and when it is your turn.
  function scene(name) { document.body.dataset.scene = name; }
  function cardHTML(c, extra, attrs) {
    if (!c) return '';
    const red = c.suit === 'H' || c.suit === 'D';
    const label = E.rankLabel(c.rank);
    const middle = 'JQK'.includes(label) ? Art.court(label, red ? '#b5402f' : '#35588a') : Art.suit(c.suit, 'big');
    return `<div class="card${red ? ' red' : ''} ${extra || ''}" role="img" aria-label="${label} of ${E.SUIT_NAME[c.suit]}" ${attrs || ''}><span class="idx"><span class="rank">${label}</span>${Art.suit(c.suit)}</span>${middle}</div>`;
  }
  // The shape of a game: one bar per round, as tall as the hand is big.
  // Finished rounds are coloured by whether player `i` made the bid.
  function climbHTML(schedule, now, history, i) {
    const top = Math.max(...schedule);
    return `<div class="climb" aria-hidden="true">${schedule.map((c, k) => {
      const h = history && history[k];
      const cls = k === now && !h ? 'now' : h ? (i >= 0 ? (h.points[i] ? 'hit' : 'miss') : 'past') : '';
      return `<i class="${cls}" style="height:${Math.round(18 + (82 * c) / top)}%"></i>`;
    }).join('')}</div>`;
  }
  const safeUrl = (u) => (typeof u === 'string' && /^(https:\/\/|data:image\/|blob:)/.test(u) ? u : null);
  // Profile picture: the uploaded photo if there is one, otherwise the emoji avatar.
  function pic(p, cls) {
    const url = safeUrl(p.photo || p.photo_url);
    return url ? `<img class="pic ${cls || ''}" src="${esc(url)}" alt="" loading="lazy">`
      : `<span class="pic emoji ${cls || ''}">${esc(p.avatar || '🙂')}</span>`;
  }
  const who = (p) => `${pic(p)}${esc(p.name)}`;
  function setHash(code) { history.replaceState(null, '', code ? '#' + code : location.pathname + location.search); }
  async function act(fn) {
    if (busy) return;
    busy = true;
    try { await session.mutate(fn); } catch (e) { toast(e.message || String(e)); } finally { busy = false; render(); }
  }

  // Crop a chosen photo to a square, shrink it to 256px and make it a JPEG.
  async function photoToJpeg(file) {
    let img;
    try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) {
      img = await new Promise((res, rej) => {
        const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That file is not a photo we can read'));
        i.src = URL.createObjectURL(file);
      });
    }
    const w = img.width, h = img.height, side = Math.min(w, h);
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    canvas.getContext('2d').drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
    return new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
  }

  // ---------- Sign in ----------
  const logoHTML = (withJack) => `<header class="logo${withJack ? ' hero' : ''}"><h1>JERK</h1>${withJack ? Art.jack() : ''}</header>`;
  function renderSignIn(code) {
    scene('home');
    let creating = false;
    let codeSentTo = null;
    const draw = () => {
      let body;
      if (AUTH_MODE === 'code' && codeSentTo) {
        body = `<p class="hint">We emailed a sign-in code to <b>${esc(codeSentTo)}</b>. Type it here, or tap the link in the email.</p>
          <label for="otp">Code</label>
          <input id="otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" class="code">
          <button class="block" id="go" style="margin-top:12px">Sign in</button>
          <div class="center"><button class="link" id="restart">Use a different email</button></div>`;
      } else {
        body = `<label for="email">Email</label>
          <input id="email" type="email" autocomplete="email" inputmode="email" placeholder="you@example.com">
          ${AUTH_MODE === 'password' ? `<label for="pw" style="margin-top:12px">Password</label>
          <input id="pw" type="password" autocomplete="${creating ? 'new-password' : 'current-password'}" placeholder="${creating ? 'At least 6 characters' : ''}">` : ''}
          <button class="block" id="go" style="margin-top:14px">${AUTH_MODE === 'code' ? 'Email me a sign-in code' : creating ? 'Create account' : 'Sign in'}</button>
          ${AUTH_MODE === 'password' ? `<div class="center" style="margin-top:8px"><button class="link" id="toggle">${creating ? 'I already have an account' : 'New here? Create an account'}</button></div>
          ${creating ? '' : '<div class="center"><button class="link" id="forgot">Forgot your password?</button></div>'}` : ''}`;
      }
      $app.innerHTML = `${logoHTML()}<div class="panel"><h3>${creating ? 'Create your account' : 'Sign in'}</h3>
        <p class="hint">Optional: an account saves your profile photo and your stats.</p>${body}</div>
        <div class="center"><button class="link" id="guest">Skip, play as a guest</button></div>
        <p class="mode-note">You stay signed in on this phone.</p>`;
      document.getElementById('guest').onclick = () => renderHome(code);
      const go = document.getElementById('go');
      const t = document.getElementById('toggle');
      if (t) t.onclick = () => { creating = !creating; draw(); };
      const fg = document.getElementById('forgot');
      if (fg) fg.onclick = () => renderForgot(code, document.getElementById('email').value.trim());
      const rs = document.getElementById('restart');
      if (rs) rs.onclick = () => { codeSentTo = null; draw(); };
      const submit = async () => {
        go.disabled = true;
        try {
          let u;
          if (AUTH_MODE === 'code' && codeSentTo) {
            u = await Net.auth.verifyCode(codeSentTo, document.getElementById('otp').value.trim());
          } else {
            const email = document.getElementById('email').value.trim().toLowerCase();
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a valid email');
            if (AUTH_MODE === 'code') { await Net.auth.sendCode(email); codeSentTo = email; draw(); return; }
            const pw = document.getElementById('pw').value;
            if (creating && pw.length < 6) throw new Error('Use at least 6 characters for the password');
            u = creating ? await Net.auth.signUp(email, pw) : await Net.auth.signIn(email, pw);
          }
          await signedIn(u, code);
        } catch (e) {
          let m = e.message || String(e);
          if (/invalid login/i.test(m)) m = 'Wrong email or password' + (creating ? '' : '. New here? Create an account.');
          if (/already registered/i.test(m)) m = 'That email already has an account. Sign in instead.';
          toast(m); go.disabled = false;
        }
      };
      go.onclick = submit;
      $app.querySelectorAll('input').forEach((i) => i.onkeydown = (e) => { if (e.key === 'Enter') submit(); });
    };
    draw();
  }

  // Ask for a password reset email.
  function renderForgot(code, email) {
    scene('home');
    $app.innerHTML = `${logoHTML()}<div class="panel"><h3>Reset your password</h3>
      <p class="hint">We'll email you a link to choose a new one.</p>
      <label for="email">Email</label>
      <input id="email" type="email" autocomplete="email" inputmode="email" placeholder="you@example.com" value="${esc(email || '')}">
      <button class="block" id="go" style="margin-top:14px">Email me a reset link</button></div>
      <div class="center"><button class="link" id="back">Back to sign in</button></div>`;
    document.getElementById('back').onclick = () => renderSignIn(code);
    const input = document.getElementById('email');
    const go = document.getElementById('go');
    const submit = async () => {
      if (go.disabled) return;
      const to = input.value.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) { toast('Enter a valid email'); return; }
      go.disabled = true;
      try {
        await Net.auth.sendReset(to);
        // Same words whether or not the account exists, so this can't be used to look people up.
        $app.innerHTML = `${logoHTML()}<div class="panel"><h3>Check your email</h3>
          <p>If <b>${esc(to)}</b> has a JERK account, a reset link is on its way.</p>
          <p class="hint">It can take a few minutes. Look in your spam folder too, and use the newest email if you asked more than once.</p></div>
          <div class="center"><button class="link" id="back">Back to sign in</button></div>`;
        document.getElementById('back').onclick = () => renderSignIn(code);
      } catch (e) {
        let m = e.message || String(e);
        if (e.code === 'email_address_not_authorized' || /not authorized|error sending/i.test(m)) m = "The site couldn't send that email. Ask Wyatt to check the email setup.";
        else if (e.status === 429) m = 'Too many reset emails just now. Wait a bit and try again.';
        toast(m); go.disabled = false;
      }
    };
    go.onclick = submit;
    input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  }

  // Shown after tapping the link in a reset email, which has already signed the person in.
  function renderNewPassword(u) {
    scene('home');
    $app.innerHTML = `${logoHTML()}<div class="panel"><h3>Choose a new password</h3>
      <p class="hint">For ${esc(u.email)}</p>
      <input type="email" autocomplete="username" value="${esc(u.email)}" hidden>
      <label for="pw">New password</label>
      <input id="pw" type="password" autocomplete="new-password" placeholder="At least 6 characters">
      <label for="pw2" style="margin-top:12px">Type it again</label>
      <input id="pw2" type="password" autocomplete="new-password">
      <button class="block" id="go" style="margin-top:14px">Save new password</button></div>`;
    const pw = document.getElementById('pw'), pw2 = document.getElementById('pw2');
    const go = document.getElementById('go');
    let saved = false;
    const submit = async () => {
      if (go.disabled) return;
      if (pw.value.length < 6) { toast('Use at least 6 characters for the password'); return; }
      if (pw.value !== pw2.value) { toast("Those passwords don't match"); return; }
      go.disabled = true;
      try {
        if (!saved) { await Net.auth.setPassword(pw.value); saved = true; }
        await signedIn(u, '');
        toast('Your new password is saved');
      } catch (e) {
        let m = e.message || String(e);
        if (/session/i.test(m)) m = 'That reset link has run out. Ask for a new one.';
        toast(m); go.disabled = false;
      }
    };
    go.onclick = submit;
    pw.onkeydown = (e) => { if (e.key === 'Enter') pw2.focus(); };
    pw2.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  }

  async function signedIn(u, code) {
    user = u; ME = u.id;
    profile = await Net.getProfile(u.id);
    if (!profile) { renderProfileEditor(null, code); return; }
    if (code) openGame(code);
    else if (prefs.lastCode) openGame(prefs.lastCode);
    else renderHome();
  }

  async function signOut() {
    if (session) session.stop();
    session = null; prefs.lastCode = ''; setHash('');
    await Net.auth.signOut();
    user = null; profile = guestProfile(); ME = profile.id;
    renderHome();
  }

  function renderProfileEditor(existing, code) {
    scene('home');
    // Prefill from the name and avatar this phone used before sign-in existed.
    const draft = existing ? Object.assign({}, existing)
      : { id: ME, name: store.getItem('jerk:name') || '', avatar: store.getItem('jerk:avatar') || AVATARS[Math.floor(Math.random() * AVATARS.length)], photo_url: null };
    let newPhoto = null; // Blob waiting to upload
    let previewUrl = null;
    const draw = () => {
      const shown = previewUrl ? Object.assign({}, draft, { photo_url: previewUrl }) : draft;
      $app.innerHTML = `
        <div class="topbar"><span class="title">${existing ? 'Edit profile' : 'Set up your profile'}</span>
          ${existing ? '<button class="secondary small" id="back">Back</button>' : '<button class="secondary small" id="back">Sign out</button>'}</div>
        <div class="panel center">
          <div class="photo-edit">${pic(shown, 'xl')}</div>
          <label class="button-like" for="photo">${shown.photo_url ? 'Change photo' : 'Add a photo'}</label>
          <input id="photo" type="file" accept="image/*" hidden>
          ${shown.photo_url ? '<button class="link" id="rmPhoto">Remove photo</button>' : ''}
        </div>
        <div class="panel">
          <label for="name">Name</label>
          <input id="name" type="text" maxlength="16" autocomplete="nickname" value="${esc(draft.name)}" placeholder="e.g. Grandma">
          <label style="margin-top:12px">${shown.photo_url ? 'Backup avatar' : 'Avatar'}</label>
          <div class="avatars">${AVATARS.map((a) => `<button class="av${a === draft.avatar ? ' sel' : ''}" data-av="${a}">${a}</button>`).join('')}</div>
        </div>
        <button class="block" id="save">Save profile</button>`;
      const nameEl = document.getElementById('name');
      nameEl.oninput = () => { draft.name = nameEl.value; };
      document.getElementById('back').onclick = () => (existing ? renderHome(code) : signOut());
      $app.querySelectorAll('.av').forEach((b) => b.onclick = () => { draft.avatar = b.dataset.av; draw(); });
      document.getElementById('photo').onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        try {
          newPhoto = await photoToJpeg(f);
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          previewUrl = URL.createObjectURL(newPhoto);
          draw();
        } catch (err) { toast(err.message || 'Could not read that photo'); }
      };
      const rm = document.getElementById('rmPhoto');
      if (rm) rm.onclick = () => { newPhoto = null; previewUrl = null; draft.photo_url = null; draw(); };
      document.getElementById('save').onclick = async (e) => {
        const name = draft.name.trim();
        if (!name) { toast('Enter a name'); nameEl.focus(); return; }
        e.target.disabled = true; e.target.textContent = 'Saving…';
        try {
          draft.id = ME;
          if (newPhoto) draft.photo_url = await Net.uploadPhoto(draft.id, newPhoto);
          draft.name = name;
          const saved = await Net.saveProfile(draft);
          profile = saved;
          if (code) openGame(code); else renderHome();
        } catch (err) {
          toast('Could not save profile: ' + (err.message || err));
          e.target.disabled = false; e.target.textContent = 'Save profile';
        }
      };
    };
    draw();
  }

  // ---------- Home ----------
  function renderHome(prefillCode) {
    const code = prefillCode || '';
    scene('home');
    if (user && !profile) { renderProfileEditor(null, code); return; }
    const who = user
      ? `<div class="panel me-bar">
          ${pic(profile, 'lg')}
          <div class="me-name"><div class="hint">Playing as</div><b>${esc(profile.name)}</b></div>
          <button class="secondary small" id="editProfile">Edit</button>
          <button class="secondary small" id="signOut">Sign out</button>
        </div>
        <div class="panel" id="stats"><h3>Your stats</h3><p class="hint">Loading…</p></div>`
      : `<div class="panel">
          <label for="name">Your name</label>
          <input id="name" type="text" maxlength="16" autocomplete="nickname" value="${esc(profile.name)}" placeholder="e.g. Grandma">
          <label style="margin-top:12px">Your face at the table</label>
          <div class="avatars">${AVATARS.map((a) => `<button class="av${a === profile.avatar ? ' sel' : ''}" data-av="${a}">${a}</button>`).join('')}</div>
          <div class="center" style="margin-top:10px"><button class="link" id="signIn">Sign in to use a profile photo and keep stats</button></div>
        </div>`;
    $app.innerHTML = `<div class="home">
      ${logoHTML(true)}
      <div class="desk">${who}
      <div class="panel">
        <button id="create" class="block">Start a new game</button>
        <div class="or">or join a game</div>
        <div class="row">
          <input id="code" class="code" type="text" maxlength="4" placeholder="CODE" value="${esc(code)}" autocapitalize="characters">
          <button id="join" style="flex:0 0 auto">Join</button>
        </div>
        ${prefs.lastCode && !code ? `<div class="center" style="margin-top:10px"><button class="link" id="rejoin">Rejoin game ${esc(prefs.lastCode)}</button></div>` : ''}
      </div>
      <p class="mode-note">${Net.mode === 'local' ? 'Local test mode: games only sync between tabs in this browser.' : 'Everyone joins from their own phone with the game code.'}</p></div></div>`;
    // A guest must type a name before starting or joining.
    const ready = () => {
      if (user) return true;
      const nameEl = document.getElementById('name');
      const n = nameEl.value.trim();
      if (!n) { toast('Enter your name first'); nameEl.focus(); return false; }
      profile.name = n; store.setItem('jerk:name', n);
      return true;
    };
    if (user) {
      document.getElementById('editProfile').onclick = () => renderProfileEditor(profile, code);
      document.getElementById('signOut').onclick = signOut;
      loadStats();
    } else {
      $app.querySelectorAll('.av').forEach((b) => b.onclick = () => {
        profile.avatar = b.dataset.av; store.setItem('jerk:avatar', profile.avatar);
        $app.querySelectorAll('.av').forEach((x) => x.classList.toggle('sel', x === b));
      });
      document.getElementById('signIn').onclick = () => renderSignIn(code);
    }
    document.getElementById('create').onclick = async () => {
      if (!ready()) return;
      try {
        const code = await Net.createGame({
          lobby: { hostId: ME, players: [mePlayer()], rules: { mustFollowSuit: true } },
          game: null,
        });
        openGame(code);
      } catch (e) { toast('Could not create game: ' + (e.message || e)); }
    };
    const join = async (c) => {
      if (!ready()) return;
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

  // ---------- Statistics (signed-in players only) ----------
  async function loadStats() {
    const box = document.getElementById('stats');
    let rows = [];
    try { rows = await Net.myResults(ME); } catch (e) { if (box) box.innerHTML = '<h3>Your stats</h3><p class="hint">Could not load stats right now.</p>'; return; }
    if (!document.getElementById('stats')) return;
    if (!rows.length) { box.innerHTML = '<h3>Your stats</h3><p class="hint">Finish a game while signed in and your stats show up here.</p>'; return; }
    const games = rows.length;
    const wins = rows.filter((r) => r.won).length;
    const best = Math.max(...rows.map((r) => r.score));
    const avg = Math.round(rows.reduce((a, r) => a + r.score, 0) / games);
    const rounds = rows.reduce((a, r) => a + r.rounds, 0);
    const made = rows.reduce((a, r) => a + r.bids_made, 0);
    const pct = (x, y) => (y ? Math.round((100 * x) / y) + '%' : '–');
    const stat = (v, l) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;
    box.innerHTML = `<h3>Your stats</h3><div class="stats">
      ${stat(games, 'games')}${stat(wins, 'wins')}${stat(pct(wins, games), 'win rate')}
      ${stat(best, 'best score')}${stat(avg, 'avg score')}${stat(pct(made, rounds), 'bids made')}</div>`;
  }
  const recorded = new Set();
  function maybeRecordResult(s) {
    const g = s.game;
    if (!user || !g || g.phase !== 'gameOver') return;
    const i = g.players.findIndex((p) => p.id === ME);
    const key = session.code + ':' + g.id;
    if (i < 0 || recorded.has(key)) return;
    recorded.add(key);
    Net.recordResult({
      player_id: ME, game_key: key, score: g.scores[i], won: E.leaders(g).includes(i),
      players: g.players.length, rounds: g.history.length,
      bids_made: g.history.filter((h) => h.points[i] > 0).length,
    }).catch(() => recorded.delete(key));
  }

  const sameLook = (a, b) => a.name === b.name && a.avatar === b.avatar && (a.photo || null) === (b.photo || null);

  async function openGame(code) {
    if (session) session.stop();
    session = new Net.Session(code);
    session.onChange(onState);
    try { await session.start(); } catch (e) { toast(e.message); session = null; prefs.lastCode = ''; setHash(''); renderHome(); return; }
    prefs.lastCode = code;
    setHash(code);
    // Join the lobby, or refresh my name/photo if I already have a seat.
    const s = session.state;
    const me = mePlayer();
    const inLobby = s.lobby.players.find((p) => p.id === ME);
    const inGame = s.game && s.game.players.find((p) => p.id === ME);
    if (!s.game && (!inLobby || !sameLook(inLobby, me))) {
      await act((st) => {
        if (st.game) return;
        const seat = st.lobby.players.find((p) => p.id === ME);
        if (seat) Object.assign(seat, me);
        else {
          if (st.lobby.players.length >= 52) throw new Error('This game is full (52 players)');
          st.lobby.players.push(me);
        }
      });
    } else if (inGame && !sameLook(inGame, me)) {
      await act((st) => {
        [st.lobby.players, st.game ? st.game.players : []].forEach((ps) => {
          const seat = ps.find((p) => p.id === ME);
          if (seat) Object.assign(seat, me);
        });
      });
    } else if (s.game && !inGame) {
      toast('This game already started. You are watching.');
    }
    render();
  }
  function leave() {
    if (session) session.stop();
    session = null; prefs.lastCode = ''; setHash(''); lastDealKey = null; renderHome();
  }

  function onState(s) {
    maybeRecordResult(s);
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
    scene('wait');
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
      <div class="invite">
        <h2>Get everyone in</h2>
        <div class="bigcode" aria-label="Game code ${esc(session.code)}">${[...session.code].map((ch) => `<span>${esc(ch)}</span>`).join('')}</div>
        <p>Others open this site and type this code.</p>
        <button id="share">Share invite link</button>
      </div>
      <div class="panel">
        <h3>Players <span class="count">${n}</span></h3>
        <p class="hint">Seats go in this order around the table.${isHost ? ' Use the arrows to match where people sit. Bots bid and play on their own.' : ''}</p>
        <ol class="seats">${L.players.map((p, i) => `
          <li><span class="name">${who(p)}${p.id === L.hostId ? '<span class="tag gold">host</span>' : ''}${p.id === ME ? '<span class="tag">you</span>' : ''}${p.bot ? '<span class="tag">bot</span>' : ''}</span>
          ${isHost ? `<button class="secondary small" data-up="${i}" ${i === 0 ? 'disabled' : ''}>▲</button>
            <button class="secondary small" data-down="${i}" ${i === n - 1 ? 'disabled' : ''}>▼</button>
            ${p.id !== ME ? `<button class="secondary small" data-kick="${i}">✕</button>` : ''}` : ''}</li>`).join('')}
        </ol>
        ${isHost ? `<button class="secondary small" id="addbot" ${n >= 52 ? 'disabled' : ''}>Add a bot player</button>` : ''}
      </div>
      <div class="panel">
        <h3>Rules</h3>
        <label class="check"><input type="checkbox" id="follow" ${L.rules.mustFollowSuit ? 'checked' : ''} ${isHost ? '' : 'disabled'}> Must follow suit</label>
        <div class="setting">
          <label for="rounds">Number of rounds</label>
          <select id="rounds" ${isHost ? '' : 'disabled'}>${roundOptions.join('')}</select>
          ${n >= 2 ? `${climbHTML(sched, -1)}<p class="hint">${n} players: ${sched.length} round${sched.length > 1 ? 's' : ''}, going up to ${Math.max(...sched)} card${Math.max(...sched) > 1 ? 's' : ''} and back down.</p>` : ''}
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
      g.players = ps.map((p) => Object.assign({ id: p.id, name: p.name, avatar: p.avatar, photo: p.photo || null }, p.bot ? { bot: true } : {}));
      g.id = Math.random().toString(36).slice(2, 8);
      g.botLevel = E.BOT_LEVELS.includes(st.lobby.botLevel) ? st.lobby.botLevel : 'normal';
      E.startRound(g);
      st.game = g;
    });
  }

  // A freshly played card slides in from its player's seat. The screen can redraw
  // mid-slide, so each redraw picks the animation up where it had got to.
  const landed = new Map();
  function landing(g, r, t) {
    const key = [g.id, g.roundIndex, E.cardId(t.card)].join(':');
    if (!landed.has(key)) { if (landed.size > 200) landed.clear(); landed.set(key, Date.now()); }
    const age = Date.now() - landed.get(key);
    landing.style = age < 320 ? `animation-delay:-${age}ms` : '';
    return age < 320 ? ' land' : '';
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

    scene(myTurn && !shuffling ? 'turn' : 'wait');

    // Status line
    let status = '';
    if (shuffling) status = 'Shuffling…';
    else if (g.phase === 'bidding') status = myTurn ? 'Your bid!' : `${who(turnP)} is bidding…`;
    else if (g.phase === 'playing') status = myTurn ? 'Your turn, play a card' : `${who(turnP)} is playing…`;
    else if (g.phase === 'roundEnd') status = `Round ${g.roundIndex + 1} is done`;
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

    // Trick area: up to 8 players sit around the table with their card in front of
    // them; bigger games, and the end of a round, use a plain row of cards.
    const plays = r.trick.length ? r.trick : r.lastTrick ? r.lastTrick.plays : [];
    const winner = !r.trick.length && r.lastTrick ? r.lastTrick.winner : -1;
    const round = n <= 8 && !roundOver;
    let note = '';
    if (winner >= 0) note = `${who(g.players[winner])} took ${roundOver ? 'the last trick' : 'the trick'}`;
    else if (g.phase === 'bidding') note = `<b class="tally">${totalBid}</b> bid for ${r.cards} trick${r.cards > 1 ? 's' : ''}`;
    else if (!r.trick.length) note = `${who(turnP)} leads<br><small>${totalBid} bid for ${r.cards} trick${r.cards > 1 ? 's' : ''}</small>`;
    let tableHTML = '';
    if (round) {
      const base = Math.max(0, meIdx);
      const at = (i) => { const a = Math.PI / 2 + (2 * Math.PI * ((i - base + n) % n)) / n; return `--x:${Math.cos(a).toFixed(3)};--y:${Math.sin(a).toFixed(3)}`; };
      // Nearer cards lie on top, so a card's corner number is never covered.
      const depth = (i) => 10 + Math.round(5 * Math.sin(Math.PI / 2 + (2 * Math.PI * ((i - base + n) % n)) / n));
      tableHTML = `<div class="round-table n${n}">` +
        g.players.map((p, i) => {
          const bid = r.bids[i], took = r.tricks[i];
          const mood = bid === null || g.phase === 'bidding' ? '' : took === bid ? ' made' : took > bid ? ' over' : '';
          return `<div class="seat${i === r.turn ? ' turn' : ''}" style="${at(i)}"><span class="face">${pic(p)}<span class="score${mood}" aria-label="${bid === null ? 'no bid yet' : `took ${took} of ${bid} bid`}">${bid === null ? '–' : `${took}/${bid}`}</span></span><span class="nm">${i === meIdx ? 'You' : esc(p.name)}</span></div>`;
        }).join('') +
        plays.map((t) => `<div class="spot${t.player === winner ? ' win' : ''}${landing(g, r, t)}" style="${at(t.player)};z-index:${depth(t.player)};${landing.style}">${cardHTML(t.card)}${t.player === winner ? '<span class="took">took it</span>' : ''}</div>`).join('') +
        (plays.length ? '' : `<div class="note">${note}</div>`) + '</div>';
    } else {
      tableHTML = `<div class="table">${note ? `<div class="note">${note}</div>` : ''}${plays.map((t) =>
        `<div class="play${t.player === winner ? ' win' : ''}">${cardHTML(t.card)}<div class="who">${who(g.players[t.player])}</div></div>`).join('')}</div>`;
    }

    // My hand
    let handHTML = '';
    if (meIdx >= 0 && !shuffling) {
      const hand = r.hands[meIdx];
      const legal = myTurn && g.phase === 'playing' ? E.legalPlays(g) : [];
      const isLegal = (c) => legal.some((x) => x.suit === c.suit && x.rank === c.rank);
      const mid = (hand.length - 1) / 2;
      handHTML = `<div class="hand ${hand.length <= 7 ? 'fan ' : ''}${hand.length <= 5 ? 'few ' : ''}${myTurn && g.phase === 'playing' ? 'active' : ''}">` +
        hand.map((c, k) => cardHTML(c,
          [myTurn && g.phase === 'playing' ? (isLegal(c) ? 'legal' : 'illegal') : '', r.trump && c.suit === r.trump ? 'trumpcard' : '', dealIn ? 'dealt' : ''].join(' '),
          `data-card="${E.cardId(c)}" style="--k:${k};--t:${k - mid}"`)).join('') +
        (hand.length === 0 && !roundOver ? '<div class="hint">No cards left</div>' : '') + '</div>';
    } else if (meIdx < 0) handHTML = '<p class="hint center">You are watching this game.</p>';

    // Bid buttons
    let bidHTML = '';
    if (myTurn && g.phase === 'bidding' && !shuffling) {
      const legal = E.legalBids(g);
      const btns = [];
      for (let b = 0; b <= r.cards; b++) btns.push(`<button data-bid="${b}" ${legal.includes(b) ? '' : 'disabled'}>${b}</button>`);
      bidHTML = `<div class="panel"><h3>How many tricks will you take?</h3><div class="bids">${btns.join('')}</div></div>`;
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
        summaryHTML += `<button class="block" id="next" style="margin-top:14px">Deal round ${g.roundIndex + 2}</button><p class="hint center" style="margin:10px 0 0">${who(nextDealer)} deals next</p>`;
      } else {
        const top = E.leaders(g).map((i) => who(g.players[i])).join(' & ');
        summaryHTML = `<div class="winner">${Art.jack()}<h2>${top} win${E.leaders(g).length > 1 ? '' : 's'}!</h2></div>${summaryHTML}
          ${isHost ? '<button class="block" id="again" style="margin-top:14px">Play again with the same players</button>' : '<p class="hint center">The host can start a new game.</p>'}`;
      }
      summaryHTML += '</div>';
    }

    const trumpBox = r.upCard
      ? `<div class="trump">${cardHTML(r.upCard)}<span>Trump<b>${E.SUIT_NAME[r.trump]}</b></span></div>`
      : '<div class="trump"><span>No trump<b>this round</b></span></div>';

    $app.innerHTML = `
      <div class="topbar board-bar"><span class="title">JERK · ${esc(session.code)}</span>
        <span class="actions"><button class="secondary small" id="scores">Scoreboard</button><button class="secondary small" id="leave">Leave</button></span></div>
      <div class="board">
        <div class="panel info">
          <div class="meta"><div class="big">Round ${g.roundIndex + 1} <span>of ${g.schedule.length}</span></div>
            <div class="hint">${r.cards} card${r.cards > 1 ? 's' : ''} each, ${totalBid} bid${g.players.some((p) => p.bot) ? `, ${(BOT_LEVEL_INFO[g.botLevel] || BOT_LEVEL_INFO.normal).label.toLowerCase()} bots` : ''}</div>
            ${climbHTML(g.schedule, g.roundIndex, g.history, meIdx)}</div>
          ${trumpBox}
        </div>
        <div class="play-area">
          <div class="status" role="status">${status}</div>
          ${roundOver ? summaryHTML : ''}
          ${tableHTML}
          ${handHTML}
          ${bidHTML}
        </div>
        ${roundOver ? '' : `<div class="panel players-wrap"><table class="players">
          <tr><th>Player</th><th>Bid</th><th>Took</th><th>Score</th></tr>${rows}</table></div>`}
      </div>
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
      $app.querySelectorAll('.hand .card.legal').forEach((el) => {
        el.setAttribute('role', 'button'); el.tabIndex = 0;
        el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } };
        el.onclick = () => {
        const card = r.hands[meIdx].find((c) => E.cardId(c) === el.dataset.card);
        act((st) => {
          if (st.game.phase !== 'playing' || st.game.round.turn !== meIdx) throw new Error('Not your turn');
          E.playCard(st.game, card);
        });
        };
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
    const body = g.history.map((h, k) => `<tr><td>${k + 1}</td><td>${h.cards}</td><td>${h.trump ? `<span class="${'HD'.includes(h.trump) ? 'red' : ''}">${Art.suit(h.trump)}</span>` : '–'}</td>${
      h.points.map((pt, i) => `<td class="${pt ? 'pts-pos' : 'pts-zero'}">${h.tricks[i]}/${h.bids[i]} ${pt ? '+' + pt : '0'}</td>`).join('')}</tr>`).join('');
    const foot = `<tr><td>Total</td><td></td><td></td>${g.scores.map((s) => `<td>${s}</td>`).join('')}</tr>`;
    return `<div class="modal"><div class="box">
      <div class="topbar"><h2 style="margin:0">Scoreboard</h2><button class="secondary small" id="closeScores">Close</button></div>
      <p class="hint" style="margin:0 0 8px">Each cell: tricks taken / bid, then points.</p>
      <div class="scroll"><table class="history"><thead>${head}</thead><tbody>${body || `<tr><td colspan="${ps.length + 3}">No rounds finished yet</td></tr>`}</tbody><tfoot>${foot}</tfoot></table></div>
    </div></div>`;
  }

  // ---------- boot ----------
  (async () => {
    const hashCode = location.hash.replace('#', '').toUpperCase();
    const code = /^[A-Z]{4}$/.test(hashCode) ? hashCode : '';
    let u = null;
    try { u = await Net.auth.user(); } catch (e) { /* offline: show sign-in */ }
    if (Net.auth.emailLink) setHash(''); // don't leave the link's details in the address bar
    if (Net.auth.emailLink === 'recovery' && u) { renderNewPassword(u); return; }
    if (Net.auth.emailLink && !u) {
      renderForgot('');
      toast('That link has run out or was already used. Ask for a new one.');
      return;
    }
    if (u) {
      try { await signedIn(u, code); return; } catch (e) { toast(e.message || String(e)); user = null; profile = guestProfile(); ME = profile.id; }
    }
    // Guest: go straight back into a game if we know the code and the name.
    if (profile.name && (code || prefs.lastCode)) openGame(code || prefs.lastCode);
    else renderHome(code);
  })();
})();
