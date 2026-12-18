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
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    return {
      name: 'online',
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
    return {
      name: 'local',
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
    Session,
  };
})();
