// Sync layer. A game is one shared record {code, state, version}.
// Every change is a compare-and-set on `version`, so two phones acting at the
// same moment can't overwrite each other: the loser reloads and retries.
(function () {
  'use strict';
  const cfg = window.JERK_CONFIG || {};
  const online = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  const TABLE = 'jerk_games';
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // ---------- Supabase backend ----------
  function supabaseBackend() {
    // Links in password reset emails come back with their result after the '#'.
    // Read it before createClient, which signs the person in and clears it.
    const link = new URLSearchParams(location.hash.slice(1));
    const emailLink = link.get('type') === 'recovery' && link.has('access_token') ? 'recovery'
      : link.has('error_code') || link.has('error_description') ? 'failed' : null;
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    return {
      name: 'online',
      auth: {
        emailLink,
        async user() { const { data } = await sb.auth.getSession(); return data.session ? data.session.user : null; },
        async signUp(email, password) {
          const { data, error } = await sb.auth.signUp({ email, password });
          if (error) throw error;
          if (!data.session) throw new Error('Account made, but Supabase still wants email confirmation. Ask Wyatt to turn off "Confirm email".');
          return data.user;
        },
        async signIn(email, password) {
          const { data, error } = await sb.auth.signInWithPassword({ email, password });
          if (error) throw error;
          return data.user;
        },
        async sendCode(email) {
          const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } });
          if (error) throw error;
        },
        async verifyCode(email, token) {
          const { data, error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
          if (error) throw error;
          return data.user;
        },
        async sendReset(email) {
          const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
          if (error) throw error;
        },
        async setPassword(password) {
          const { data, error } = await sb.auth.updateUser({ password });
          if (error) throw error;
          return data.user;
        },
        async signOut() { await sb.auth.signOut(); },
        onChange(fn) { sb.auth.onAuthStateChange((_e, session) => fn(session ? session.user : null)); },
      },
      async recordResult(r) {
        const { error } = await sb.from('jerk_results').upsert(r, { onConflict: 'player_id,game_key', ignoreDuplicates: true });
        if (error) throw error;
      },
      async myResults(id) {
        const { data, error } = await sb.from('jerk_results').select('*').eq('player_id', id);
        if (error) throw error;
        return data;
      },
      async getProfile(id) {
        const { data, error } = await sb.from('jerk_profiles').select('id,name,avatar,photo_url').eq('id', id).maybeSingle();
        if (error) throw error;
        return data;
      },
      async saveProfile(p) {
        const row = { id: p.id, name: p.name, avatar: p.avatar, photo_url: p.photo_url || null, updated_at: new Date().toISOString() };
        const { error } = await sb.from('jerk_profiles').upsert(row);
        if (error) throw error;
        return row;
      },
      async uploadPhoto(profileId, blob) {
        const path = profileId + '/' + Date.now() + '.jpg';
        const { error } = await sb.storage.from('jerk-photos').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
        if (error) throw error;
        return sb.storage.from('jerk-photos').getPublicUrl(path).data.publicUrl;
      },
      async load(code) {
        const { data, error } = await sb.from(TABLE).select('state,version').eq('code', code).maybeSingle();
        if (error) throw error;
        return data;
      },
      async create(code, state) {
        const { error } = await sb.from(TABLE).insert({ code, state, version: 0 });
        if (error) { if (error.code === '23505') return false; throw error; }
        return true;
      },
      async cas(code, version, state) {
        const { data, error } = await sb.from(TABLE)
          .update({ state, version: version + 1, updated_at: new Date().toISOString() })
          .eq('code', code).eq('version', version).select('version');
        if (error) throw error;
        return data && data.length === 1;
      },
      subscribe(code, onChange) {
        const ch = sb.channel('jerk-' + code)
          .on('postgres_changes', { event: '*', schema: 'public', table: TABLE, filter: 'code=eq.' + code }, onChange)
          .subscribe();
        return () => sb.removeChannel(ch);
      },
    };
  }

  // ---------- Local test backend (same browser, different tabs) ----------
  function localBackend() {
    const key = (c) => 'jerk:game:' + c;
    const bc = 'BroadcastChannel' in window ? new BroadcastChannel('jerk-local') : null;
    const read = (c) => { const s = localStorage.getItem(key(c)); return s ? JSON.parse(s) : null; };
    const write = (c, rec) => { localStorage.setItem(key(c), JSON.stringify(rec)); if (bc) bc.postMessage(c); };
    const PKEY = 'jerk:profiles';
    const readProfiles = () => JSON.parse(localStorage.getItem(PKEY) || '[]');
    return {
      name: 'local',
      auth: {
        async user() { const u = sessionStorage.getItem('jerk:localUser'); return u ? JSON.parse(u) : null; },
        async signUp(email) { return this.signIn(email); },
        async signIn(email) {
          const u = { id: 'u' + Array.from(email.toLowerCase()).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36), email };
          sessionStorage.setItem('jerk:localUser', JSON.stringify(u)); return u;
        },
        emailLink: null,
        async sendCode() {},
        async sendReset() {},
        async setPassword() { return this.user(); },
        async verifyCode(email) { return this.signIn(email); },
        async signOut() { sessionStorage.removeItem('jerk:localUser'); },
        onChange() {},
      },
      async getProfile(id) { return readProfiles().find((p) => p.id === id) || null; },
      async recordResult(r) {
        const all = JSON.parse(localStorage.getItem('jerk:results') || '[]');
        if (!all.some((x) => x.player_id === r.player_id && x.game_key === r.game_key)) all.push(r);
        localStorage.setItem('jerk:results', JSON.stringify(all));
      },
      async myResults(id) { return JSON.parse(localStorage.getItem('jerk:results') || '[]').filter((x) => x.player_id === id); },
      async saveProfile(p) {
        const all = readProfiles().filter((x) => x.id !== p.id);
        const row = { id: p.id, name: p.name, avatar: p.avatar, photo_url: p.photo_url || null };
        all.push(row); localStorage.setItem(PKEY, JSON.stringify(all));
        return row;
      },
      async uploadPhoto(profileId, blob) {
        return new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
      },
      async load(code) { return read(code); },
      async create(code, state) { if (read(code)) return false; write(code, { state, version: 0 }); return true; },
      async cas(code, version, state) {
        const cur = read(code);
        if (!cur || cur.version !== version) return false;
        write(code, { state, version: version + 1 });
        return true;
      },
      subscribe(code, onChange) {
        const h = (e) => { if (e.data === code) onChange(); };
        const s = (e) => { if (e.key === key(code)) onChange(); };
        if (bc) bc.addEventListener('message', h);
        window.addEventListener('storage', s);
        return () => { if (bc) bc.removeEventListener('message', h); window.removeEventListener('storage', s); };
      },
    };
  }

  const backend = online ? supabaseBackend() : localBackend();

  // ---------- Game session ----------
  // session.state / session.version mirror the server. Listeners fire on change.
  function Session(code) {
    this.code = code;
    this.state = null;
    this.version = -1;
    this.listeners = [];
    this.unsub = null;
    this.poll = null;
  }
  Session.prototype.onChange = function (fn) { this.listeners.push(fn); };
  Session.prototype._set = function (rec) {
    if (!rec || rec.version <= this.version) return;
    this.state = rec.state;
    this.version = rec.version;
    this.listeners.forEach((fn) => fn(this.state));
  };
  Session.prototype.refresh = async function () {
    const rec = await backend.load(this.code);
    if (!rec) throw new Error('Game ' + this.code + ' not found');
    this._set(rec);
    return this.state;
  };
  Session.prototype.start = async function () {
    await this.refresh();
    this.unsub = backend.subscribe(this.code, () => this.refresh().catch(() => {}));
    // Safety net for phones that drop the live connection while asleep.
    this.poll = setInterval(() => this.refresh().catch(() => {}), online ? 4000 : 1500);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.refresh().catch(() => {});
    });
  };
  Session.prototype.stop = function () {
    if (this.unsub) this.unsub();
    clearInterval(this.poll);
  };
  // Apply fn(stateCopy) and save it. fn may throw to reject the action.
  Session.prototype.mutate = async function (fn) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const draft = clone(this.state);
      const result = fn(draft);
      const ok = await backend.cas(this.code, this.version, draft);
      if (ok) { this._set({ state: draft, version: this.version + 1 }); return result; }
      await this.refresh(); // someone else moved first; retry on fresh state
    }
    throw new Error('Could not save your move, please try again');
  };

  window.JerkNet = {
    mode: backend.name,
    async createGame(initialState) {
      const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
      for (let i = 0; i < 20; i++) {
        let code = '';
        for (let k = 0; k < 4; k++) code += letters[Math.floor(Math.random() * letters.length)];
        if (await backend.create(code, initialState)) return code;
      }
      throw new Error('Could not create a game code');
    },
    async exists(code) { return !!(await backend.load(code)); },
    auth: backend.auth,
    getProfile: (id) => backend.getProfile(id),
    recordResult: (r) => backend.recordResult(r),
    myResults: (id) => backend.myResults(id),
    saveProfile: (p) => backend.saveProfile(p),
    uploadPhoto: (id, blob) => backend.uploadPhoto(id, blob),
    Session,
  };
})();
