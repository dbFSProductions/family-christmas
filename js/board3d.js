/*
 * The 3D village board for Triv Purs — the board game, drawn on the TV with Three.js.
 *
 * Three.js (vendor/three-board.min.js, about 590 KB) is only fetched once a board
 * game starts. If it can't load, or the TV has no WebGL (or loses it), Board3D.ready
 * is false and the game draws the flat board instead (BoardFlat in js/games/cakeboard.js).
 *
 * The scene lives in one canvas that is kept between redraws: the host redraws the
 * page all the time, and each time the game moves the canvas into the new page
 * (attach). sync() then tells it where the pieces are, which squares to mark and
 * where to look; it animates the rest (hops, the camera flying in and out, cherries
 * popping onto a piece).
 */
const Board3D = {
  V: (document.currentScript?.src.match(/[?&]v=([^&]+)/) || [])[1] || '',
  state: 'idle',   // idle → loading → ready, or failed / lost
  error: '',
  onState: null,
  get ready() { return this.state === 'ready'; },
  setState(st) { if (this.state !== st) { this.state = st; this.onState?.(); } },

  load() {
    if (this.state !== 'idle') return;
    this.state = 'loading';
    const s = document.createElement('script');
    s.src = `vendor/three-board.min.js?v=${this.V}`;
    const fail = why => { this.error = why; console.warn('3D board unavailable:', why); this.setState('failed'); };
    s.onload = () => {
      try { this.init(); this.setState('ready'); } catch (e) { fail(e.message || String(e)); }
    };
    s.onerror = () => fail("couldn't download Three.js (vendor/three-board.min.js)");
    document.head.append(s);
  },

  init() {
    const T = window.THREE_BOARD;
    if (!T) throw new Error("this browser couldn't run Three.js");
    const renderer = new T.WebGLRenderer({ antialias: true });   // throws without WebGL
    renderer.setPixelRatio(1);   // a TV is watched from the sofa: full resolution isn't worth the cost on an older laptop
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    // The village doesn't move: only work the shadows out again when a piece does (shadowsDirty).
    renderer.shadowMap.autoUpdate = false;
    this.shadowsDirty = true;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.outputColorSpace = T.SRGBColorSpace;
    const el = document.createElement('div');
    el.className = 'board3d';
    el.append(renderer.domElement);
    renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); this.setState('lost'); });
    renderer.domElement.addEventListener('webglcontextrestored', () => { this.shadowsDirty = true; if (this.state === 'lost') this.setState('ready'); });

    const scene = new T.Scene();
    scene.background = new T.Color('#102638');
    scene.fog = new T.Fog('#102638', 60, 120);
    const camera = new T.PerspectiveCamera(36, 16 / 9, 0.1, 300);
    Object.assign(this, { T, renderer, el, scene, camera, pieces: new Map(), tex: {} });
    this.reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.build();
    this.markers = new T.Group();
    scene.add(this.markers);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    const o = this.overview();
    this.cam = { pos: o.pos.clone(), look: o.look.clone() };
    renderer.compile(scene, camera);
  },

  /* ------------------------- The village ------------------------- */
  std(color, o = {}) { return new this.T.MeshStandardMaterial({ color, roughness: 0.6, ...o }); },
  add(geo, mat, at = [0, 0, 0], shadow = true) {
    const m = new this.T.Mesh(geo, mat);
    m.position.set(...at);
    m.castShadow = shadow;
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  },

  canvasTex(key, draw) {
    if (this.tex[key]) return this.tex[key];
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    draw(c.getContext('2d'));
    const t = new this.T.CanvasTexture(c);
    t.colorSpace = this.T.SRGBColorSpace;
    t.anisotropy = 8;
    return (this.tex[key] = t);
  },
  emojiFont: '"Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif',

  /* A slice of cake whose cherry is the category's colour: the same cherry that appears on your piece when you win it. */
  drawCake(g, color) {
    g.save(); g.translate(128, 138); g.scale(0.95, 0.95);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(0, 62, 92, 12, 0, 0, 7); g.fill();
    const slice = () => { g.beginPath(); g.moveTo(-92, 58); g.lineTo(84, 58); g.lineTo(84, -26); g.lineTo(-92, 26); g.closePath(); };
    slice(); g.fillStyle = '#f2c77c'; g.fill();
    g.fillStyle = '#c2185b'; g.beginPath(); g.moveTo(-92, 40); g.lineTo(84, 22); g.lineTo(84, 32); g.lineTo(-92, 48); g.fill();
    g.fillStyle = '#fff8ea'; g.beginPath(); g.moveTo(-92, 26); g.lineTo(84, -26); g.lineTo(84, -10); g.lineTo(-92, 36); g.fill();
    slice(); g.strokeStyle = '#8a5a22'; g.lineWidth = 5; g.stroke();
    g.strokeStyle = '#2e7d32'; g.lineWidth = 6; g.beginPath(); g.moveTo(52, -52); g.quadraticCurveTo(58, -84, 80, -92); g.stroke();
    g.fillStyle = color; g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 4; g.beginPath(); g.arc(50, -40, 24, 0, 7); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.arc(42, -48, 7, 0, 7); g.fill();
    g.restore();
  },

  faceTex(s) {
    const c = s.cat != null ? TRIVIA_CATEGORIES[s.cat] : null;
    if (s.kind === 'cake') return this.canvasTex('cake' + s.cat, g => {
      g.fillStyle = '#fffaf0'; g.fillRect(0, 0, 256, 256);
      g.strokeStyle = c.color; g.lineWidth = 30; g.strokeRect(15, 15, 226, 226);
      this.drawCake(g, c.color);
    });
    return this.canvasTex(s.kind + (s.cat ?? ''), g => {
      g.fillStyle = s.kind === 'again' ? '#f4f1e8' : c.color; g.fillRect(0, 0, 256, 256);
      g.font = `150px ${this.emojiFont}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(s.kind === 'again' ? '🎲' : c.icon, 128, 140);
    });
  },

  build() {
    const T = this.T, { R, HUB, SEG } = CAKE, { sq, lanes, ringA } = CAKE_BOARD;
    const scene = this.scene;
    scene.add(new T.HemisphereLight('#e3eeff', '#2a3442', 1.15));
    const sun = new T.DirectionalLight('#fff4e0', 2.3);
    sun.position.set(14, 30, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, far: 90 });
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    // Snowy ground, the round road and the six winding lanes.
    this.add(new T.CylinderGeometry(R + 6.2, R + 6.6, 1, 96), this.std('#eef4fb', { roughness: 0.95 }), [0, -0.5, 0], false);
    const roadMat = this.std('#d4dee9', { roughness: 0.9 }), edgeMat = this.std('#b8c8d8', { roughness: 0.9 });
    const ring = (r0, r1, mat, y) => { this.add(new T.RingGeometry(r0, r1, 160), mat, [0, y, 0], false).rotation.x = -Math.PI / 2; };
    ring(R - 1.25, R + 1.25, edgeMat, 0.005);
    ring(R - 1.1, R + 1.1, roadMat, 0.01);
    const ribbon = (lane, w, mat, y) => {
      const curve = new T.CubicBezierCurve3(...lane.P.map(([x, z]) => new T.Vector3(x, 0, z)));
      const pts = curve.getSpacedPoints(120), pos = [], idx = [];
      pts.forEach((p, i) => {
        const t = curve.getTangentAt(i / 120), nx = -t.z, nz = t.x;
        pos.push(p.x + nx * w, y, p.z + nz * w, p.x - nx * w, y, p.z - nz * w);
        if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      });
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new T.Mesh(g, mat);
      m.receiveShadow = true;
      mat.side = T.DoubleSide;
      scene.add(m);
    };
    for (const l of lanes) { ribbon(l, 1.25, edgeMat, 0.006); ribbon(l, 1.1, roadMat, 0.012); }

    // The squares.
    // Every square of a size shares one geometry, and its faces are drawn in 3 goes (the
    // sides before the top, the top, the sides after it) rather than 6: a lot fewer draw calls.
    const geos = {}, sides = {}, tops = {};
    const geo = size => geos[size] || (geos[size] = (() => {
      const g = new T.RoundedBoxGeometry(size, 0.22, size, 3, 0.08), gr = g.groups.slice();   // faces +x −x +y −y +z −z
      g.clearGroups();
      g.addGroup(gr[0].start, gr[0].count + gr[1].count, 0);
      g.addGroup(gr[2].start, gr[2].count, 1);
      g.addGroup(gr[3].start, gr[3].count + gr[4].count + gr[5].count, 0);
      return g;
    })());
    for (const s of Object.values(sq)) {
      if (s.kind === 'hub') { s.top = 0.3; continue; }
      const size = s.kind === 'cake' ? 1.95 : 1.5, key = s.kind + (s.cat ?? '');
      const side = sides[s.cat ?? 'white'] || (sides[s.cat ?? 'white'] = this.std(s.cat != null ? TRIVIA_CATEGORIES[s.cat].color : '#f4f1e8'));
      const top = tops[key] || (tops[key] = new T.MeshStandardMaterial({ map: this.faceTex(s), roughness: 0.55 }));
      const m = new T.Mesh(geo(size), [side, top]);
      m.position.set(s.x, 0.11, s.z);
      m.rotation.y = s.yaw;
      m.castShadow = m.receiveShadow = true;
      scene.add(m);
      s.top = 0.22;
    }

    // A house and a big slice of cake beside each cake-slice square.
    TRIVIA_CATEGORIES.forEach((c, k) => {
      const a = ringA(k * SEG);
      const h = new T.Group();
      const wall = new T.Mesh(new T.BoxGeometry(2.6, 1.7, 2.1), this.std(c.color, { roughness: 0.7 }));
      wall.position.y = 0.85; h.add(wall);
      const tri = new T.Shape([new T.Vector2(-1.35, 0), new T.Vector2(1.35, 0), new T.Vector2(0, 1.1)]);
      const roofGeo = new T.ExtrudeGeometry(tri, { depth: 2.9, bevelEnabled: false });
      roofGeo.translate(0, 0, -1.45);
      roofGeo.rotateY(Math.PI / 2);
      const roof = new T.Mesh(roofGeo, this.std('#ffffff', { roughness: 0.9 }));
      roof.position.y = 1.7; h.add(roof);
      const win = this.std('#fff1b0', { emissive: '#ffcc55', emissiveIntensity: 1.6 });
      [-0.85, 0.85].forEach(x => { const w = new T.Mesh(new T.PlaneGeometry(0.45, 0.45), win); w.position.set(x, 0.9, 1.06); h.add(w); });
      const sign = new T.Mesh(new T.PlaneGeometry(0.9, 0.9), new T.MeshBasicMaterial({ map: this.faceTex({ kind: 'q', cat: k }) }));
      sign.position.set(0, 1.25, 1.07); h.add(sign);
      h.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      h.position.set(Math.cos(a) * (R + 3.4), 0, Math.sin(a) * (R + 3.4));
      h.rotation.y = -a - Math.PI / 2;
      scene.add(h);
      const cs = this.cakeSlice(c.color);
      cs.scale.setScalar(1.6);
      cs.position.set(Math.cos(a + 0.2) * (R + 2.6), 0, Math.sin(a + 0.2) * (R + 2.6));
      cs.rotation.y = -a + Math.PI / 2 + 0.4;
      scene.add(cs);
    });

    // The market square, with the big tree: the finish.
    this.add(new T.CylinderGeometry(HUB, HUB + 0.1, 0.3, 64), this.std('#ffd166', { roughness: 0.45 }), [0, 0.15, 0]);
    this.add(new T.TorusGeometry(HUB - 0.35, 0.05, 8, 64), this.std('#fff3c4'), [0, 0.31, 0], false).rotation.x = Math.PI / 2;
    const treeMat = this.std('#1e6b3c', { roughness: 0.8 });
    [[1.3, 1.5, 1.05], [1, 1.3, 1.8], [0.65, 1.1, 2.45]].forEach(([r, h, y]) => this.add(new T.ConeGeometry(r, h, 28), treeMat, [0, y, 0]));
    TRIVIA_CATEGORIES.forEach((c, i) => {
      const a = i / 6 * Math.PI * 2;
      this.add(new T.SphereGeometry(0.15, 14, 10), this.std(c.color, { emissive: c.color, emissiveIntensity: 0.4 }), [Math.cos(a) * 0.92, 1.3 + (i % 2) * 0.5, Math.sin(a) * 0.92]);
    });
    const star = new T.Shape();
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.22 : 0.5; star[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    this.add(new T.ExtrudeGeometry(star, { depth: 0.12, bevelEnabled: false }), this.std('#ffd166', { emissive: '#ffae00', emissiveIntensity: 0.8 }), [0, 3.25, -0.06]);

    // Trees and lamps inside the road, clear of every square and lane.
    let seed = 11;
    const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const placed = [], lanePts = lanes.flatMap(l => l.pts);
    for (let k = 0; k < 3000 && placed.length < 14; k++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * (R - 2);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (r < HUB + 1.5 || Object.values(sq).some(s => Math.hypot(s.x - x, s.z - z) < 2.1) || placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2.6)) continue;
      if (lanePts.some(([px, pz]) => Math.hypot(px - x, pz - z) < 1.8)) continue;
      placed.push([x, z]);
      if (placed.length % 4 === 0) {
        this.add(new T.CylinderGeometry(0.06, 0.08, 2.2, 8), this.std('#333'), [x, 1.1, z]);
        this.add(new T.SphereGeometry(0.22, 12, 10), this.std('#fff3c4', { emissive: '#ffcc66', emissiveIntensity: 2 }), [x, 2.3, z], false);
        const l = new T.PointLight('#ffcc66', 6, 6);
        l.position.set(x, 2.3, z);
        scene.add(l);
      } else {
        const s = 0.7 + rnd() * 0.5;
        [[0.75, 1.1, 0.7], [0.55, 0.9, 1.25], [0.32, 0.7, 1.75]].forEach(([r0, h, y]) => this.add(new T.ConeGeometry(r0 * s, h * s, 16), treeMat, [x, y * s, z]));
      }
    }
    // Falling snow.
    const pos = [];
    for (let i = 0; i < 900; i++) pos.push((rnd() - 0.5) * 50, rnd() * 25, (rnd() - 0.5) * 50);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    this.snow = new T.Points(g, new T.PointsMaterial({ color: '#ffffff', size: 0.13, transparent: true, opacity: 0.8 }));
    scene.add(this.snow);
  },

  cakeSlice(color) {
    const T = this.T, g = new T.Group();
    const wedge = (h, mat, y, r = 1) => {
      const m = new T.Mesh(new T.CylinderGeometry(r, r, h, 20, 1, false, -Math.PI / 6, Math.PI / 3), mat);
      m.position.y = y; m.castShadow = true; g.add(m);
    };
    const sponge = this.std('#f2c77c', { roughness: 0.85 });
    wedge(0.42, sponge, 0.21); wedge(0.08, this.std('#c2185b'), 0.46); wedge(0.32, sponge, 0.66); wedge(0.12, this.std('#fff8ea', { roughness: 0.4 }), 0.88, 1.02);
    const cherry = new T.Mesh(new T.SphereGeometry(0.17, 20, 14), this.std(color, { roughness: 0.2, emissive: color, emissiveIntensity: 0.15 }));
    cherry.position.set(0, 1.08, 0.72); cherry.castShadow = true; g.add(cherry);
    return g;
  },

  /* ------------------------- Pieces ------------------------- */
  /* A disc in the player's colour, their token on top, and a cherry for each cake slice they've won. */
  makePiece(p) {
    const T = this.T, g = new T.Group();
    const base = new T.Mesh(new T.CylinderGeometry(0.6, 0.66, 0.34, 36), this.std(p.color, { roughness: 0.35 }));
    base.position.y = 0.17; g.add(base);
    const top = new T.Mesh(new T.CylinderGeometry(0.52, 0.6, 0.08, 36), this.std('#fff8ea', { roughness: 0.4 }));
    top.position.y = 0.38; g.add(top);
    const cherries = TRIVIA_CATEGORIES.map((c, i) => {
      const a = i / 6 * Math.PI * 2 - Math.PI / 2;
      const socket = new T.Mesh(new T.CylinderGeometry(0.1, 0.1, 0.02, 14), this.std('#d8cdb8'));
      socket.position.set(Math.cos(a) * 0.38, 0.43, Math.sin(a) * 0.38); g.add(socket);
      const ch = new T.Mesh(new T.SphereGeometry(0.13, 16, 12), this.std(c.color, { roughness: 0.2, emissive: c.color, emissiveIntensity: 0.2 }));
      ch.position.set(Math.cos(a) * 0.38, 0.52, Math.sin(a) * 0.38);
      ch.visible = false; g.add(ch);
      return ch;
    });
    const token = new T.Sprite(new T.SpriteMaterial({ map: this.canvasTex('emoji' + p.emoji, x => {
      x.font = `190px ${this.emojiFont}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(p.emoji, 128, 140);
    }) }));
    token.scale.setScalar(0.85); token.position.y = 0.95; g.add(token);
    const glow = new T.Mesh(new T.TorusGeometry(0.85, 0.07, 10, 40), this.std('#ffffff', { emissive: '#ffffff', emissiveIntensity: 1.2 }));
    glow.rotation.x = Math.PI / 2; glow.position.y = 0.05; glow.visible = false; g.add(glow);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    glow.castShadow = false;   // it pulses every frame: its shadow would need working out every frame too
    g.scale.setScalar(1.15);
    this.scene.add(g);
    return { g, base, cherries, glow, color: p.color, emoji: p.emoji, node: null, anim: null };
  },

  /* Where a piece stands: spread out when it shares a square. */
  spot(node, i, n) {
    const s = CAKE_BOARD.sq[node], T = this.T;
    if (node === 'hub') {
      const a = i / Math.max(n, 1) * Math.PI * 2 + Math.PI / 2;
      return new T.Vector3(Math.cos(a) * 2.05, s.top, Math.sin(a) * 2.05);
    }
    const off = n > 1 ? 0.62 : 0, a = i / Math.max(n, 1) * Math.PI * 2 + Math.PI / 4;
    return new T.Vector3(s.x + Math.cos(a) * off, s.top, s.z + Math.sin(a) * off);
  },

  /* ------------------------- Keeping up with the game ------------------------- */
  /* A piece's own geometries and materials (its emoji picture is shared, and kept). */
  dropPiece(pc) {
    this.scene.remove(pc.g);
    pc.g.traverse(o => { if (!o.isSprite) o.geometry?.dispose(); o.material?.dispose(); });   // sprites share Three's one geometry
    this.shadowsDirty = true;
  },

  attach(stage) {
    if (!this.renderer) return;
    if (this.el.parentNode !== stage) { stage.append(this.el); this.shadowsDirty = true; }
    this.resize();
    if (!this.raf) this.loop();
  },

  detach() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.el?.remove();
    // The next game starts with fresh pieces.
    for (const pc of this.pieces?.values() || []) this.dropPiece(pc);
    this.pieces?.clear();
    if (this.markers) this.clearMarkers();
    this.markerKey = '';
    this.focusKey = '';
    if (this.renderer) { const o = this.overview(); this.cam = { pos: o.pos.clone(), look: o.look.clone() }; this.fly = null; }
  },

  resize() {
    if (!this.renderer) return;
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h || (w === this.w && h === this.h)) return;
    Object.assign(this, { w, h });
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // The overview depends on the screen's shape.
    if (this.focusKey === 'overview' && !this.fly) { const o = this.overview(); this.cam = { pos: o.pos.clone(), look: o.look.clone() }; }
  },

  sync(st) {
    if (!this.renderer) return;
    const T = this.T;
    // Pieces: how many share each square, so they stand side by side.
    const groups = {};
    for (const p of st.pieces) (groups[p.node] = groups[p.node] || []).push(p.pid);
    const seen = new Set();
    for (const p of st.pieces) {
      seen.add(p.pid);
      let pc = this.pieces.get(p.pid);
      if (!pc || pc.color !== p.color || pc.emoji !== p.emoji) {
        if (pc) this.dropPiece(pc);
        pc = this.makePiece(p);
        this.shadowsDirty = true;
        this.pieces.set(p.pid, pc);
      }
      const g = groups[p.node], to = this.spot(p.node, g.indexOf(p.pid), g.length);
      if (pc.node == null) pc.g.position.copy(to);
      else if (pc.node !== p.node) pc.anim = { from: pc.g.position.clone(), to, t0: performance.now(), ms: this.reduce ? 1 : 300, hop: 0.9 };
      else if (!pc.anim && pc.g.position.distanceTo(to) > 0.01) pc.anim = { from: pc.g.position.clone(), to, t0: performance.now(), ms: 250, hop: 0 };
      else if (pc.anim) pc.anim.to = to;
      pc.node = p.node;
      pc.glow.visible = !!p.turn;
      pc.glow.material.color.set(p.color);
      pc.glow.material.emissive.set(p.color);
      pc.cherries.forEach((ch, i) => {
        const on = p.won.includes(i);
        if (on && !ch.visible) ch.pop = performance.now();
        ch.visible = on;
      });
      const scale = (p.node !== 'hub' && g.length > 1 ? 0.85 : 1.15) * (p.off ? 0.85 : 1);
      if (pc.g.scale.x !== scale) { pc.g.scale.setScalar(scale); this.shadowsDirty = true; }
    }
    for (const [pid, pc] of this.pieces) if (!seen.has(pid)) { this.dropPiece(pc); this.pieces.delete(pid); }

    // The squares this roll can reach: a ring, a letter above it, and dots along the way.
    const mk = JSON.stringify([st.markers, st.turnColor]);
    if (mk !== this.markerKey) {
      this.markerKey = mk;
      this.clearMarkers();
      const color = st.turnColor, sq = CAKE_BOARD.sq;
      st.markers.forEach((m, i) => {
        const s = sq[m.node];
        const ring = new T.Mesh(new T.TorusGeometry(m.node === 'hub' ? CAKE.HUB - 0.2 : 1.15, 0.11, 12, 48), this.std(color, { emissive: color, emissiveIntensity: 1.6 }));
        ring.rotation.x = Math.PI / 2;
        ring.position.set(s.x, s.top + 0.12, s.z);
        ring.userData.pulse = i;
        this.markers.add(ring);
        const sp = new T.Sprite(new T.SpriteMaterial({ map: this.letterTex(m.letter, color), depthTest: false }));
        sp.scale.setScalar(1.6);
        sp.position.set(s.x, s.top + (m.node === 'hub' ? 4.4 : 2.4), s.z);
        sp.renderOrder = 10;
        this.markers.add(sp);
        for (const id of m.path.slice(0, -1)) {
          const d = new T.Mesh(new T.SphereGeometry(0.13, 10, 8), this.std('#ffffff', { emissive: color, emissiveIntensity: 0.6 }));
          d.position.set(sq[id].x, sq[id].top + 0.2, sq[id].z);
          this.markers.add(d);
        }
      });
    }

    // The camera: the whole board, or flying in on the squares that matter.
    const key = st.focus.kind === 'overview' ? 'overview' : `${st.focus.kind}:${st.focus.key}:${st.focus.nodes.join(',')}`;
    if (key !== this.focusKey) {
      this.focusKey = key;
      const to = st.focus.kind === 'overview' ? this.overview() : this.frame(st.focus.nodes, st.focus.kind === 'close');
      this.flyTo(to.pos, to.look, st.focus.kind === 'overview' ? 1100 : 1300);
    }
  },

  /* A full game is hundreds of rolls: free each roll's rings and dots (the letters' pictures are kept for next time). */
  clearMarkers() {
    for (const m of this.markers.children) { m.geometry?.dispose(); m.material.dispose(); }
    this.markers.clear();
  },

  letterTex(letter, color) {
    return this.canvasTex('L' + letter + color, g => {
      g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 128, 112, 0, 7); g.fill();
      g.lineWidth = 22; g.strokeStyle = color; g.stroke();
      g.fillStyle = '#1a1a1a'; g.font = '900 150px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(letter, 128, 140);
    });
  },

  /* ------------------------- The camera ------------------------- */
  /* Far enough back to fit a circle of radius r round look, from a direction and height. */
  pose(look, r, out, elevDeg, inward) {
    const T = this.T, cam = this.camera;
    const vf = T.MathUtils.degToRad(cam.fov) / 2, hf = Math.atan(Math.tan(vf) * cam.aspect);
    const d = Math.max(9, r / Math.sin(Math.min(vf, hf))), elev = T.MathUtils.degToRad(elevDeg);
    const pos = look.clone().addScaledVector(out, (inward ? -1 : 1) * d * Math.cos(elev));
    pos.y = d * Math.sin(elev);
    return { pos, look };
  },
  overview() {
    const T = this.T;
    return this.pose(new T.Vector3(0, 0, 0.8), CAKE.R + 2.6, new T.Vector3(0, 0, 1), 54, false);
  },
  /* Look at some squares from the middle of the board, outwards, so the houses at the edge are behind them. */
  frame(nodes, close) {
    const T = this.T, sq = CAKE_BOARD.sq;
    const pts = nodes.map(n => new T.Vector3(sq[n].x, 0, sq[n].z));
    const c = new T.Vector3();
    pts.forEach(p => c.add(p));
    c.divideScalar(pts.length);
    let r = 0;
    pts.forEach(p => { r = Math.max(r, Math.hypot(p.x - c.x, p.z - c.z)); });
    r += close ? 5.5 : 2.6;
    const far = Math.hypot(c.x, c.z) > 2;
    const out = far ? new T.Vector3(c.x, 0, c.z).normalize() : new T.Vector3(0, 0, 1);
    // Around the middle, look from the front instead (as the overview does).
    if (!far) return this.pose(c, r, out, 58, false);
    return this.pose(c.clone().addScaledVector(out, r * 0.1), r, out, close ? 50 : 58, true);
  },
  flyTo(pos, look, ms) {
    if (this.reduce) { this.cam = { pos, look }; this.fly = null; return; }
    this.fly = { from: { pos: this.cam.pos.clone(), look: this.cam.look.clone() }, to: { pos, look }, t0: performance.now(), ms };
  },

  /* ------------------------- Drawing ------------------------- */
  loop() {
    this.raf = requestAnimationFrame(now => {
      this.raf = 0;
      if (!this.el.isConnected || this.state !== 'ready') return;
      this.draw(now);
      this.loop();
    });
  },

  draw(now) {
    const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    if (this.fly) {
      const k = Math.min(1, (now - this.fly.t0) / this.fly.ms), e = ease(k);
      this.cam.pos.lerpVectors(this.fly.from.pos, this.fly.to.pos, e);
      this.cam.look.lerpVectors(this.fly.from.look, this.fly.to.look, e);
      if (k >= 1) this.fly = null;
    }
    this.camera.position.copy(this.cam.pos);
    this.camera.lookAt(this.cam.look);
    let moved = this.shadowsDirty;
    for (const pc of this.pieces.values()) {
      const a = pc.anim;
      if (a) {
        moved = true;
        const k = Math.min(1, (now - a.t0) / a.ms);
        pc.g.position.lerpVectors(a.from, a.to, k);
        pc.g.position.y += Math.sin(k * Math.PI) * a.hop;
        if (k >= 1) pc.anim = null;
      }
      if (pc.glow.visible) pc.glow.scale.setScalar(1 + 0.08 * Math.sin(now / 200));
      for (const ch of pc.cherries) {
        if (!ch.pop) continue;
        moved = true;
        const k = Math.min(1, (now - ch.pop) / 600);
        ch.scale.setScalar(0.01 + k + 0.5 * Math.sin(k * Math.PI));
        if (k >= 1) { ch.pop = 0; ch.scale.setScalar(1); }
      }
    }
    for (const m of this.markers.children) if (m.userData.pulse != null) m.scale.setScalar(1 + 0.08 * Math.sin(now / 220 + m.userData.pulse));
    if (!this.reduce) {
      const a = this.snow.geometry.attributes.position;
      for (let i = 1; i < a.array.length; i += 3) { a.array[i] -= 0.02; if (a.array[i] < 0) a.array[i] = 25; }
      a.needsUpdate = true;
    }
    // Pieces that moved (or cherries that popped) this frame: their shadows move too.
    this.renderer.shadowMap.needsUpdate = moved;
    this.shadowsDirty = false;
    this.renderer.render(this.scene, this.camera);
  },
};
