/*
 * The player's device. Shows whatever the TV tells it to, with big buttons.
 */
/* In ?local test mode every tab is a separate player, so keep identity per tab. */
const idStore = LOCAL_MODE ? {
  get(k, d) { try { const v = sessionStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
} : store;

const Player = {
  pid: null,
  name: '',
  code: '',
  easy: false,
  easyChosen: false,
  net: null,
  view: null,
  connected: false,
  lastPong: 0,
  draft: '',
  removed: false, // the TV removed us: stay quiet until "Join again"

  start(code) {
    // The TV's QR code says whose games these are (?fam=Smith); so does every screen it sends.
    if (PARAMS.get('fam')) store.set('bdg-family-name', String(PARAMS.get('fam')).slice(0, 30));
    document.title = familyTitle();
    this.pid = idStore.get('bdg-pid', null) || makeId();
    idStore.set('bdg-pid', this.pid);
    this.name = idStore.get('bdg-name', '');
    this.code = (code || idStore.get('bdg-code', '') || '').toUpperCase();
    this.easy = !!idStore.get('bdg-easy', false);
    this.easyChosen = false;
    Awake.init();
    Shake.init({
      onRoll: () => this.triggerRoll(),
      onMove: (x, y, z) => Dice3D.jostle(x, y, z),
      onPeak: () => this.pulseRoll(),
      onState: () => this.updateShakeUi(),
    });
    this.bindUi();
    // Snakes: once Three.js has loaded (or the phone loses or gets back its 3D), redraw,
    // so the dice switches between 3D and flat.
    Dice3D.onState = () => { if (this.view?.dice3d) this.render(); };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.net && !this.removed && Date.now() - this.lastPong > 6000) this.net.reconnect();
    });
    // If we've played before with this code and name, go straight in.
    if (this.code && this.name && idStore.get('bdg-code', '') === this.code) this.join();
    else this.renderJoin();
  },

  renderJoin(error = '') {
    $('#app').innerHTML = `
      <div class="player phone-entry">
        <div class="content">
          <div class="entry-head">👑 ${esc(familyTitle())}</div>
          <form class="joinform" id="joinForm" autocomplete="off">
            <label for="nameIn">Your name</label>
            <input id="nameIn" maxlength="16" value="${esc(this.name)}" placeholder="e.g. Grandad" autocapitalize="words" required>
            <label for="codeIn">Game code (on the TV)</label>
            <input id="codeIn" class="code" maxlength="4" value="${esc(this.code)}" placeholder="ABCD" autocapitalize="characters" required>
            <button type="button" id="youngToggle" class="entry-young ${this.easy ? 'on' : ''}" aria-pressed="${!!this.easy}">
              <span class="ey-icon" aria-hidden="true">🌱</span>
              <span class="ey-txt">
                <strong>I'm a young player</strong>
                <small>Easier trivia questions</small>
              </span>
              <span class="ey-pill" aria-hidden="true">${this.easy ? '✓ On' : 'Off'}</span>
            </button>
            ${error ? `<div class="entry-error">${esc(error)}</div>` : ''}
            <div class="entry-wifi">📶 Use the same Wi-Fi as the TV laptop, not mobile data.</div>
            <button class="pbig" type="submit">Join the game ▶</button>
          </form>
          <button type="button" class="linkbtn" id="toStart">← Start screen</button>
          ${InstallHelp.buttonHtml()}
        </div>
      </div>`;
    // The Home Screen app always opens as a player and has no address bar: this is the way
    // back to the start screen (e.g. to use this device as the TV instead).
    $('#toStart').onclick = () => { this.leave(); location.search = LOCAL_MODE ? '?local' : ''; };
    const youngBtn = $('#youngToggle');
    youngBtn.onclick = () => {
      this.easy = !this.easy;
      // Only a tap counts as choosing: a toggle left alone never overrides the TV's setting.
      this.easyChosen = true;
      youngBtn.classList.toggle('on', this.easy);
      youngBtn.setAttribute('aria-pressed', String(this.easy));
      youngBtn.querySelector('.ey-pill').textContent = this.easy ? '✓ On' : 'Off';
    };
    const nameIn = $('#nameIn');
    if (!this.name) nameIn.focus();
    $('#joinForm').addEventListener('submit', e => {
      e.preventDefault();
      this.name = cleanName($('#nameIn').value);
      this.code = $('#codeIn').value.trim().toUpperCase();
      if (!this.name || this.code.length !== 4) return;
      idStore.set('bdg-name', this.name);
      idStore.set('bdg-typed', this.name);  // kept even if the TV calls us "Katie 2"
      idStore.set('bdg-easy', !!this.easy);
      this.fresh = false;
      idStore.set('bdg-code', this.code);
      this.join();
    });
  },

  /* Drop the current connection completely (changing name/code). */
  leave() {
    clearInterval(this.pinger);
    Dice3D.stop();
    Shake.stop();
    this.net?.stop?.();
    this.net = null;
    this.connected = false;
    this.view = null;
  },

  join() {
    this.leave();
    this.removed = false;
    this.renderMessage({ emoji: '📡', head: 'Connecting…', text: `Joining game ${this.code}` }, true);
    // Still nothing after 12 seconds: offer a reload (a phone can get stuck here).
    clearTimeout(this.stuckTimer);
    this.stuckTimer = setTimeout(() => {
      if (this.view || this.claim || this.removed || !this.net || this.status === 'nohost') return;
      this.renderMessage({ emoji: '📡', head: 'Connecting…', text: `Joining game ${this.code}. Taking a while? Check this phone is on the same Wi-Fi as the TV laptop (not mobile data), then reload.`,
        buttons: [{ label: '↻ Reload', action: '__reload' }, { label: 'Change name or code', action: '__rejoin', style: 'blue' }] }, true);
    }, 12000);
    this.net = Net.join(this.code, {
      onOpen: () => { this.connected = true; this.lastPong = Date.now(); if (!this.removed) this.hello(); this.renderBanner(); },
      onClose: () => { this.connected = false; this.renderBanner(); },
      onMessage: m => this.onMessage(m),
      onStatus: s => {
        this.status = s;
        if (s === 'nohost' && !this.view) {
          this.renderMessage({ emoji: '🔎', head: "Can't find that game", text: `Is the TV showing code ${this.code}? Still trying…`, buttons: [{ label: 'Change name or code', action: '__rejoin', style: 'blue' }, { label: '↻ Reload', action: '__reload' }] }, true);
        }
        this.renderBanner();
      },
    });
    clearInterval(this.pinger);
    this.pinger = setInterval(() => {
      if (!this.net || this.removed) return;
      this.net.send({ type: 'ping' });
      if (!LOCAL_MODE && this.connected && Date.now() - this.lastPong > 15000) {
        this.connected = false;
        this.renderBanner();
        this.net.reconnect();
      }
    }, 5000);
  },

  hello() {
    this.net.send({
      type: 'hello', pid: this.pid, name: this.name, wanted: idStore.get('bdg-typed', '') || this.name,
      easy: !!this.easy, easySet: !!this.easyChosen,
      // canClaim: we can answer "Are you Katie?". fresh: we already said we're someone new.
      appVersion: APP_VERSION, canClaim: true, fresh: !!this.fresh,
    });
  },

  onMessage(m) {
    this.lastPong = Date.now();
    if (!this.connected) { this.connected = true; this.renderBanner(); }
    if (this.removed) return;
    if (m.type === 'view') {
      if (this.checkVersion(m.view.appVersion)) return;
      this.view = m.view;
      this.easyChosen = false;
      if (typeof m.view.me?.easy === 'boolean' && m.view.me.easy !== this.easy) {
        this.easy = m.view.me.easy;
        idStore.set('bdg-easy', this.easy);
      }
      // The TV renamed us (someone else already has our name): use that name from now on.
      const given = m.view.me?.name;
      if (given && given !== this.name) { this.name = given; idStore.set('bdg-name', given); }
      if (m.view.family && m.view.family !== familyName()) {
        store.set('bdg-family-name', String(m.view.family).slice(0, 30));
        document.title = familyTitle();
      }
      this.render();
    }
    else if (m.type === 'who') this.hello();
    else if (m.type === 'replaced') {
      // Another phone has carried on as this player ("Are you Katie?" → Yes). Stop here,
      // rather than the two phones taking the player back from each other for ever.
      this.leave();
      this.renderMessage({ emoji: '📱', head: 'Playing on another phone', text: `${this.name} is now playing on another phone.`,
        buttons: [{ label: 'Play on this phone instead', action: '__takeBack', style: 'gold' }] }, true);
    }
    else if (m.type === 'claim' && m.pid && !this.view) {
      if (this.claim?.pid === m.pid) return;  // already asking (each ping asks again)
      // The TV has a player with our name whose phone isn't connected: probably us, on a
      // restarted browser. If so, carry on as them (same piece, same points).
      this.claim = m;
      const name = esc(m.name);
      this.renderMessage({
        emoji: '🤔', head: `Are you ${m.name}?`, html: true,
        text: `<span class="token" style="background:${esc(m.color || '')}">${esc(m.emoji || '')}</span> ${name} is in this game, but their phone isn't connected. If that's you, carry on where you left off.`,
        buttons: [{ label: `Yes, I'm ${m.name}`, action: '__claimYes', style: 'gold' }, { label: "No, I'm someone new", action: '__claimNo', style: 'blue' }],
      }, true);
    }
    else if (m.type === 'removed') {
      this.removed = true;
      this.view = null;
      Dice3D.stop();
      Shake.stop();
      this.renderMessage({ emoji: '👋', head: 'You were removed from the game', text: '', buttons: [{ label: 'Join again', action: '__hello', style: 'gold' }] }, true);
    }
  },

  /* The TV is on a newer version than this phone (e.g. the phone kept an old saved
     copy of the game): reload once to fetch the new one. Returns true if reloading. */
  checkVersion(tvVersion) {
    const num = v => parseInt(String(v || '').replace(/^v/, ''), 10) || 0;
    if (!tvVersion || num(tvVersion) <= num(APP_VERSION)) return false;
    const key = 'bdg-update-tried';
    if (sessionStorage.getItem(key) === tvVersion) {
      // Already tried once and still old: ask the person to do it.
      if (!this.warnedOld) {
        this.warnedOld = true;
        this.renderMessage({ emoji: '🔄', head: 'This phone has an old copy of the game',
          text: `The TV is on ${tvVersion}, this phone is on ${APP_VERSION}. Close this tab (or the app) completely and open the game link again.` }, true);
      }
      return true;
    }
    sessionStorage.setItem(key, tvVersion);
    this.renderMessage({ emoji: '🔄', head: 'Updating the game…', text: '' }, true);
    const url = new URL(location.href);
    url.searchParams.set('fresh', Date.now());
    setTimeout(() => location.replace(url.toString()), 300);
    return true;
  },

  send(action, value) {
    if (!this.net) return;
    this.net.send({ type: 'act', action, value });
  },

  /* ------------------------- Rendering ------------------------- */
  shell(inner, cls = '', after = '') {
    const me = this.view?.me;
    const tokIdx = Number.isInteger(me?.token) ? me.token % TOKENS.length : TOKENS.findIndex(t => t.emoji === me?.emoji);
    const piece = me
      ? (tokIdx >= 0
        ? `<span class="token portrait" style="--c:${esc(me.color)}" title="${esc(me.emoji)}"><img src="icons/lobby/player-${tokIdx}.webp" alt="${esc(me.emoji)}"></span>`
        : `<span class="token" style="background:${esc(me.color)}">${esc(me.emoji)}</span>`)
      : '';
    const meta = me
      ? `${me.trophies ? `<span title="Games won">🏆${me.trophies}</span>` : ''}${me.score != null ? `<span class="score">${me.score} pts</span>` : ''}`
      : '';
    const bar = me
      ? `<div class="bar">${piece}<div class="bar-info"><div class="bar-top">
           <span class="name">${esc(me.name)}</span>
           ${me.easy ? '<span class="young-badge" title="Young player: easier questions" aria-label="Young player">🌱</span>' : ''}
           ${this.view?.rules ? '<button class="btn small rules-btn" data-rules title="How to play" aria-label="How to play">📖</button>' : ''}
           <button class="btn small reload" data-reload title="Stuck? Reload this page: you stay in the game" aria-label="Reload">↻</button>
         </div>${meta ? `<div class="bar-meta">${meta}</div>` : ''}</div></div>`
      : '';
    return `<div class="player${cls ? ' ' + cls : ''}">${bar}${this.slicesHtml(this.view?.slices)}<div class="content">${inner}</div>${after}</div><div id="connBanner"></div>`;
  },

  /* Triv Purs, the board game: the cake slices I've won, as the cherries on my piece. */
  slicesHtml(sl) {
    if (!sl) return '';
    const cells = sl.cats.map((c, i) => `<i class="${sl.have.includes(i) ? 'on' : ''}" style="--c:${c.color}" title="${esc(c.name)}">${c.icon}</i>`).join('');
    return `<div class="pslices"><span>🍰 ${sl.have.length} of ${sl.need}</span><span class="cb-cherries big">${cells}</span></div>`;
  },

  render() {
    const v = this.view;
    if (!v) return;
    clearInterval(this.countTimer);
    if (v.kind === 'lobby') this.renderLobby(v);
    else if (v.kind === 'choice') this.renderChoice(v);
    else if (v.kind === 'buzzer') this.renderBuzzer(v);
    else if (v.kind === 'roll') this.renderRoll(v);
    else if (v.kind === 'text') this.renderText(v);
    else if (v.kind === 'message' || !v.kind) this.renderMessage(v);
    else this.renderMessage({ emoji: '🔄', head: 'Please reload this page', text: 'The TV is showing something this phone doesn’t know about yet.' });
    this.renderBanner();
    this.dice3d(v.dice3d);
    if (v.kind === 'roll' && !v.rolling) { Shake.probe(); Shake.arm(); }
    else { Shake.disarm(); if (v.dice3d) Shake.probe(); else Shake.stopProbe(); }
    this.drawRules();
  },

  /* 📖 in the bar: this game's rules over the screen, on this phone only, until closed. */
  drawRules() {
    const r = this.view?.rules;
    if (!r) this.rulesOpen = false;
    let el = document.getElementById('rulesOverlay');
    if (!this.rulesOpen) { el?.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'rulesOverlay';
      el.className = 'dialog-overlay rules-overlay phone';
      el.addEventListener('click', e => {
        if (e.target === el || e.target.closest('[data-close-rules]')) { this.rulesOpen = false; this.drawRules(); }
      });
      document.body.appendChild(el);
    }
    const html = `<div class="dialog-box rules-box" role="dialog" aria-label="How to play">
        <div class="dialog-msg">📖 How to play</div>
        <div class="muted">${esc(r.title)}</div>
        ${rulesListHtml(r.list)}
        <div class="dialog-btns"><button class="pbig good" data-close-rules>✓ Got it</button></div>
      </div>`;
    if (el.innerHTML !== html) el.innerHTML = html;
  },

  /* Snakes & Questions: the 3D dice rolls on every phone, as on the TV. Three.js is only
     fetched once a Snakes screen arrives (the intro, a few seconds before the first roll). */
  dice3d(d) {
    if (!d) { Dice3D.hide(); return; }   // another game, or the menu: clear any dice away
    Dice3D.load();
    if (d.roll) Dice3D.roll(d.roll, d.value, 1100, { hold: true });
    else if (d.show) Dice3D.show(d.show);    // the result: keep showing it in 3D
    else if (d.idle) Dice3D.show(null);      // your turn: the dice waits to be tapped
    else Dice3D.hide();                      // a piece is moving: the dice has done its job
  },

  renderBanner() {
    const el = $('#connBanner');
    if (!el) return;
    el.innerHTML = this.connected || !this.view ? ''
      : '<div class="conn-banner">📡 Reconnecting to the TV… <button class="btn small" data-reload>↻ Reload</button></div>';
  },

  buttonsHtml(buttons) {
    return (buttons || []).map((b, i) =>
      `<button class="pbig ${b.style || ''}${b.off ? ` off${b.picked ? ' picked' : ''}` : ''}" data-btn="${i}"${b.off ? ' disabled' : ''}>${esc(b.label)}</button>`).join('');
  },

  renderMessage(v, standalone = false) {
    const isQ = !!(v.html && typeof v.text === 'string' && v.text.includes('sl-pq'));
    const header = isQ
      ? ((v.emoji || v.head) ? `<div class="head qtag">${v.emoji ? `<span class="qic">${v.emoji}</span>` : ''}${v.head ? `<span>${esc(v.head)}</span>` : ''}</div>` : '')
      : `${v.die ? `<div class="pdie huge">${dieSvg(v.die)}</div>` : v.emoji ? `<div class="emoji">${v.emoji}</div>` : ''}${v.head ? `<div class="head">${esc(v.head)}</div>` : ''}`;
    const inner = `
      <div class="bigmsg ${isQ ? 'qcard ' : ''}${v.mood || ''}">
        ${header}
        ${v.text ? `<div class="text ${v.html ? '' : 'pre'}">${v.html ? v.text : esc(v.text)}</div>` : ''}
        ${v.progress ? this.progressHtml(v.progress) : ''}
        ${v.standing ? `<div class="standing"><div>${esc(v.standing.points)}</div>${v.standing.place ? `<div class="place">${esc(v.standing.place)}</div>` : ''}</div>` : ''}
      </div>
      ${this.buttonsHtml(v.buttons)}`;
    const cls = isQ ? (v.buttons?.length ? 'phone-q has-btns' : 'phone-q') : '';
    // Correct / Wrong: a strip along the bottom is kept free for Undo, so nothing moves when
    // it appears. If the question is too long to fit, it stays scrolled where it was.
    const strip = cls.includes('has-btns') ? `<div class="undo-strip" role="status">${v.bar
      ? `<div class="judge-bar phone"><span>${esc(v.bar.text)}</span><button class="btn" data-btn="${v.buttons.length}">${esc(v.bar.button.label)}</button></div>` : ''}</div>` : '';
    const scrolled = v.bar ? $('.has-btns .content')?.scrollTop : 0;
    $('#app').innerHTML = standalone ? `<div class="player phone-entry"><div class="content">${inner}</div></div><div id="connBanner"></div>` : this.shell(inner, cls, strip);
    if (scrolled) $('.content').scrollTop = scrolled;
    this.currentButtons = [...(v.buttons || []), ...(v.bar ? [v.bar.button] : [])];
  },

  /* Triv Purs: my points in each category, and the slices of cake I've won. */
  progressHtml(pr) {
    const cells = pr.cats.map(c => {
      const d = c.delta ? `<span class="pp-delta ${c.delta < 0 ? 'neg' : ''}">${c.delta > 0 ? '+' : '−'}${Math.abs(c.delta)}</span>` : '';
      if (c.won) return `<div class="pp-cell won ${c.hl ? 'hl' : ''}" style="background:${c.color}"><span class="ic">${c.icon}</span><b>🍰</b>${d}</div>`;
      const w = Math.max(0, Math.min(100, (100 * c.pts) / pr.need));
      return `<div class="pp-cell ${c.hl ? 'hl' : ''}"><div class="pp-fill" style="height:${w}%;background:${c.color}"></div><span class="ic">${c.icon}</span><b>${c.pts < 0 ? '−' + -c.pts : c.pts}<small>/${pr.need}</small></b>${d}</div>`;
    }).join('');
    return `<div class="pprog"><div class="pp-head">🍰 ${pr.have} of ${pr.target} slices of cake</div><div class="pp-row">${cells}</div></div>`;
  },

  /* Phone lobby: matches the TV's grouped coloured cards and glossy mode pills,
     without the large illustrations. Single-mode cards can be tapped anywhere;
     multi-mode cards require tapping one of their mode buttons. */
  renderLobby(v) {
    const cards = (v.games || []).map(g => {
      const modes = g.modes || [];
      const whole = modes.length === 1 ? ` data-game-val="${esc(modes[0].value)}"` : '';
      const btns = modes.map(m =>
        `<button type="button" class="plobby-btn" data-game-val="${esc(m.value)}" title="${esc(m.title)}" aria-label="${esc(g.title)} – ${esc(m.label)}">${esc(m.label)}</button>`
      ).join('');
      return `<div class="plobby-card" data-art="${esc(g.art)}"${whole}>
        <div class="plobby-top">
          <span class="plobby-icon" aria-hidden="true">${esc(g.emoji)}</span>
          <div class="plobby-txt">
            <div class="t">${esc(g.title)}</div>
            <div class="d">${esc(g.desc)}</div>
          </div>
        </div>
        <div class="plobby-btns">${btns}</div>
      </div>`;
    }).join('');
    $('#app').innerHTML = this.shell(`
      <div class="plobby-header">
        ${v.title ? `<div class="plobby-head">${esc(v.title)}</div>` : ''}
        ${v.prompt ? `<div class="plobby-sub">${esc(v.prompt)}</div>` : ''}
      </div>
      <div class="plobby-list">${cards}</div>
      ${v.install ? InstallHelp.buttonHtml() : ''}`, 'phone-lobby');
    this.currentButtons = [];
  },

  renderChoice(v) {
    const opts = v.options.map((o, i) => {
      const st = o.style != null ? ANSWER_STYLES[o.style % ANSWER_STYLES.length] : null;
      const bg = o.color || st?.color || '#455a64';
      const fg = o.textColor || st?.text || '#fff';
      const sym = o.sym ?? st?.sym ?? '';
      const sel = v.selected != null && v.selected === o.value;
      return `<button class="pbtn ${sel ? 'sel' : ''}" data-opt="${i}" style="background-color:${bg};color:${fg}" ${o.disabled ? 'disabled' : ''}>
        ${sym ? `<span class="sym">${esc(sym)}</span>` : ''}
        <span class="lbl">${esc(o.label)}${o.note ? `<span class="pnote">${esc(o.note)}</span>` : ''}</span>
      </button>`;
    }).join('');
    $('#app').innerHTML = this.shell(`
      ${v.die ? `<div class="pdie huge ${v.compact ? 'short' : ''}">${dieSvg(v.die)}</div>` : ''}
      ${v.title ? `<div class="title">${esc(v.title)}</div>` : ''}
      ${v.prompt ? `<div class="prompt">${esc(v.prompt)}</div>` : ''}
      ${v.countdown ? '<div class="countdown-bar"><div id="countFill"></div><span><b id="countNum"></b>&nbsp;seconds left</span></div>' : ''}
      ${v.note && v.layout === 'letters' ? `<div class="note">${esc(v.note)}</div>` : ''}
      <div class="pbtns ${v.layout === 'list' ? 'list' : v.layout === 'letters' ? 'letters' : 'grid'} ${v.compact ? 'many' : ''}">${opts}</div>
      ${v.note && v.layout !== 'letters' ? `<div class="note">${esc(v.note)}</div>` : ''}
      ${this.buttonsHtml(v.buttons)}
      ${v.install ? InstallHelp.buttonHtml() : ''}`, v.compact ? 'phone-compact' : '');
    this.currentButtons = v.buttons || [];
    if (v.countdown) this.startCountdown(v.countdown);
  },

  /* A 10-second countdown. The TV keeps the official time and sends what's left of it
     (c.left) each time it sends the screen; this is just so you can see it.
     Remembered across a reload, for a TV that doesn't send c.left. */
  startCountdown(c) {
    if (c.left != null) {
      this.countId = c.id;
      this.countEnd = Date.now() + c.left;
      idStore.set('bdg-countdown', { id: c.id, end: this.countEnd });
    } else if (this.countId !== c.id) {
      const saved = idStore.get('bdg-countdown', null);
      this.countId = c.id;
      this.countEnd = saved?.id === c.id ? saved.end : Date.now() + c.ms;
      idStore.set('bdg-countdown', { id: c.id, end: this.countEnd });
    }
    const tick = () => {
      const left = Math.max(0, this.countEnd - Date.now());
      const fill = $('#countFill'), num = $('#countNum');
      if (!fill) return clearInterval(this.countTimer);
      fill.style.width = `${(100 * left) / c.ms || 0}%`;
      fill.classList.toggle('low', left < 3500);
      num.textContent = `${Math.ceil(left / 1000)}`;
    };
    tick();
    clearInterval(this.countTimer);
    this.countTimer = setInterval(tick, 100);
  },

  /* The whole screen is one big buzzer. */
  renderBuzzer(v) {
    $('#app').innerHTML = this.shell(`
      ${v.title ? `<div class="title">${esc(v.title)}</div>` : ''}
      ${v.prompt ? `<div class="prompt small">${esc(v.prompt)}</div>` : ''}
      ${v.sub ? `<div class="note">${esc(v.sub)}</div>` : ''}
      <div class="buzz-split">
        <button class="buzzer" data-buzz${v.locked ? ' disabled' : ''}>🔔<span>${v.locked ? 'WAIT…' : 'BUZZ!'}</span>${v.buzzSub ? `<small>${esc(v.buzzSub)}</small>` : ''}</button>
        ${(v.buttons || []).map((b, i) => `<button class="safe-btn" data-btn="${i}">${esc(b.label)}${b.sub ? `<small>${esc(b.sub)}</small>` : ''}</button>`).join('')}
      </div>`);
    this.currentButtons = v.buttons || [];
  },

  shakeBarHtml() {
    const mode = Shake.uiMode();
    if (mode === 'enable') return '<button type="button" class="linkbtn shake-btn" data-shake="on">📳 Turn on shake to roll</button>';
    if (mode === 'on') return '<button type="button" class="linkbtn shake-btn is-on" data-shake="off">📳 Shake is on · Turn off</button>';
    if (mode === 'denied') return '<div class="note shake-denied">Shake permission was declined — tap the button to roll.</div>';
    return '';
  },

  updateShakeUi() {
    if (this.view?.kind !== 'roll' || this.view.rolling) return;
    const roll = $('[data-roll]');
    if (!roll || roll.disabled) return;
    const lbl = $('[data-roll-label]', roll);
    if (lbl) lbl.textContent = Shake.active() ? '🎲 Shake or tap to roll' : '🎲 Tap to roll';
    const bar = $('#shakeBar');
    if (bar) bar.innerHTML = this.shakeBarHtml();
    Dice3D.kick();
  },

  pulseRoll() {
    const roll = $('[data-roll]');
    if (!roll || roll.disabled) return;
    roll.classList.add('shaking');
    clearTimeout(this.shakePulseTimer);
    this.shakePulseTimer = setTimeout(() => $('[data-roll]')?.classList.remove('shaking'), 420);
    if (navigator.vibrate) navigator.vibrate(20);
  },

  triggerRoll() {
    const v = this.view;
    const roll = $('[data-roll]');
    if (!roll || roll.disabled || v?.kind !== 'roll' || v.rolling) return;
    clearTimeout(this.shakePulseTimer);
    roll.classList.remove('shaking');
    roll.classList.add('rolling');
    roll.disabled = true;
    const lbl = $('[data-roll-label]', roll);
    if (lbl) lbl.textContent = 'Rolling…';
    Shake.disarm();
    if (navigator.vibrate) navigator.vibrate([40, 30, 40]);
    // No rattle here: the TV plays it, and both at once sounds like an echo.
    this.send(v.action, 'roll');
  },

  /* Snakes & Questions & Trivial Pursuit: the whole screen is a dice to tap or shake. */
  renderRoll(v) {
    if (!v.rolling && document.activeElement?.matches?.('input, textarea')) document.activeElement.blur();
    const flick = v.rolling && !Dice3D.ready;   // no 3D on this phone: flick through flat faces instead
    const label = v.rolling ? 'Rolling…' : (Shake.active() ? '🎲 Shake or tap to roll' : '🎲 Tap to roll');
    $('#app').innerHTML = this.shell(`
      ${v.title ? `<div class="title" style="font-size:1.5em">${esc(v.title)}</div>` : ''}
      <button class="rollbtn ${v.rolling ? 'rolling' : ''}" data-roll ${v.rolling ? 'disabled' : ''}>
        <span class="pdie">${dieSvg(flick ? 1 + Math.floor(Math.random() * 6) : null)}</span>
        <span data-roll-label>${label}</span></button>
      ${v.rolling ? '' : `<div class="shake-bar" id="shakeBar">${this.shakeBarHtml()}</div>`}
      ${v.prompt ? `<div class="note">${esc(v.prompt)}</div>` : ''}`);
    this.currentButtons = [];
    if (flick) {
      this.countTimer = setInterval(() => {
        const d = $('.rollbtn.rolling .pdie');
        if (!d) return clearInterval(this.countTimer);
        d.innerHTML = dieSvg(1 + Math.floor(Math.random() * 6));
      }, 90);
    }
  },

  renderText(v) {
    // Keep whatever the player was typing if the screen refreshes.
    const old = $('#textIn');
    if (old) this.draft = old.value;
    const helpers = (v.helpers || []).map((h, i) => {
      const st = ANSWER_STYLES[(h.style ?? i) % ANSWER_STYLES.length];
      return `<button class="pbtn" data-helper="${i}" style="background-color:${st.color};color:${st.text}">
        <span class="sym">${st.sym}</span><span class="lbl">${esc(h.label)}</span></button>`;
    }).join('');
    $('#app').innerHTML = this.shell(`
      ${v.title ? `<div class="title">${esc(v.title)}</div>` : ''}
      ${v.word ? `<div class="bluff-word" style="font-size:2.2em">${esc(v.word)}</div>` : ''}
      <form id="textForm" style="display:flex;flex-direction:column;gap:12px">
        <label class="prompt" for="textIn">${esc(v.prompt)}</label>
        <textarea id="textIn" class="textanswer" maxlength="140" placeholder="${esc(v.placeholder || '')}">${esc(this.draft)}</textarea>
        <button class="pbig" type="submit">Send my bluff ✔</button>
      </form>
      ${helpers ? `<div class="or">${esc(v.helpersTitle || 'Or choose one:')}</div><div class="pbtns list">${helpers}</div>` : ''}`);
    $('#textForm').addEventListener('submit', e => {
      e.preventDefault();
      const text = $('#textIn').value.trim();
      if (!text) { $('#textIn').focus(); return; }
      this.draft = '';
      this.send(v.action, { text });
    });
    $('#textIn').addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#textForm').requestSubmit(); }
    });
    this.currentButtons = [];
  },

  bindUi() {
    // Buzz on touch-down rather than on release: every millisecond counts.
    $('#app').addEventListener('pointerdown', e => {
      const b = e.target.closest('[data-buzz]');
      if (!b || this.view?.kind !== 'buzzer' || this.view.locked) return;
      e.preventDefault();
      b.classList.add('pressed');
      if (navigator.vibrate) navigator.vibrate(60);
      this.buzzedAt = Date.now();
      this.send(this.view.action, 'buzz');
    });
    $('#app').addEventListener('click', e => {
      // ↻: a phone that seems stuck. Reloading keeps its player id, so it rejoins as itself.
      if (e.target.closest('[data-reload]')) { location.reload(); return; }
      if (e.target.closest('[data-rules]')) { this.rulesOpen = !this.rulesOpen; this.drawRules(); return; }
      const v = this.view;
      const game = e.target.closest('[data-game-val]');
      if (game && v?.kind === 'lobby') {
        if (navigator.vibrate) navigator.vibrate(30);
        this.send(v.action, game.dataset.gameVal);
        return;
      }
      const shakeBtn = e.target.closest('[data-shake]');
      if (shakeBtn && v?.kind === 'roll' && !v.rolling) {
        if (shakeBtn.dataset.shake === 'on') Shake.enable();
        else Shake.disable();
        return;
      }
      const roll = e.target.closest('[data-roll]');
      if (roll && v?.kind === 'roll' && !v.rolling) {
        this.triggerRoll();
        return;
      }
      const opt = e.target.closest('[data-opt]');
      if (opt && v?.kind === 'choice') {
        // The finger that pressed the buzzer mustn't also tap a letter that appears under it.
        if (v.layout === 'letters' && Date.now() - (this.buzzedAt || 0) < 400) return;
        const o = v.options[+opt.dataset.opt];
        if (!o || o.disabled) return;
        // Show the selection immediately, before the TV confirms.
        document.querySelectorAll('.pbtn.sel').forEach(b => b.classList.remove('sel'));
        opt.classList.add('sel');
        if (navigator.vibrate) navigator.vibrate(30);
        this.send(v.action, o.value);
        return;
      }
      const helper = e.target.closest('[data-helper]');
      if (helper && v?.kind === 'text') {
        const h = v.helpers[+helper.dataset.helper];
        this.draft = '';
        this.send(v.action, h.value);
        return;
      }
      const btn = e.target.closest('[data-btn]');
      if (btn) {
        const b = this.currentButtons[+btn.dataset.btn];
        if (!b) return;
        if (b.action === '__rejoin') { this.leave(); this.renderJoin(); return; }
        if (b.action === '__reload') { location.reload(); return; }
        if (b.action === '__takeBack') { this.join(); return; }
        if (b.action === '__claimYes' && this.claim) {
          // Take on their player id, and connect again as them.
          this.pid = String(this.claim.pid);
          idStore.set('bdg-pid', this.pid);
          // Keep their name exactly ("Ben", not the "ben" typed): trophies are kept by name.
          this.name = cleanName(this.claim.name) || this.name;
          idStore.set('bdg-name', this.name);
          this.claim = null;
          this.renderMessage({ emoji: '📡', head: 'Joining again…', text: '' }, true);
          this.net?.reconnect();
          return;
        }
        if (b.action === '__claimNo') {
          this.fresh = true;
          this.claim = null;
          this.renderMessage({ emoji: '📡', head: 'Joining…', text: '' }, true);
          this.hello();
          return;
        }
        if (b.action === '__hello') {
          this.removed = false;
          this.lastPong = Date.now();
          this.renderMessage({ emoji: '📡', head: 'Joining again…', text: '' }, true);
          if (this.net?.isOpen()) this.hello(); else this.net?.reconnect();
          return;
        }
        this.send(b.action, b.value);
      }
    });
    // Laptop keyboard shortcuts: 1–8 or A–H choose an answer; Enter presses the main button.
    document.addEventListener('keydown', e => {
      if (e.target.matches('input, textarea, select')) return;
      // Leave Ctrl/Cmd/Alt shortcuts (Cmd+R…) to the browser, and don't press buttons
      // hidden behind the Home Screen help or a dialog box.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.getElementById('installHelp') || document.getElementById('dialog')) return;
      const v = this.view;
      if (!v) return;
      if (v.kind === 'roll' && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        $('[data-roll]')?.click();
        return;
      }
      // Space or Enter on a focused button (Play it safe) presses that button, not the buzzer.
      const onButton = e.target.closest('button, a') && !e.target.closest('[data-buzz]');
      if (v.kind === 'buzzer' && (e.key.toLowerCase() === 'b' || ((e.key === ' ' || e.key === 'Enter') && !onButton))) {
        e.preventDefault();
        if (v.locked) return;  // the question is still being read
        $('[data-buzz]')?.classList.add('pressed');
        this.send(v.action, 'buzz');
        return;
      }
      if (v.kind === 'choice') {
        let idx = -1;
        if (v.layout === 'letters') {
          if (/^[a-z]$/i.test(e.key)) idx = v.options.findIndex(o => o.value === e.key.toUpperCase());
        } else if (/^[1-8]$/.test(e.key)) idx = +e.key - 1;
        else if (/^[a-hA-H]$/.test(e.key)) {
          // A lettered option (the board game's squares) by its letter; otherwise A–D are the grid's answers in order.
          const L = e.key.toUpperCase();
          idx = v.options.findIndex(o => o.sym === L);
          if (idx < 0 && v.layout === 'grid') idx = L.charCodeAt(0) - 65;
        }
        const el = idx >= 0 && document.querySelector(`[data-opt="${idx}"]`);
        if (el) { el.click(); e.preventDefault(); }
      }
      if (e.key === 'Enter' && !e.target.matches('button')) { // a focused button presses itself
        const b = document.querySelector('[data-btn="0"]');
        if (b) { b.click(); e.preventDefault(); }
      }
    });
  },
};
