/*
 * A 3D dice for Snakes & Questions, drawn with Three.js, on the TV and the phones.
 *
 * Three.js (vendor/three-dice.min.js, about 540 KB) is only downloaded once a
 * Snakes game starts: by the TV, and by each phone when the game's first screen
 * reaches it. If it can't load, or the device has no WebGL 2 (or loses it), Dice3D.ready
 * is false and the game shows the flat dice picture instead.
 *
 * The roll is scripted, not simulated: the dice is already turned to land on the
 * number the game rolled, then spun back along its path so that it tumbles in,
 * bounces and settles showing that number on top. It lives in its own layer over
 * the whole screen, outside the part the host redraws, so redraws don't stop it.
 */
const Dice3D = {
  V: (document.currentScript?.src.match(/[?&]v=([^&]+)/) || [])[1] || '',
  state: 'idle',   // idle → loading → ready, or failed
  error: '',       // why it failed, in words (shown on 3d-test.html)
  onState: null,   // optional: called when the state changes
  get ready() { return this.state === 'ready'; },
  setState(st) { if (this.state !== st) { this.state = st; this.onState?.(); } },

  /* Fetch Three.js and build the scene once. Safe to call more than once. */
  load() {
    if (this.state !== 'idle') return;
    this.state = 'loading';
    const s = document.createElement('script');
    // The same ?v= this file was loaded with (from index.html or 3d-test.html), so a new version fetches it afresh.
    s.src = `vendor/three-dice.min.js?v=${this.V}`;
    const fail = why => { this.error = why; console.warn('3D dice unavailable:', why); this.setState('failed'); };
    // If the file downloads but the browser can't run it, keep the browser's own error message.
    const onErr = e => { if ((e.filename || '').includes('three-dice')) this.scriptError = e.message; };
    window.addEventListener('error', onErr);
    s.onload = () => {
      window.removeEventListener('error', onErr);
      try { this.init(); this.setState('ready'); } catch (e) { fail(e.message || String(e)); }
    };
    s.onerror = () => {
      window.removeEventListener('error', onErr);
      fail(this.scriptError ? `this browser couldn't run Three.js (${this.scriptError})` : "couldn't download Three.js (vendor/three-dice.min.js)");
    };
    document.head.append(s);
  },

  SIZE: 1.5,       // the dice's width in the scene
  LAND: 0.82,      // landing point, as a share of the roll's length
  HOLD: 900,       // ms to keep showing the result after the roll's length
  STEP: 50,        // the most the tumble moves on in one frame, in ms (see tick)
  // On a phone the dice lands on the page's own picture of it (the dice in the roll
  // button, then the big result dice), not in the middle of the screen over the
  // buttons. The TV has neither, so there it lands in the middle.
  AIM: '.player .pdie.huge, .player .rollbtn .pdie',

  init() {
    const T = window.THREE;
    if (!T) throw new Error(`this browser couldn't run Three.js${this.scriptError ? ` (${this.scriptError})` : ' (it may be too old)'}`);
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });   // throws without WebGL
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    // Three.js sets display:block on its canvas, which beats any class, so show and
    // hide a wrapper around it instead.
    const cv = document.createElement('div');
    cv.className = 'dice3d';
    cv.setAttribute('aria-hidden', 'true');
    cv.append(renderer.domElement);
    document.body.append(cv);
    // A phone that locks or switches apps can lose the GPU. Go back to the flat dice
    // until it comes back (preventDefault lets it come back).
    renderer.domElement.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      this.stop();
      if (this.state === 'ready') this.setState('lost');
    });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      if (this.state === 'lost') this.setState('ready');
    });

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(30, 1, 0.1, 100);
    camera.position.set(0, 10.5, 7.5);
    camera.lookAt(0, 0.4, -0.6);

    scene.add(new T.HemisphereLight(0xffffff, 0x51606e, 2.0));
    const sun = new T.DirectionalLight(0xffffff, 2.4);
    sun.position.set(-3, 11, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 });
    sun.shadow.radius = 6;
    scene.add(sun);

    const floor = new T.Mesh(new T.PlaneGeometry(60, 60), new T.ShadowMaterial({ opacity: 0.45 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Faces in BoxGeometry's order (+x, −x, +y, −y, +z, −z). Opposite faces add up to 7.
    this.FACES = [3, 4, 2, 5, 1, 6];
    this.NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const mats = this.FACES.map(n => new T.MeshStandardMaterial({ map: this.faceTexture(T, n, renderer), roughness: 0.32, metalness: 0 }));
    const die = new T.Mesh(new T.RoundedBoxGeometry(this.SIZE, this.SIZE, this.SIZE, 6, this.SIZE * 0.16), mats);
    die.castShadow = true;
    scene.add(die);

    Object.assign(this, { T, renderer, scene, camera, die, cv });
    this.resize();
    window.addEventListener('resize', () => this.resize());
    // A phone page that scrolls moves the dice picture: follow it.
    window.addEventListener('scroll', () => { if (this.showing()) this.kick(); }, { passive: true });
    // Prepare the shaders now, so the first roll doesn't stall while the GPU gets ready.
    renderer.compile(scene, camera);
    renderer.render(scene, camera);
  },

  /* A dice face as a texture: matches the flat dice picture (dieSvg in common.js). */
  faceTexture(T, n, renderer) {
    const S = 256, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(S * 0.4, S * 0.35, S * 0.1, S / 2, S / 2, S * 0.75);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, '#e9e6df');
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
    const P = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[26, 26], [50, 50], [74, 74]],
      4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
      6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]] }[n];
    for (const [x, y] of P) {
      const px = x / 100 * S, py = y / 100 * S, r = (n === 1 ? 12 : 9.5) / 100 * S;
      const pip = g.createRadialGradient(px - r * 0.3, py - r * 0.3, r * 0.1, px, py, r);
      pip.addColorStop(0, n === 1 ? '#e0453f' : '#3a3a3a');
      pip.addColorStop(1, n === 1 ? '#9e1c18' : '#0d0d0d');
      g.fillStyle = pip;
      g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
    }
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return tex;
  },

  resize() {
    if (!this.renderer) return;
    // The layer's own size (it fills the screen): on a phone, window.innerHeight and
    // 100vh can differ while the browser's toolbars come and go.
    const w = this.cv.clientWidth || window.innerWidth, h = this.cv.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // On a tall screen (a phone) widen the view less than the screen narrows, so the
    // dice stays a good size: it then fills about a third of the phone's width.
    this.camera.fov = w / h < 1 ? 30 / Math.max(0.75, w / h) : 30;
    // Where the dice lands on the screen, and how wide it looks there, with the view
    // straight on and not zoomed, so aim() can move and size it.
    this.camera.zoom = 1;
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    const T = this.T, s = this.SIZE, px = v => [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h];
    const [cx, cy] = px(new T.Vector3(0, s / 2, 0).project(this.camera));
    const [x1] = px(new T.Vector3(-s / 2, s, s / 2).project(this.camera));
    const [x2] = px(new T.Vector3(s / 2, s, s / 2).project(this.camera));
    Object.assign(this, { w, h, cx, cy, dpx: Math.abs(x2 - x1) || 1 });
    this.aim(true);
    if (this.showing()) this.draw();
  },

  showing() { return !!this.roll_ && !!this.cv?.classList.contains('on'); },

  /* On a phone, move and size the view so the dice sits over the page's own picture
     of it (AIM), gliding there when the picture moves (the result screen arrives
     mid-roll). With no picture (the TV) it lands in the middle at its own size.
     Returns true once it has got there. */
  aim(snap) {
    if (!this.camera || !this.w) return true;
    let tx = this.cx, ty = this.cy, tz = 1;
    const b = document.querySelector(this.AIM)?.getBoundingClientRect();
    const o = !b?.width && this.roll_?.over && document.querySelector(this.roll_.over)?.getBoundingClientRect();
    if (b?.width) {
      tx = b.left + b.width / 2; ty = b.top + b.height / 2;
      tz = Math.min(3, Math.max(0.5, b.width * 0.62 / this.dpx));   // its sides show too, so a little smaller than the picture
    } else if (o?.width) {
      tx = o.left + o.width / 2; ty = o.top + o.height / 2;       // the TV: the middle of the board, not of the screen
    }
    if (snap || this.ax == null) Object.assign(this, { ax: tx, ay: ty, az: tz });
    else { this.ax += (tx - this.ax) * 0.2; this.ay += (ty - this.ay) * 0.2; this.az += (tz - this.az) * 0.2; }
    const there = Math.abs(tx - this.ax) < 0.5 && Math.abs(ty - this.ay) < 0.5 && Math.abs(tz - this.az) < 0.005;
    if (there) Object.assign(this, { ax: tx, ay: ty, az: tz });
    // Zoom scales the picture about the middle of the screen; then shift it onto the target.
    const z = this.az, ox = this.w / 2 + (this.cx - this.w / 2) * z - this.ax, oy = this.h / 2 + (this.cy - this.h / 2) * z - this.ay;
    this.camera.zoom = z;
    if (Math.abs(ox) < 0.5 && Math.abs(oy) < 0.5) this.camera.clearViewOffset();
    else this.camera.setViewOffset(this.w, this.h, ox, oy, this.w, this.h);
    this.camera.updateProjectionMatrix();
    return there;
  },

  /* The quaternion that turns face value to the top, a little turned about the vertical. */
  facing(value) {
    const T = this.T, up = new T.Vector3(0, 1, 0);
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(...this.NORMALS[this.FACES.indexOf(+value)]), up);
    return q.premultiply(new T.Quaternion().setFromAxisAngle(up, (Math.random() - 0.5) * 0.7));
  },

  /* Put the layer up (the page hides its own flat picture of the dice: see style.css). */
  open() {
    clearTimeout(this.safety);
    this.cv.classList.remove('fade');
    this.cv.classList.add('on');
    document.body.classList.add('dice3d-on');
    this.resize();                // the layer was hidden, so it may not have been measured at this size (also aims it)
  },

  /*
   * Roll to land on value. id says which roll this is: asking again with the same
   * id (the TV redraws several times during a roll) carries on rather than restarting.
   * hold: stay up once it has landed (a phone, until show() or hide() says otherwise);
   * without it, the dice fades out by itself stay ms after landing (the TV).
   * over: a selector (the TV's board) to land over the middle of, rather than the screen's.
   * until: once landed, fade out as soon as this says so (the voice starting), if before stay.
   */
  roll(id, value, ms = 1100, { hold = false, stay = this.HOLD, over = null, until = null } = {}) {
    if (!this.ready || (this.roll_ && this.roll_.id === id)) return;
    if (this.FACES.indexOf(+value) < 0) return;
    const T = this.T, up = new T.Vector3(0, 1, 0);
    const final = this.facing(value);
    // On the TV, come in from the bottom left or bottom right, rolling towards the middle.
    // On a phone (it has a dice picture to aim at), spin and bounce on the spot instead.
    const inPlace = !!document.querySelector(this.AIM);
    const side = Math.random() < 0.5 ? -1 : 1;
    const start = inPlace ? new T.Vector3()
      : new T.Vector3(side * (6.5 + Math.random()), 0, 2.2 + Math.random() * 1.2);
    const dir = inPlace ? new T.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize()
      : start.clone().negate().normalize();
    const axis = new T.Vector3().crossVectors(up, dir)
      .add(new T.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(0.5)).normalize();
    const turns = start.length() / (this.SIZE * 0.5) + Math.PI * (inPlace ? 3 + Math.random() : 1 + Math.random());
    // t is the tumble's own clock. It only moves on when a frame is drawn, and by at
    // most STEP ms a frame, so if the computer stalls (an old laptop redrawing the
    // board) the dice slows down for a moment rather than skipping to where it lands.
    // Once it has landed, the pause and fade-out go by the real clock.
    this.roll_ = { id, value: +value, t: 0, last: 0, ms, final, start, axis, turns, doneAt: 0, hold, stay, over, until };
    this.open();
    this.die.visible = false;     // until its first frame, so it doesn't flash where the last roll ended
    // Whatever happens to the frames, never stay up longer than this.
    if (!hold) this.safety = setTimeout(() => this.stop(), ms * 3 + stay + 400);
    this.kick();
  },

  /*
   * A phone: show the dice still, value on top, over the page's picture of it, and
   * leave it there. value null: the dice waiting to be rolled, turning slowly.
   * If a roll to that value is under way or has landed, let it be and keep it up.
   */
  show(value) {
    if (!this.ready) return;
    const r = this.roll_, idle = value == null;
    if (r && !r.hiding && this.showing() && (idle ? r.idle : !r.idle && r.value === +value)) {
      r.hold = true;
      clearTimeout(this.safety);
      this.kick();               // the page was redrawn: aim at the picture again
      return;
    }
    if (!idle && this.FACES.indexOf(+value) < 0) return;
    const T = this.T;
    // The waiting dice leans towards you, so three faces show.
    // (vendor/three-dice.min.js is a cut-down Three.js: no Euler, so two turns about axes.)
    const final = idle ? new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), 0.62)
      .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), 0.78)) : this.facing(value);
    this.roll_ = { id: idle ? 'idle' : `show-${value}`, idle, value: idle ? null : +value, t: 1000, ms: 1000, doneAt: 0,
      final, start: new T.Vector3(), axis: new T.Vector3(0, 1, 0), turns: 0, hold: true, born: performance.now() };
    this.open();
    this.kick();
  },

  kick() { if (!this.raf) this.tick(); },

  /* Nudge the waiting dice in response to gentle phone motion before a roll triggers. */
  jostle(x = 0, y = 0, z = 0) {
    if (!this.ready || !this.roll_?.idle) return;
    const mag = Math.hypot(x, y, z);
    if (mag < 2) return;
    const r = this.roll_, clamp = v => Math.max(-1, Math.min(1, v / 15));
    const energy = Math.min(1.5, Math.max(r.j?.energy || 0, mag / 12));
    r.j = {
      x: clamp(x), y: clamp(y), z: clamp(z),
      spin: r.j?.spin || 0,
      energy,
      prev: r.j && r.j.energy > 0.01 ? r.j.prev : performance.now(),
    };
    this.kick();
  },

  /* Fade the dice out now (the game has moved on). */
  hide() {
    if (!this.showing() || this.roll_.hiding) return;
    this.roll_.hiding = true;
    this.cv.classList.add('fade');
    document.body.classList.remove('dice3d-on');
    clearTimeout(this.safety);
    this.safety = setTimeout(() => this.stop(), 400);
    this.kick();
  },

  stop() {
    clearTimeout(this.safety);
    this.cv?.classList.remove('on', 'fade');
    document.body.classList.remove('dice3d-on');
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    // Forget the roll too: after a context restore, a leave/rejoin or a new game,
    // the same id must be allowed to roll again (roll() ignores a repeated id).
    this.roll_ = null;
  },

  tick() {
    this.raf = requestAnimationFrame(now => {
      this.raf = 0;
      const r = this.roll_;
      if (!r || !this.showing()) return;
      if (r.t < r.ms) {
        if (r.last) r.t = Math.min(r.ms, r.t + Math.min(this.STEP, now - r.last));
        r.last = now;
        if (r.t >= r.ms) r.doneAt = now;
      } else if (!r.hiding && !r.hold && (now - r.doneAt > (r.stay ?? this.HOLD) || (r.until && now - r.doneAt > 650 && r.until()))) this.hide();
      const there = this.draw(now);
      // A dice that has landed and is held still needs no more frames until something
      // changes (show() and resize draw again). The waiting dice keeps turning.
      if (r.idle || r.hiding || !r.hold || r.t < r.ms || !there) this.tick();
    });
  },

  draw(now = performance.now()) {
    const r = this.roll_, s = this.SIZE;
    const land = r.ms * this.LAND;
    const p = Math.min(1, r.t / land);
    const e = 1 - Math.pow(1 - p, 3);                 // ease out: fast, then slowing
    const d = this.die;
    d.position.copy(r.start).multiplyScalar(1 - e);
    // Dropped in from above, with bounces that get smaller.
    d.position.y = s / 2 + 3.2 * Math.abs(Math.cos(p * Math.PI * 2.5)) * Math.pow(1 - p, 2.2);
    d.quaternion.setFromAxisAngle(r.axis, r.turns * (1 - e)).multiply(r.final);
    // The waiting dice turns slowly about the vertical, and bobs a little.
    if (r.idle) {
      const T = this.T;
      const t = (now - r.born) / 1000;
      const j = r.j;
      let spin = t * 0.6 + (j?.spin || 0);
      if (j) {
        const dt = Math.min(0.05, Math.max(0, (now - (j.prev || now)) / 1000));
        j.prev = now;
        if (j.energy > 0.01) {
          j.spin += j.energy * dt * 10;
          j.energy *= Math.exp(-dt * 5.5);
          spin = t * 0.6 + j.spin;
          const eJ = j.energy;
          d.position.x += j.x * eJ * 0.25;
          d.position.z += j.z * eJ * 0.2;
          d.position.y += Math.abs(j.y) * eJ * 0.35;
          d.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), j.y * eJ * 0.35));
          d.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), -j.x * eJ * 0.35));
        }
      }
      d.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), spin));
      d.position.y += 0.08 * Math.sin(t * 2.2);
    }
    // A little squash when it lands, then a pop to show the result.
    const after = (r.t - land) / 180;
    const k = after > 0 && after < 1 ? Math.sin(after * Math.PI) : 0;
    d.scale.set(1 + 0.1 * k, 1 + 0.1 * k, 1 + 0.1 * k);
    d.visible = true;
    const there = this.aim();
    this.renderer.render(this.scene, this.camera);
    return there;
  },
};
