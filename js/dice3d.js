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
    // Where the dice lands on the screen with the view straight on, so aim() can shift it.
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    const v = new this.T.Vector3(0, this.SIZE / 2, 0).project(this.camera);
    Object.assign(this, { w, h, cx: (v.x + 1) / 2 * w, cy: (1 - v.y) / 2 * h });
    this.aim(true);
    if (this.raf && this.roll_) this.draw();   // only while it's showing
  },

  /* Shift the view so the landing spot is over the page's picture of the dice (AIM),
     gliding there if the picture moves (the result screen arrives mid-roll). */
  aim(snap) {
    if (!this.camera) return;
    let tx = 0, ty = 0;
    const b = document.querySelector(this.AIM)?.getBoundingClientRect();
    if (b?.width) { tx = b.left + b.width / 2 - this.cx; ty = b.top + b.height / 2 - this.cy; }
    if (snap || this.ox == null) { this.ox = tx; this.oy = ty; }
    else { this.ox += (tx - this.ox) * 0.2; this.oy += (ty - this.oy) * 0.2; }
    if (Math.abs(this.ox) < 0.5 && Math.abs(this.oy) < 0.5) this.camera.clearViewOffset();
    else this.camera.setViewOffset(this.w, this.h, -this.ox, -this.oy, this.w, this.h);
    this.camera.updateProjectionMatrix();
  },

  /*
   * Roll to land on value. id says which roll this is: asking again with the same
   * id (the TV redraws several times during a roll) carries on rather than restarting.
   */
  roll(id, value, ms = 1100) {
    if (!this.ready || (this.roll_ && this.roll_.id === id)) return;
    const face = this.FACES.indexOf(+value);
    if (face < 0) return;
    const T = this.T, up = new T.Vector3(0, 1, 0);
    // Turn the dice so that face points up, then a little about the vertical for a natural look.
    const final = new T.Quaternion().setFromUnitVectors(new T.Vector3(...this.NORMALS[face]), up);
    final.premultiply(new T.Quaternion().setFromAxisAngle(up, (Math.random() - 0.5) * 0.7));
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
    this.roll_ = { id, t: 0, last: 0, ms, final, start, axis, turns, doneAt: 0 };
    this.cv.classList.remove('fade');
    this.cv.classList.add('on');
    // While it rolls, the page hides its own flat picture of the result (see style.css).
    document.body.classList.add('dice3d-on');
    this.resize();                // the layer was hidden, so it may not have been measured at this size (also aims it)
    this.die.visible = false;     // until its first frame, so it doesn't flash where the last roll ended
    // Whatever happens to the frames, never stay up longer than this.
    clearTimeout(this.safety);
    this.safety = setTimeout(() => this.stop(), ms * 3 + this.HOLD + 400);
    if (!this.raf) this.tick();
  },

  /* Fade the dice out now (the game has moved on). */
  hide() {
    if (!this.raf || !this.roll_ || this.roll_.hiding) return;
    this.roll_.hiding = true;
    this.cv.classList.add('fade');
    document.body.classList.remove('dice3d-on');
    clearTimeout(this.safety);
    this.safety = setTimeout(() => this.stop(), 400);
  },

  stop() {
    clearTimeout(this.safety);
    this.cv?.classList.remove('on', 'fade');
    document.body.classList.remove('dice3d-on');
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  },

  tick() {
    this.raf = requestAnimationFrame(now => {
      const r = this.roll_;
      if (!r) { this.raf = 0; return; }
      if (r.t < r.ms) {
        if (r.last) r.t = Math.min(r.ms, r.t + Math.min(this.STEP, now - r.last));
        r.last = now;
        if (r.t >= r.ms) r.doneAt = now;
      } else if (!r.hiding && now - r.doneAt > this.HOLD) this.hide();
      this.draw();
      this.tick();
    });
  },

  draw() {
    const r = this.roll_, s = this.SIZE;
    const land = r.ms * this.LAND;
    const p = Math.min(1, r.t / land);
    const e = 1 - Math.pow(1 - p, 3);                 // ease out: fast, then slowing
    const d = this.die;
    d.position.copy(r.start).multiplyScalar(1 - e);
    // Dropped in from above, with bounces that get smaller.
    d.position.y = s / 2 + 3.2 * Math.abs(Math.cos(p * Math.PI * 2.5)) * Math.pow(1 - p, 2.2);
    d.quaternion.setFromAxisAngle(r.axis, r.turns * (1 - e)).multiply(r.final);
    // A little squash when it lands, then a pop to show the result.
    const after = (r.t - land) / 180;
    const k = after > 0 && after < 1 ? Math.sin(after * Math.PI) : 0;
    d.scale.set(1 + 0.1 * k, 1 + 0.1 * k, 1 + 0.1 * k);
    d.visible = true;
    this.aim();
    this.renderer.render(this.scene, this.camera);
  },
};
