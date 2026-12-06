/*
 * A 3D dice for Snakes & Questions on the TV, drawn with Three.js.
 *
 * Only the TV loads Three.js (vendor/three-dice.min.js, about 540 KB), and only
 * once a Snakes game starts, so the phones never download it. If it can't load
 * or the laptop has no WebGL, Dice3D.ready stays false and the game shows the
 * flat dice picture as before.
 *
 * The roll is scripted, not simulated: the dice is already turned to land on the
 * number the game rolled, then spun back along its path so that it tumbles in,
 * bounces and settles showing that number on top. It lives in its own layer over
 * the whole screen, outside the part the host redraws, so redraws don't stop it.
 */
const Dice3D = {
  state: 'idle',   // idle → loading → ready, or failed
  error: '',       // why it failed, in words (shown on 3d-test.html)
  onState: null,   // optional: called when the state changes
  rolls: 0,        // how many rolls so far, for giving each roll its own id
  get ready() { return this.state === 'ready'; },

  /* Fetch Three.js and build the scene once. Safe to call more than once. */
  load() {
    if (this.state !== 'idle') return;
    this.state = 'loading';
    const s = document.createElement('script');
    s.src = 'vendor/three-dice.min.js?v=33';
    const fail = why => { this.error = why; console.warn('3D dice unavailable:', why); this.state = 'failed'; this.onState?.(); };
    s.onload = () => {
      try { this.init(); this.state = 'ready'; this.onState?.(); } catch (e) { fail(e.message || String(e)); }
    };
    s.onerror = () => fail("couldn't download Three.js (vendor/three-dice.min.js)");
    // If the file downloads but the browser can't run it, keep the browser's own error message.
    const onErr = e => { if ((e.filename || '').includes('three-dice')) this.scriptError = e.message; };
    window.addEventListener('error', onErr);
    s.addEventListener('load', () => window.removeEventListener('error', onErr));
    document.head.append(s);
  },

  SIZE: 1.5,       // the dice's width in the scene
  LAND: 0.82,      // landing point, as a share of the roll's length
  HOLD: 900,       // ms to keep showing the result after the roll's length
  STEP: 50,        // the most the tumble moves on in one frame, in ms (see tick)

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
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep the dice about the same size on a tall screen as a wide one.
    this.camera.fov = w / h < 1 ? 30 / Math.max(0.55, w / h) : 30;
    this.camera.updateProjectionMatrix();
    if (this.roll_) this.draw();
  },

  /*
   * Roll to land on value. id says which roll this is: asking again with the same
   * id (the TV redraws several times during a roll) carries on rather than restarting.
   */
  roll(id, value, ms = 1100) {
    if (!this.ready || (this.roll_ && this.roll_.id === id)) return;
    const T = this.T, up = new T.Vector3(0, 1, 0);
    const face = this.FACES.indexOf(value);
    // Turn the dice so that face points up, then a little about the vertical for a natural look.
    const final = new T.Quaternion().setFromUnitVectors(new T.Vector3(...this.NORMALS[face]), up);
    final.premultiply(new T.Quaternion().setFromAxisAngle(up, (Math.random() - 0.5) * 0.7));
    // Come in from the bottom left or bottom right, rolling towards the middle.
    const side = Math.random() < 0.5 ? -1 : 1;
    const start = new T.Vector3(side * (6.5 + Math.random()), 0, 2.2 + Math.random() * 1.2);
    const dir = start.clone().negate().normalize();
    const axis = new T.Vector3().crossVectors(up, dir)
      .add(new T.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(0.5)).normalize();
    const turns = start.length() / (this.SIZE * 0.5) + Math.PI * (1 + Math.random());
    // t is the tumble's own clock. It only moves on when a frame is drawn, and by at
    // most STEP ms a frame, so if the computer stalls (an old laptop redrawing the
    // board) the dice slows down for a moment rather than skipping to where it lands.
    // Once it has landed, the pause and fade-out go by the real clock.
    this.roll_ = { id, t: 0, last: 0, ms, final, start, axis, turns, doneAt: 0 };
    this.cv.classList.remove('fade');
    this.cv.classList.add('on');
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
    clearTimeout(this.safety);
    this.safety = setTimeout(() => this.stop(), 400);
  },

  stop() {
    clearTimeout(this.safety);
    this.cv?.classList.remove('on', 'fade');
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  },

  tick() {
    this.raf = requestAnimationFrame(now => {
      const r = this.roll_;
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
    this.renderer.render(this.scene, this.camera);
  },
};
