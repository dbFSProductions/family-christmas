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
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = T.SRGBColorSpace;
    const el = document.createElement('div');
    el.className = 'board3d';
    el.append(renderer.domElement);
    renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); this.setState('lost'); });
    renderer.domElement.addEventListener('webglcontextrestored', () => { this.shadowsDirty = true; if (this.state === 'lost') this.setState('ready'); });

    const scene = new T.Scene();
    scene.background = new T.Color('#100926');
    scene.fog = new T.Fog('#100926', 72, 155);
    const camera = new T.PerspectiveCamera(36, 16 / 9, 0.1, 300);
    Object.assign(this, { T, renderer, el, scene, camera, pieces: new Map(), tex: {}, twinkleMats: [] });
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

  /* ------------------------- Helpers & textures ------------------------- */
  std(color, o = {}) { return new this.T.MeshStandardMaterial({ color, roughness: 0.6, ...o }); },
  add(geo, mat, at = [0, 0, 0], shadow = true) {
    const m = new this.T.Mesh(geo, mat);
    m.position.set(...at);
    m.castShadow = shadow;
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  },

  canvasTex(key, draw, size = 256, repeat = false, aniso = 1) {
    if (this.tex[key]) return this.tex[key];
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new this.T.CanvasTexture(c);
    t.colorSpace = this.T.SRGBColorSpace;
    t.anisotropy = Math.min(8, Math.max(aniso, this.renderer?.capabilities?.getMaxAnisotropy?.() || aniso));
    if (repeat) { t.wrapS = t.wrapT = 1000; }   // 1000 = THREE.RepeatWrapping
    return (this.tex[key] = t);
  },
  emojiFont: '"Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif',

  roundRectPath(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  },

  /* Warm cedar woodgrain for the circular tabletop rim. */
  woodTex() {
    return this.canvasTex('wood', (g, S) => {
      const grad = g.createLinearGradient(0, 0, 0, S);
      grad.addColorStop(0, '#8d572c');
      grad.addColorStop(0.5, '#6e3f1c');
      grad.addColorStop(1, '#4c2910');
      g.fillStyle = grad;
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 42; i++) {
        g.fillStyle = i % 2 ? 'rgba(255,214,160,.08)' : 'rgba(25,10,2,.13)';
        const y = (i / 42) * S;
        g.fillRect(0, y, S, 2 + (i % 4));
      }
      g.strokeStyle = 'rgba(22,10,2,.38)';
      g.lineWidth = 3;
      [0.25, 0.5, 0.75].forEach(f => { g.beginPath(); g.moveTo(f * S, 0); g.lineTo(f * S, S); g.stroke(); });
    }, 128, true);
  },

  /* Moonlit snow island ground with soft icy depth and gentle sparkle. */
  snowGroundTex() {
    return this.canvasTex('snowGround', (g, S) => {
      const h = S / 2;
      const rad = g.createRadialGradient(h, h, S * 0.06, h, h, h);
      rad.addColorStop(0, '#f4f9ff');
      rad.addColorStop(0.55, '#e8f1fb');
      rad.addColorStop(0.84, '#d9e6f6');
      rad.addColorStop(1, '#c3d6ec');
      g.fillStyle = rad;
      g.fillRect(0, 0, S, S);
      let s = 37;
      const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
      for (let i = 0; i < 48; i++) {
        const x = rnd() * S, y = rnd() * S, r = 8 + rnd() * 20;
        const p = g.createRadialGradient(x, y, 1, x, y, r);
        p.addColorStop(0, i % 2 ? 'rgba(255,255,255,.32)' : 'rgba(170,198,230,.18)');
        p.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = p;
        g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      }
      for (let i = 0; i < 140; i++) {
        g.fillStyle = `rgba(255,255,255,${0.35 + rnd() * 0.5})`;
        g.fillRect(rnd() * S, rnd() * S, 1.5, 1.5);
      }
    }, 256);
  },

  /* Organic snow-draped evergreen bough texture (top of canvas = cone apex, bottom = branch rim). */
  pineSnowTex() {
    return this.canvasTex('pineSnow', (g, S) => {
      const grad = g.createLinearGradient(0, 0, 0, S);
      grad.addColorStop(0, '#1e6e3c');
      grad.addColorStop(0.55, '#195f33');
      grad.addColorStop(1, '#114424');
      g.fillStyle = grad;
      g.fillRect(0, 0, S, S);
      // Subtle needle texture strokes on the evergreen lower skirt.
      for (let i = 0; i < 90; i++) {
        const x = (i / 90) * S;
        g.strokeStyle = i % 2 ? 'rgba(62,158,92,.28)' : 'rgba(8,36,18,.28)';
        g.lineWidth = 3;
        g.beginPath(); g.moveTo(x, S * 0.45); g.lineTo(x + ((i % 3) - 1) * 5, S); g.stroke();
      }
      // Scalloped snow draping organically down over each bough tier so all tiers show frosted shoulders.
      const lobes = 9;
      const edgeY = x => {
        const t = (x / S) * lobes * Math.PI * 2;
        return S * (0.61 + 0.08 * Math.sin(t) + 0.03 * Math.cos(t * 2 + 1.1));
      };
      // Soft icy shadow just under the snow drape.
      g.fillStyle = 'rgba(130,175,215,.48)';
      g.beginPath(); g.moveTo(0, 0);
      for (let x = 0; x <= S; x += 4) g.lineTo(x, edgeY(x) + 8);
      g.lineTo(S, 0); g.closePath(); g.fill();
      // Plush white snow cap.
      const sGrad = g.createLinearGradient(0, 0, 0, S * 0.72);
      sGrad.addColorStop(0, '#ffffff');
      sGrad.addColorStop(0.7, '#eef6ff');
      sGrad.addColorStop(1, '#dce9f8');
      g.fillStyle = sGrad;
      g.beginPath(); g.moveTo(0, 0);
      for (let x = 0; x <= S; x += 4) g.lineTo(x, edgeY(x));
      g.lineTo(S, 0); g.closePath(); g.fill();
    }, 128, true);
  },

  /* Warm village cobblestone road texture, frosted softly along both curbs. */
  cobbleTex() {
    return this.canvasTex('cobble', (g, S) => {
      g.fillStyle = '#4c5666';
      g.fillRect(0, 0, S, S);
      const rows = 5, cols = 4, rh = S / rows, cw = S / cols;
      const shades = ['#8c95a3', '#7f8998', '#989fa9', '#8a857e', '#76808f'];
      let k = 13;
      const rnd = () => (k = k * 16807 % 2147483647) / 2147483647;
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x = c * cw + off + 3, y = r * rh + 3, w = cw - 6, h = rh - 6;
          g.fillStyle = shades[Math.floor(rnd() * shades.length)];
          this.roundRectPath(g, x, y, w, h, 8);
          g.fill();
          g.fillStyle = 'rgba(255,255,255,.16)';
          this.roundRectPath(g, x + 2, y + 2, w - 4, h * 0.36, 5);
          g.fill();
          g.strokeStyle = 'rgba(28,36,48,.35)';
          g.lineWidth = 2;
          this.roundRectPath(g, x, y, w, h, 8);
          g.stroke();
        }
      }
      // Subtle stone curb + frosty snow lip along both edges (v = 0 and v = 1).
      const topFrost = g.createLinearGradient(0, 0, 0, S * 0.14);
      topFrost.addColorStop(0, 'rgba(232,243,255,.78)');
      topFrost.addColorStop(1, 'rgba(232,243,255,0)');
      g.fillStyle = topFrost; g.fillRect(0, 0, S, S * 0.14);
      const botFrost = g.createLinearGradient(0, S, 0, S * 0.86);
      botFrost.addColorStop(0, 'rgba(232,243,255,.78)');
      botFrost.addColorStop(1, 'rgba(232,243,255,0)');
      g.fillStyle = botFrost; g.fillRect(0, S * 0.86, S, S * 0.14);
    }, 256, true, 2);
  },

  /* Star-inlaid golden cobblestone Market Square plaza. */
  hubPlazaTex() {
    return this.canvasTex('hubPlaza', (g, S) => {
      g.save();
      g.scale(S / 512, S / 512);
      const h = 256;
      const bg = g.createRadialGradient(h, h, 18, h, h, h);
      bg.addColorStop(0, '#c8b698');
      bg.addColorStop(0.65, '#9d9386');
      bg.addColorStop(0.88, '#877d72');
      bg.addColorStop(1, '#c89b3c');
      g.fillStyle = bg;
      g.fillRect(0, 0, 512, 512);
      // Concentric cobble rings.
      g.strokeStyle = 'rgba(54,46,38,.38)';
      g.lineWidth = 3;
      [74, 118, 162, 206].forEach((r, idx) => {
        g.beginPath(); g.arc(h, h, r, 0, 7); g.stroke();
        const segs = 12 + idx * 6;
        for (let i = 0; i < segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          const r0 = idx ? [74, 118, 162, 206][idx - 1] : 40;
          g.beginPath();
          g.moveTo(h + Math.cos(a) * r0, h + Math.sin(a) * r0);
          g.lineTo(h + Math.cos(a) * r, h + Math.sin(a) * r);
          g.stroke();
        }
      });
      // Golden 8-point festive compass star inlay.
      g.save(); g.translate(h, h);
      const star = g.createRadialGradient(0, 0, 10, 0, 0, 198);
      star.addColorStop(0, '#fff2ad');
      star.addColorStop(0.5, '#f6c84f');
      star.addColorStop(1, '#c98e1e');
      g.fillStyle = star;
      g.strokeStyle = '#7a4f0a';
      g.lineWidth = 4;
      g.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 === 0 ? 196 : 82;
        g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
      g.stroke();
      // Decorative outer gold bands.
      g.strokeStyle = '#ffdf78'; g.lineWidth = 14;
      g.beginPath(); g.arc(0, 0, 232, 0, 7); g.stroke();
      g.strokeStyle = '#8d5b0d'; g.lineWidth = 3;
      g.beginPath(); g.arc(0, 0, 223, 0, 7); g.stroke();
      g.beginPath(); g.arc(0, 0, 241, 0, 7); g.stroke();
      g.restore();
      g.restore();
    }, 256);
  },

  /* Warm candlelit mullioned cottage window. */
  windowTex() {
    return this.canvasTex('cottageWin', (g, S) => {
      const grad = g.createRadialGradient(S * 0.5, S * 0.55, 6, S * 0.5, S * 0.5, S * 0.62);
      grad.addColorStop(0, '#fffbe0');
      grad.addColorStop(0.45, '#ffe078');
      grad.addColorStop(0.85, '#f5a623');
      grad.addColorStop(1, '#c97110');
      g.fillStyle = grad;
      g.fillRect(0, 0, S, S);
      g.strokeStyle = '#5c3318';
      g.lineWidth = 11;
      g.strokeRect(5.5, 5.5, S - 11, S - 11);
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(S / 2, 4); g.lineTo(S / 2, S - 4);
      g.moveTo(4, S / 2); g.lineTo(S - 4, S / 2);
      g.stroke();
    }, 128);
  },

  /* Warm terracotta brick texture for cottage chimneys. */
  brickTex() {
    return this.canvasTex('brick', (g, S) => {
      g.fillStyle = '#c8bfb4';
      g.fillRect(0, 0, S, S);
      const rows = 6, cols = 3, rh = S / rows, cw = S / cols;
      const tones = ['#9d4434', '#8b392b', '#ae513f', '#954031'];
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          g.fillStyle = tones[(r * 3 + c + 6) % tones.length];
          g.fillRect(c * cw + off + 2, r * rh + 2, cw - 4, rh - 4);
        }
      }
    }, 128, true);
  },

  /* Soft radial golden pool of light painted onto the snow under streetlamps, doorways, and the centre tree. */
  warmGlowTex() {
    return this.canvasTex('warmGlow', (g, S) => {
      const h = S / 2;
      const rad = g.createRadialGradient(h, h, 4, h, h, h);
      rad.addColorStop(0, 'rgba(255,214,112,.72)');
      rad.addColorStop(0.45, 'rgba(255,186,74,.32)');
      rad.addColorStop(1, 'rgba(255,170,60,0)');
      g.fillStyle = rad;
      g.fillRect(0, 0, S, S);
    }, 64);
  },

  /* Crisp painted die face for roll-again squares. */
  drawDieTile(g) {
    g.save();
    g.fillStyle = 'rgba(0,0,0,.18)';
    this.roundRectPath(g, 56, 62, 150, 150, 28); g.fill();
    const body = g.createLinearGradient(50, 48, 200, 200);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(1, '#e8e2d5');
    g.fillStyle = body;
    g.strokeStyle = '#b9ad99';
    g.lineWidth = 6;
    this.roundRectPath(g, 52, 52, 152, 152, 28);
    g.fill(); g.stroke();
    g.fillStyle = '#1f2937';
    [[92, 92], [164, 92], [128, 128], [92, 164], [164, 164]].forEach(([x, y]) => {
      g.beginPath(); g.arc(x, y, 14, 0, 7); g.fill();
    });
    g.restore();
  },

  /* High-contrast custom 2D vector subject icons painted inside a crisp ivory medallion,
     so every question tile, cake square, and cottage plaque reads clearly from the sofa. */
  drawCategoryIcon(g, catId, cx, cy, r) {
    g.save();
    g.translate(cx, cy);
    const s = r / 60;
    g.scale(s, s);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    if (catId === 'geo') {
      // Vivid ocean globe with bold emerald continents and dark navy rim.
      const ocean = g.createRadialGradient(-14, -16, 6, 0, 0, 50);
      ocean.addColorStop(0, '#5cc4ff');
      ocean.addColorStop(1, '#1265c8');
      g.fillStyle = ocean;
      g.beginPath(); g.arc(0, 0, 48, 0, Math.PI * 2); g.fill();
      g.save();
      g.beginPath(); g.arc(0, 0, 46, 0, Math.PI * 2); g.clip();
      g.fillStyle = '#29b859';
      // Americas
      g.beginPath();
      g.moveTo(-42, -26); g.quadraticCurveTo(-20, -34, -12, -16); g.quadraticCurveTo(-18, 0, -6, 12);
      g.quadraticCurveTo(-14, 34, -26, 40); g.quadraticCurveTo(-40, 16, -42, -26); g.fill();
      // Europe / Africa
      g.beginPath();
      g.moveTo(8, -36); g.quadraticCurveTo(38, -32, 42, -10); g.quadraticCurveTo(30, 0, 36, 18);
      g.quadraticCurveTo(22, 40, 10, 32); g.quadraticCurveTo(2, 10, 12, -4); g.quadraticCurveTo(2, -18, 8, -36); g.fill();
      // Glossy highlight
      g.fillStyle = 'rgba(255,255,255,.26)';
      g.beginPath(); g.ellipse(-18, -22, 16, 10, -0.5, 0, Math.PI * 2); g.fill();
      g.restore();
      g.strokeStyle = '#0d2b52'; g.lineWidth = 6.5;
      g.beginPath(); g.arc(0, 0, 48, 0, Math.PI * 2); g.stroke();
    } else if (catId === 'tv') {
      // Bold retro TV set with rabbit-ear antennae, glowing screen, and dials.
      g.strokeStyle = '#231638'; g.lineWidth = 7;
      g.beginPath(); g.moveTo(-14, -24); g.lineTo(-32, -48); g.moveTo(14, -24); g.lineTo(32, -48); g.stroke();
      g.fillStyle = '#e03177';
      g.beginPath(); g.arc(-32, -48, 6.5, 0, Math.PI * 2); g.arc(32, -48, 6.5, 0, Math.PI * 2); g.fill();
      // Cabinet
      g.fillStyle = '#2c1e42'; g.strokeStyle = '#140c24'; g.lineWidth = 5;
      this.roundRectPath(g, -48, -24, 96, 68, 14); g.fill(); g.stroke();
      // Glowing cyan screen
      const scr = g.createLinearGradient(-38, -14, 16, 34);
      scr.addColorStop(0, '#9bf2ff'); scr.addColorStop(1, '#2694e8');
      g.fillStyle = scr;
      this.roundRectPath(g, -38, -14, 58, 48, 8); g.fill();
      // Screen glare
      g.fillStyle = 'rgba(255,255,255,.45)';
      g.beginPath(); g.moveTo(-32, -8); g.lineTo(-10, -8); g.lineTo(-32, 14); g.closePath(); g.fill();
      // Dials & speaker lines
      g.fillStyle = '#ff6aa2';
      g.beginPath(); g.arc(33, -4, 7.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffd54f';
      g.beginPath(); g.arc(33, 15, 6, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#d8ccf0'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(26, 28); g.lineTo(40, 28); g.stroke();
    } else if (catId === 'hist') {
      // Unfurled golden parchment scroll with dark ink lines and crimson wax seal.
      g.fillStyle = '#f8e4a8'; g.strokeStyle = '#47280a'; g.lineWidth = 6;
      this.roundRectPath(g, -34, -36, 68, 72, 6); g.fill(); g.stroke();
      // Rolled wooden scroll ends
      g.fillStyle = '#b87228';
      this.roundRectPath(g, -46, -46, 92, 18, 9); g.fill(); g.stroke();
      this.roundRectPath(g, -46, 28, 92, 18, 9); g.fill(); g.stroke();
      // Dark manuscript lines
      g.strokeStyle = '#5c3610'; g.lineWidth = 5.5;
      [-14, 0, 14].forEach((y, idx) => {
        g.beginPath(); g.moveTo(-22, y); g.lineTo(idx === 2 ? 4 : 22, y); g.stroke();
      });
      // Crimson wax seal
      g.fillStyle = '#d92638'; g.strokeStyle = '#7a0f1b'; g.lineWidth = 3.5;
      g.beginPath(); g.arc(20, 16, 12, 0, Math.PI * 2); g.fill(); g.stroke();
    } else if (catId === 'music') {
      // Bold beamed double eighth-note in rich deep purple with sharp silhouette.
      g.fillStyle = '#4c1275'; g.strokeStyle = '#290742'; g.lineWidth = 4.5;
      // Top slanted beam
      g.beginPath(); g.moveTo(-12, -32); g.lineTo(38, -44); g.lineTo(38, -26); g.lineTo(-12, -14); g.closePath(); g.fill(); g.stroke();
      // Stems
      g.fillRect(-14, -28, 10, 56); g.fillRect(28, -38, 10, 56);
      // Note heads
      g.save(); g.translate(-22, 28); g.rotate(-0.35);
      g.beginPath(); g.ellipse(0, 0, 18, 13, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = '#d89bff'; g.beginPath(); g.ellipse(-5, -4, 5, 3, 0, 0, Math.PI * 2); g.fill();
      g.restore();
      g.save(); g.translate(20, 18); g.rotate(-0.35);
      g.fillStyle = '#4c1275';
      g.beginPath(); g.ellipse(0, 0, 18, 13, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = '#d89bff'; g.beginPath(); g.ellipse(-5, -4, 5, 3, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    } else if (catId === 'sci') {
      // Bold crisp laboratory microscope matching 🔬 with bright emerald accents.
      g.strokeStyle = '#12352c'; g.lineWidth = 6;
      // Base
      g.fillStyle = '#1b4d3e';
      this.roundRectPath(g, -38, 28, 76, 16, 8); g.fill(); g.stroke();
      // Curved arm
      g.strokeStyle = '#1b4d3e'; g.lineWidth = 13;
      g.beginPath(); g.arc(6, 4, 24, -Math.PI * 0.45, Math.PI * 0.48); g.stroke();
      // Stage platform
      g.fillStyle = '#2ecc71'; g.strokeStyle = '#12352c'; g.lineWidth = 5;
      this.roundRectPath(g, -34, 6, 44, 10, 4); g.fill(); g.stroke();
      // Angled optical tube
      g.save(); g.translate(-6, -18); g.rotate(-0.42);
      g.fillStyle = '#38c776';
      this.roundRectPath(g, -11, -30, 22, 46, 5); g.fill(); g.stroke();
      g.fillStyle = '#1b4d3e';
      this.roundRectPath(g, -14, -36, 28, 12, 4); g.fill(); g.stroke();
      g.restore();
      // Pivot knob
      g.fillStyle = '#ffd54f'; g.strokeStyle = '#12352c'; g.lineWidth = 4;
      g.beginPath(); g.arc(24, -4, 9, 0, Math.PI * 2); g.fill(); g.stroke();
    } else if (catId === 'sport') {
      // Crisp black-and-white panelled football (soccer ball).
      const ball = g.createRadialGradient(-14, -16, 6, 0, 0, 50);
      ball.addColorStop(0, '#ffffff'); ball.addColorStop(1, '#dce3ec');
      g.fillStyle = ball;
      g.beginPath(); g.arc(0, 0, 48, 0, Math.PI * 2); g.fill();
      g.save();
      g.beginPath(); g.arc(0, 0, 46, 0, Math.PI * 2); g.clip();
      const poly = (px, py, rad) => {
        g.beginPath();
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
          g[i ? 'lineTo' : 'moveTo'](px + Math.cos(a) * rad, py + Math.sin(a) * rad);
        }
        g.closePath(); g.fill();
      };
      g.fillStyle = '#1c2028';
      g.strokeStyle = '#1c2028'; g.lineWidth = 5;
      poly(0, 0, 17);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        g.beginPath(); g.moveTo(Math.cos(a) * 16, Math.sin(a) * 16); g.lineTo(Math.cos(a) * 46, Math.sin(a) * 46); g.stroke();
        poly(Math.cos(a) * 44, Math.sin(a) * 44, 15);
      }
      g.restore();
      g.strokeStyle = '#1c2028'; g.lineWidth = 6.5;
      g.beginPath(); g.arc(0, 0, 48, 0, Math.PI * 2); g.stroke();
    }
    g.restore();
  },

  /* A slice of cake frosted and topped in the category's colour, matching the cherry on your piece. */
  drawCake(g, color) {
    g.save(); g.translate(136, 152); g.scale(0.84, 0.84);
    g.fillStyle = 'rgba(30,14,4,.28)'; g.beginPath(); g.ellipse(0, 66, 94, 15, 0, 0, 7); g.fill();
    const slice = () => { g.beginPath(); g.moveTo(-92, 58); g.lineTo(84, 58); g.lineTo(84, -26); g.lineTo(-92, 26); g.closePath(); };
    slice();
    const sp = g.createLinearGradient(-90, -20, 84, 60);
    sp.addColorStop(0, '#f8d58f'); sp.addColorStop(1, '#dfa24d');
    g.fillStyle = sp; g.fill();
    // Category-coloured jam stripe & thick glossy category-coloured frosting top.
    g.fillStyle = color; g.beginPath(); g.moveTo(-92, 40); g.lineTo(84, 20); g.lineTo(84, 34); g.lineTo(-92, 50); g.fill();
    g.fillStyle = color; g.beginPath(); g.moveTo(-92, 26); g.lineTo(84, -26); g.lineTo(84, -4); g.lineTo(-92, 40); g.fill();
    g.fillStyle = 'rgba(255,255,255,.34)'; g.beginPath(); g.moveTo(-88, 25); g.lineTo(80, -23); g.lineTo(80, -14); g.lineTo(-88, 31); g.fill();
    slice(); g.strokeStyle = '#5a320b'; g.lineWidth = 6.5; g.stroke();
    // Whipped cream dollop + oversized glossy cherry.
    g.fillStyle = '#fffdf7'; g.strokeStyle = 'rgba(90,50,11,.45)'; g.lineWidth = 4;
    g.beginPath(); g.ellipse(46, -24, 30, 14, 0, 0, 7); g.fill(); g.stroke();
    g.strokeStyle = '#1f7a38'; g.lineWidth = 7; g.lineCap = 'round';
    g.beginPath(); g.moveTo(50, -56); g.quadraticCurveTo(58, -90, 82, -96); g.stroke();
    g.fillStyle = color; g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 5; g.beginPath(); g.arc(48, -42, 28, 0, 7); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.88)'; g.beginPath(); g.arc(38, -51, 9, 0, 7); g.fill();
    g.restore();
  },

  faceTex(s) {
    const c = s.cat != null ? TRIVIA_CATEGORIES[s.cat] : null;
    if (s.kind === 'cake') return this.canvasTex('cake' + s.cat, g => {
      // Vivid category-coloured tile framed in gleaming gold so you immediately see BOTH "cake square" AND its subject from across the room.
      g.fillStyle = c.color; g.fillRect(0, 0, 256, 256);
      const sheen = g.createLinearGradient(0, 0, 256, 256);
      sheen.addColorStop(0, 'rgba(255,255,255,.32)');
      sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
      sheen.addColorStop(1, 'rgba(0,0,0,.28)');
      g.fillStyle = sheen; g.fillRect(0, 0, 256, 256);
      // Gleaming royal gold border + thin dark inlay so the gold frame pops against yellow/orange too.
      g.strokeStyle = '#ffcf48'; g.lineWidth = 18; g.strokeRect(9, 9, 238, 238);
      g.strokeStyle = 'rgba(70,38,4,.55)'; g.lineWidth = 4; g.strokeRect(19, 19, 218, 218);
      // Soft porcelain saucer directly underneath the cake slice so the cake stands out while the tile stays boldly coloured.
      g.save();
      g.fillStyle = 'rgba(255,252,242,.92)';
      g.strokeStyle = 'rgba(90,50,11,.45)'; g.lineWidth = 4;
      g.beginPath(); g.ellipse(134, 198, 90, 30, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      g.restore();
      this.drawCake(g, c.color);
      // Prominent ivory subject emblem medallion in the top-left corner of the cake tile.
      g.save();
      g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.arc(74, 78, 48, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fffdf7'; g.strokeStyle = '#ffcf48'; g.lineWidth = 6;
      g.beginPath(); g.arc(72, 72, 46, 0, Math.PI * 2); g.fill(); g.stroke();
      g.restore();
      this.drawCategoryIcon(g, c.id, 72, 72, 34);
    }, 256, false, 4);
    return this.canvasTex(s.kind + (s.cat ?? ''), g => {
      const base = s.kind === 'again' ? '#f5f1e6' : c.color;
      g.fillStyle = base; g.fillRect(0, 0, 256, 256);
      // Glossy top-left sheen and soft bottom bevel for a crisp tabletop-tile finish.
      const sheen = g.createLinearGradient(0, 0, 256, 256);
      sheen.addColorStop(0, 'rgba(255,255,255,.32)');
      sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
      sheen.addColorStop(1, 'rgba(0,0,0,.22)');
      g.fillStyle = sheen; g.fillRect(0, 0, 256, 256);
      g.strokeStyle = s.kind === 'again' ? 'rgba(130,115,92,.38)' : 'rgba(255,255,255,.55)';
      g.lineWidth = 8;
      this.roundRectPath(g, 16, 16, 224, 224, 26);
      g.stroke();
      if (s.kind === 'again') {
        this.drawDieTile(g);
      } else {
        // Bright ivory circular medallion behind the custom vector symbol for maximum contrast on every colour.
        g.save();
        g.fillStyle = 'rgba(0,0,0,.24)';
        g.beginPath(); g.arc(128, 134, 82, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fffdf7';
        g.beginPath(); g.arc(128, 128, 82, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 5;
        g.stroke();
        g.restore();
        this.drawCategoryIcon(g, c.id, 128, 128, 66);
      }
    }, 256, false, 4);
  },

  /* Illustrated character portrait medallion for a player's 3D piece, with instant emoji fallback. */
  tokenTex(tokenIdx, emoji, color) {
    const key = tokenIdx != null ? `tok${tokenIdx}:${color}` : `emoji${emoji}:${color}`;
    if (this.tex[key]) return this.tex[key];
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const drawFrame = img => {
      g.clearRect(0, 0, 256, 256);
      // Soft drop shadow + gold/player-colour circular medallion frame.
      g.save();
      g.fillStyle = 'rgba(0,0,0,.28)';
      g.beginPath(); g.arc(128, 136, 108, 0, 7); g.fill();
      g.fillStyle = '#fff9ee';
      g.beginPath(); g.arc(128, 128, 108, 0, 7); g.fill();
      g.save();
      g.beginPath(); g.arc(128, 128, 94, 0, 7); g.clip();
      const bg = g.createRadialGradient(128, 108, 10, 128, 128, 102);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(1, '#dce9f7');
      g.fillStyle = bg; g.fillRect(0, 0, 256, 256);
      if (img) {
        g.drawImage(img, 24, 24, 208, 208);
      } else {
        g.font = `154px ${this.emojiFont}`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(emoji, 128, 138);
      }
      g.restore();
      g.lineWidth = 14; g.strokeStyle = color;
      g.beginPath(); g.arc(128, 128, 101, 0, 7); g.stroke();
      g.lineWidth = 5; g.strokeStyle = '#ffdf78';
      g.beginPath(); g.arc(128, 128, 109, 0, 7); g.stroke();
      g.restore();
    };
    drawFrame(null);
    const t = new this.T.CanvasTexture(c);
    t.colorSpace = this.T.SRGBColorSpace;
    t.anisotropy = 2;
    if (tokenIdx != null) {
      const img = new Image();
      img.onload = () => { drawFrame(img); t.needsUpdate = true; };
      img.src = `icons/lobby/player-${tokenIdx}.webp`;
    }
    return (this.tex[key] = t);
  },

  /* Circular category emblem plaque for cottages and 3D cake toppers. */
  emblemTex(catIdx) {
    const c = TRIVIA_CATEGORIES[catIdx];
    return this.canvasTex('emb' + catIdx, g => {
      g.clearRect(0, 0, 256, 256);
      g.fillStyle = c.color;
      g.beginPath(); g.arc(128, 128, 114, 0, 7); g.fill();
      g.lineWidth = 14; g.strokeStyle = '#ffdf78';
      g.beginPath(); g.arc(128, 128, 107, 0, 7); g.stroke();
      g.fillStyle = '#fffdf7';
      g.beginPath(); g.arc(128, 128, 86, 0, 7); g.fill();
      this.drawCategoryIcon(g, c.id, 128, 128, 70);
    }, 256, false, 4);
  },

  /* ------------------------- Static geometry batcher ------------------------- */
  /* Combines static scenery shapes that share a material into one draw call, keeping the
     richer village fast on older TV laptops and well under the draw-call budget. */
  makeBatcher() {
    const T = this.T;
    const buckets = new Map();
    const keyOf = (mat, shadow, recv) => `${mat.uuid}|${shadow ? 1 : 0}|${recv ? 1 : 0}`;
    const getBucket = (mat, shadow, recv) => {
      const k = keyOf(mat, shadow, recv);
      let b = buckets.get(k);
      if (!b) buckets.set(k, b = { mat, shadow, recv, pos: [], norm: [], uv: [] });
      return b;
    };
    const pushGeo = (geo, mat, matrix, shadow = true, recv = true, range = null) => {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      if (matrix) g.applyMatrix4(matrix);
      const pAttr = g.attributes.position, nAttr = g.attributes.normal, uAttr = g.attributes.uv;
      const start = range ? range.start : 0;
      const count = range ? range.count : pAttr.count;
      const b = getBucket(mat, shadow, recv);
      const pArr = pAttr.array, nArr = nAttr ? nAttr.array : null, uArr = uAttr ? uAttr.array : null;
      for (let i = start; i < start + count; i++) {
        const i3 = i * 3, i2 = i * 2;
        b.pos.push(pArr[i3], pArr[i3 + 1], pArr[i3 + 2]);
        if (nArr) b.norm.push(nArr[i3], nArr[i3 + 1], nArr[i3 + 2]);
        else b.norm.push(0, 1, 0);
        if (uArr) b.uv.push(uArr[i2], uArr[i2 + 1]);
        else b.uv.push(0, 0);
      }
      g.dispose();
    };
    const flush = scene => {
      for (const b of buckets.values()) {
        if (!b.pos.length) continue;
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(b.pos, 3));
        g.setAttribute('normal', new T.Float32BufferAttribute(b.norm, 3));
        g.setAttribute('uv', new T.Float32BufferAttribute(b.uv, 2));
        const m = new T.Mesh(g, b.mat);
        m.castShadow = b.shadow;
        m.receiveShadow = b.recv;
        scene.add(m);
      }
      buckets.clear();
    };
    return { pushGeo, flush };
  },

  /* ------------------------- The village ------------------------- */
  build() {
    const T = this.T, { R, HUB, SEG } = CAKE, { sq, lanes, ringA } = CAKE_BOARD;
    const scene = this.scene;
    const batch = this.makeBatcher();

    // Helper: bake a local group of parts into the static batcher under a world transform.
    const bakePart = (root, geo, mat, at = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1], shadow = true, recv = true) => {
      const node = new T.Object3D();
      node.position.set(...at);
      node.rotation.set(...rot);
      node.scale.set(...scl);
      root.add(node);
      root.updateMatrixWorld(true);
      batch.pushGeo(geo, mat, node.matrixWorld, shadow, recv);
      root.remove(node);
    };

    // Winter twilight lighting: cool moonlit sky + warm directional sun (glowing windows,
    // fairy lights and golden snow pools provide local warmth without costly PointLights).
    scene.add(new T.HemisphereLight('#bfd9ff', '#283c56', 0.96));
    const sun = new T.DirectionalLight('#fff2db', 1.84);
    sun.position.set(15, 30, 17);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -23, right: 23, top: 23, bottom: -23, far: 95 });
    sun.shadow.bias = -0.0008;
    scene.add(sun);

    // Shared village materials.
    const snowMat = this.std('#f1f7fe', { roughness: 0.9 });
    const snowRoofMat = this.std('#f7fbff', { roughness: 0.86 });
    const trunkMat = this.std('#5c361b', { roughness: 0.88 });
    const woodTrimMat = this.std('#6b3f1e', { roughness: 0.78 });
    const doorMat = this.std('#6a3918', { roughness: 0.72 });
    const stoneMat = this.std('#767f8c', { roughness: 0.88 });
    const pineMat = new T.MeshStandardMaterial({ map: this.pineSnowTex(), roughness: 0.82 });
    const pineDarkMat = new T.MeshStandardMaterial({ map: this.pineSnowTex(), color: '#e6f3ea', roughness: 0.84 });
    const wreathMat = this.std('#207c39', { roughness: 0.72 });
    const berryMat = this.std('#d92638', { roughness: 0.35, emissive: '#7a0d18', emissiveIntensity: 0.25 });
    const ironMat = this.std('#242c36', { roughness: 0.45, metalness: 0.55 });
    const goldMat = this.std('#f5c44b', { roughness: 0.3, metalness: 0.45 });
    const goldGlowMat = new T.MeshBasicMaterial({ color: '#ffe57a' });
    const fairyMat = new T.MeshBasicMaterial({ color: '#ffea94' });
    this.twinkleMats.push(fairyMat);
    const lanternMat = new T.MeshBasicMaterial({ color: '#fff3b8' });
    const winMat = new T.MeshBasicMaterial({ map: this.windowTex() });
    const brickTex = this.brickTex(); brickTex.repeat.set(1.2, 1.4);
    const brickMat = new T.MeshStandardMaterial({ map: brickTex, roughness: 0.88 });
    const plateMat = this.std('#f2eadc', { roughness: 0.3, metalness: 0.08 });
    const spongeMat = this.std('#ecb865', { roughness: 0.82 });
    const jamMat = this.std('#b81750', { roughness: 0.45 });
    const icingMat = this.std('#fffaf0', { roughness: 0.36 });
    const coalMat = this.std('#1d2229', { roughness: 0.5 });
    const scarfMat = this.std('#d62e39', { roughness: 0.72 });
    const carrotMat = this.std('#f2781c', { roughness: 0.65 });
    const glowDecalMat = new T.MeshBasicMaterial({ map: this.warmGlowTex(), transparent: true, opacity: 0.86, depthWrite: false });

    // Wooden tabletop rim & sculpted snow island.
    const woodSideTex = this.woodTex(); woodSideTex.repeat.set(10, 1);
    const woodRimMat = new T.MeshStandardMaterial({ map: woodSideTex, roughness: 0.62, metalness: 0.05 });
    const woodLipMat = this.std('#7d4b23', { roughness: 0.58 });
    const islandR = R + 6.35;
    this.add(new T.CylinderGeometry(islandR + 0.52, islandR + 0.82, 1.25, 64), woodRimMat, [0, -0.68, 0], false);
    const rimLip = this.add(new T.TorusGeometry(islandR + 0.35, 0.24, 8, 64), woodLipMat, [0, -0.06, 0], false);
    rimLip.rotation.x = Math.PI / 2;
    const snowDiscGeo = new T.CylinderGeometry(islandR, islandR + 0.16, 0.9, 64);
    const snowTopMat = new T.MeshStandardMaterial({ map: this.snowGroundTex(), roughness: 0.92 });
    const snowDisc = new T.Mesh(snowDiscGeo, [snowMat, snowTopMat, snowMat]);
    snowDisc.position.set(0, -0.45, 0);
    snowDisc.receiveShadow = true;
    scene.add(snowDisc);
    // Smooth continuous snow bank tucked cleanly inside the wooden tabletop rim.
    const snowBank = this.add(new T.TorusGeometry(islandR - 0.08, 0.32, 8, 64), snowMat, [0, -0.02, 0], false);
    snowBank.rotation.x = Math.PI / 2;
    snowBank.scale.set(1, 1, 0.42);

    // Cobblestone ring road & six curving cobblestone lanes.
    const cobbleRingTex = this.cobbleTex();
    cobbleRingTex.repeat.set(1, 1);
    const roadRingMat = new T.MeshStandardMaterial({ map: cobbleRingTex, roughness: 0.88 });
    const roadLaneMat = new T.MeshStandardMaterial({ map: this.cobbleTex(), roughness: 0.88 });
    const curbMat = this.std('#c9d8e8', { roughness: 0.9 });

    const ringStrip = (r0, r1, mat, y, uRepeat) => {
      const segs = 96, pos = [], norm = [], uv = [], idx = [];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), u = (i / segs) * uRepeat;
        pos.push(ca * r0, y, sa * r0, ca * r1, y, sa * r1);
        norm.push(0, 1, 0, 0, 1, 0);
        uv.push(u, 0, u, 1);
        if (i) { const k = (i - 1) * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(norm, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      const m = new T.Mesh(g, mat);
      m.receiveShadow = true;
      scene.add(m);
    };
    ringStrip(R - 1.28, R + 1.28, curbMat, 0.006, 1);
    ringStrip(R - 1.12, R + 1.12, roadRingMat, 0.015, 34);

    const ribbon = (lane, w, mat, y, uScale) => {
      const curve = new T.CubicBezierCurve3(...lane.P.map(([x, z]) => new T.Vector3(x, 0, z)));
      const pts = curve.getSpacedPoints(48), pos = [], norm = [], uv = [], idx = [];
      let dist = 0;
      pts.forEach((p, i) => {
        if (i) dist += p.distanceTo(pts[i - 1]);
        const t = curve.getTangentAt(i / 48), nx = -t.z, nz = t.x;
        pos.push(p.x + nx * w, y, p.z + nz * w, p.x - nx * w, y, p.z - nz * w);
        norm.push(0, 1, 0, 0, 1, 0);
        uv.push(dist * uScale, 0, dist * uScale, 1);
        // Upward (+Y) counter-clockwise winding so cobblestone lanes receive full sunlight.
        if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      });
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(norm, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      const m = new T.Mesh(g, mat);
      m.receiveShadow = true;
      scene.add(m);
    };
    for (const l of lanes) { ribbon(l, 1.26, curbMat, 0.007, 0.4); ribbon(l, 1.1, roadLaneMat, 0.016, 0.44); }

    // The 72 board squares: batched by material so every glossy rounded tile shares one draw call per type.
    // Tiles sit flush on the road (receive shadows without casting thousands of extra shadow triangles).
    const tileGeos = {}, sides = {}, tops = {};
    const tileGeo = size => tileGeos[size] || (tileGeos[size] = new T.RoundedBoxGeometry(size, 0.24, size, 2, 0.09));
    const tileNode = new T.Object3D();
    for (const s of Object.values(sq)) {
      if (s.kind === 'hub') { s.top = 0.34; continue; }
      const size = s.kind === 'cake' ? 2.0 : 1.54, key = s.kind + (s.cat ?? '');
      const sideKey = s.cat ?? 'white';
      const side = sides[sideKey] || (sides[sideKey] = this.std(s.cat != null ? TRIVIA_CATEGORIES[s.cat].color : '#e6dfd2', { roughness: 0.45 }));
      const top = tops[key] || (tops[key] = new T.MeshStandardMaterial({ map: this.faceTex(s), roughness: 0.42 }));
      const g = tileGeo(size), gr = g.groups;
      tileNode.position.set(s.x, 0.12, s.z);
      tileNode.rotation.set(0, s.yaw, 0);
      tileNode.scale.set(1, 1, 1);
      tileNode.updateMatrixWorld(true);
      // Group 2 is the +y top face; groups 0,1,3,4,5 are the sides and underside.
      for (let gi = 0; gi < gr.length; gi++) {
        batch.pushGeo(g, gi === 2 ? top : side, tileNode.matrixWorld, false, true, gr[gi]);
      }
      s.top = 0.24;
    }
    for (const g of Object.values(tileGeos)) g.dispose();

    // Reusable primitive geometries for cottages, trees, lamps, snowmen, and cake slices.
    const unitBox = new T.BoxGeometry(1, 1, 1);
    const unitCyl = new T.CylinderGeometry(1, 1, 1, 12);
    const unitCone = new T.ConeGeometry(1, 1, 12);
    const pineCone = new T.ConeGeometry(1, 1, 8);
    const unitSphere = new T.SphereGeometry(1, 10, 8);
    const unitPlane = new T.PlaneGeometry(1, 1);
    const wreathGeo = new T.TorusGeometry(0.2, 0.06, 6, 12);
    const eaveBulbGeo = new T.SphereGeometry(0.055, 5, 4);

    // Cottage roof prism (overhanging snow-draped gable).
    const roofTri = new T.Shape([new T.Vector2(-1.62, 0), new T.Vector2(1.62, 0), new T.Vector2(0, 1.25)]);
    const roofBaseGeo = new T.ExtrudeGeometry(roofTri, { depth: 2.86, bevelEnabled: false });
    roofBaseGeo.translate(0, 0, -1.43);
    const roofTrimTri = new T.Shape([new T.Vector2(-1.58, 0), new T.Vector2(1.58, 0), new T.Vector2(0, 1.2)]);
    const roofTrimGeo = new T.ExtrudeGeometry(roofTrimTri, { depth: 2.7, bevelEnabled: false });
    roofTrimGeo.translate(0, 0, -1.35);
    const glowDiskGeo = new T.PlaneGeometry(3.2, 3.2);
    glowDiskGeo.rotateX(-Math.PI / 2);

    // Build a snow-dusted evergreen pine tree into the static batcher.
    const addPineTree = (x, z, s, rot = 0) => {
      const root = new T.Object3D();
      root.position.set(x, 0, z);
      root.rotation.y = rot;
      bakePart(root, unitCyl, trunkMat, [0, 0.3 * s, 0], [0, 0, 0], [0.16 * s, 0.6 * s, 0.16 * s]);
      const tiers = [
        { r: 0.94, h: 1.05, y: 0.94 },
        { r: 0.74, h: 0.95, y: 1.54 },
        { r: 0.5, h: 0.86, y: 2.1 },
      ];
      tiers.forEach((t, idx) => {
        bakePart(root, pineCone, idx % 2 ? pineDarkMat : pineMat, [0, t.y * s, 0], [0, idx * 0.45, 0], [t.r * s, t.h * s, t.r * s]);
      });
    };

    // Build a Victorian dark-iron lamppost with glowing lantern & warm golden snow pool.
    const addStreetLamp = (x, z) => {
      const root = new T.Object3D();
      root.position.set(x, 0, z);
      bakePart(root, unitCyl, ironMat, [0, 0.16, 0], [0, 0, 0], [0.18, 0.32, 0.18]);
      bakePart(root, unitCyl, ironMat, [0, 1.18, 0], [0, 0, 0], [0.075, 1.9, 0.075]);
      bakePart(root, unitBox, ironMat, [0, 1.98, 0], [0, 0, 0], [0.46, 0.06, 0.06]);
      bakePart(root, unitCyl, ironMat, [0, 2.15, 0], [0, 0, 0], [0.18, 0.08, 0.18]);
      bakePart(root, unitCyl, lanternMat, [0, 2.38, 0], [0, 0, 0], [0.22, 0.4, 0.22], false, false);
      bakePart(root, unitCone, ironMat, [0, 2.68, 0], [0, Math.PI / 4, 0], [0.3, 0.24, 0.3]);
      bakePart(root, unitSphere, ironMat, [0, 2.83, 0], [0, 0, 0], [0.06, 0.06, 0.06], false, false);
      bakePart(root, glowDiskGeo, glowDecalMat, [0, 0.025, 0], [0, 0, 0], [1.65, 1, 1.65], false, false);
    };

    // Build a cheerful little snowman with top hat, red scarf, and carrot nose.
    const addSnowman = (x, z, rot) => {
      const root = new T.Object3D();
      root.position.set(x, 0, z);
      root.rotation.y = rot;
      bakePart(root, unitSphere, snowRoofMat, [0, 0.36, 0], [0, 0, 0], [0.44, 0.4, 0.44]);
      bakePart(root, unitSphere, snowRoofMat, [0, 0.84, 0], [0, 0, 0], [0.33, 0.31, 0.33]);
      bakePart(root, unitSphere, snowRoofMat, [0, 1.24, 0], [0, 0, 0], [0.24, 0.23, 0.24]);
      // Scarf & dangling tail.
      bakePart(root, unitCyl, scarfMat, [0, 1.04, 0], [0, 0, 0], [0.26, 0.11, 0.26], false, true);
      bakePart(root, unitBox, scarfMat, [0.16, 0.88, 0.18], [0.1, 0, -0.2], [0.1, 0.28, 0.06], false, true);
      // Top hat.
      bakePart(root, unitCyl, coalMat, [0, 1.44, 0], [0, 0, 0], [0.29, 0.05, 0.29]);
      bakePart(root, unitCyl, scarfMat, [0, 1.5, 0], [0, 0, 0], [0.2, 0.07, 0.2], false, true);
      bakePart(root, unitCyl, coalMat, [0, 1.65, 0], [0, 0, 0], [0.19, 0.26, 0.19]);
      // Carrot nose, coal eyes, buttons, and stick arms.
      bakePart(root, unitCone, carrotMat, [0, 1.24, 0.3], [Math.PI / 2, 0, 0], [0.055, 0.24, 0.055], false, false);
      [-0.08, 0.08].forEach(ex => bakePart(root, unitSphere, coalMat, [ex, 1.31, 0.21], [0, 0, 0], [0.032, 0.032, 0.032], false, false));
      [0.74, 0.9].forEach(by => bakePart(root, unitSphere, coalMat, [0, by, 0.32], [0, 0, 0], [0.035, 0.035, 0.035], false, false));
      bakePart(root, unitCyl, trunkMat, [-0.42, 0.92, 0], [0, 0, 0.85], [0.025, 0.55, 0.025], false, false);
      bakePart(root, unitCyl, trunkMat, [0.42, 0.92, 0], [0, 0, -0.85], [0.025, 0.55, 0.025], false, false);
    };

    // Solid watertight 3D cake slice (ExtrudeGeometry pie wedge) sitting on a gold-rimmed porcelain plate.
    const cakeWedgeGeo = (h, r = 1) => {
      const sh = new T.Shape();
      sh.moveTo(0, 0);
      sh.absarc(0, 0, r, -Math.PI / 4.2, Math.PI / 4.2, false);
      sh.closePath();
      const g = new T.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 10 });
      g.rotateX(-Math.PI / 2);
      return g;
    };
    const wBottom = cakeWedgeGeo(0.32, 1.0);
    const wJam = cakeWedgeGeo(0.11, 1.01);
    const wTop = cakeWedgeGeo(0.28, 1.0);
    const wIcing = cakeWedgeGeo(0.18, 1.045);
    const plateRimGeo = new T.TorusGeometry(1.06, 0.055, 6, 20);
    plateRimGeo.rotateX(Math.PI / 2);

    const addPlatedCake = (x, z, rot, color, catIdx) => {
      const root = new T.Object3D();
      root.position.set(x, 0, z);
      root.rotation.y = rot;
      // Category-frosted cake slice on a colour-trimmed porcelain saucer + upright subject emblem topper.
      const catFrostMat = this.std(color, { roughness: 0.28, metalness: 0.08, emissive: color, emissiveIntensity: 0.14 });
      bakePart(root, unitCyl, plateMat, [0, 0.06, 0], [0, 0, 0], [1.14, 0.12, 1.14], false, true);
      bakePart(root, plateRimGeo, catFrostMat, [0, 0.12, 0], [0, 0, 0], [1.03, 1, 1.03], false, true);
      const s = 1.28, ox = -0.56 * s;
      bakePart(root, wBottom, spongeMat, [ox, 0.12, 0], [0, 0, 0], [s, s, s]);
      bakePart(root, wJam, catFrostMat, [ox, 0.12 + 0.32 * s, 0], [0, 0, 0], [s, s, s], false, true);
      bakePart(root, wTop, spongeMat, [ox, 0.12 + 0.43 * s, 0], [0, 0, 0], [s, s, s]);
      bakePart(root, wIcing, catFrostMat, [ox, 0.12 + 0.71 * s, 0], [0, 0, 0], [s, s, s]);
      // Whipped cream dollop + oversized glossy category cherry + curved green stem.
      const cx = ox + 0.68 * s;
      bakePart(root, unitSphere, icingMat, [cx, 0.12 + 0.9 * s, 0], [0, 0, 0], [0.24 * s, 0.12 * s, 0.24 * s], false, true);
      const chMat = this.std(color, { roughness: 0.14, metalness: 0.15, emissive: color, emissiveIntensity: 0.28 });
      bakePart(root, unitSphere, chMat, [cx, 0.12 + 1.09 * s, 0], [0, 0, 0], [0.23 * s, 0.23 * s, 0.23 * s]);
      bakePart(root, unitCyl, wreathMat, [cx + 0.04 * s, 0.12 + 1.34 * s, 0], [0, 0, -0.35], [0.035 * s, 0.28 * s, 0.035 * s], false, false);
      // Always-facing circular subject emblem floating cleanly above each cake so every subject reads at a glance.
      const badge = new T.Sprite(new T.SpriteMaterial({ map: this.emblemTex(catIdx) }));
      badge.scale.setScalar(1.64);
      badge.position.set(x, 2.9, z);
      scene.add(badge);
    };

    // Six cosy colour-coded cottages + plated cake slices around the outer ring.
    const props = [];   // keep track of cottage & cake locations for tree clearance
    TRIVIA_CATEGORIES.forEach((c, k) => {
      const a = ringA(k * SEG);
      const hx = Math.cos(a) * (R + 3.5), hz = Math.sin(a) * (R + 3.5);
      props.push([hx, hz, 2.7]);
      const root = new T.Object3D();
      root.position.set(hx, 0, hz);
      root.rotation.y = -a - Math.PI / 2;

      // Deepen slightly bright category hues so cottages feel warm and storybook-rich.
      const wallCol = new T.Color(c.color).lerp(new T.Color('#1d1814'), 0.16);
      const wallMat = this.std(wallCol, { roughness: 0.72 });

      // Stone foundation + doorstep + warm doorway light pool.
      bakePart(root, unitBox, stoneMat, [0, 0.13, 0], [0, 0, 0], [2.98, 0.26, 2.48], false, true);
      bakePart(root, unitBox, stoneMat, [0, 0.08, 1.36], [0, 0, 0], [0.95, 0.16, 0.34], false, true);
      bakePart(root, glowDiskGeo, glowDecalMat, [0, 0.025, 1.85], [0, 0, 0], [1.25, 1, 1.25], false, false);

      // Main walls + corner timber posts.
      bakePart(root, unitBox, wallMat, [0, 1.08, 0], [0, 0, 0], [2.74, 1.68, 2.24]);
      [[-1.36, -1.11], [1.36, -1.11], [-1.36, 1.11], [1.36, 1.11]].forEach(([cx, cz]) => {
        bakePart(root, unitBox, woodTrimMat, [cx, 1.08, cz], [0, 0, 0], [0.16, 1.74, 0.16], false, true);
      });

      // Overhanging snow-draped gable roof with timber eaves + plush rounded snow ridge & lips.
      bakePart(root, roofTrimGeo, woodTrimMat, [0, 1.91, 0], [0, 0, 0], [1, 1, 1], false, true);
      bakePart(root, roofBaseGeo, snowRoofMat, [0, 1.96, 0]);
      bakePart(root, unitCyl, snowRoofMat, [0, 3.18, 0], [Math.PI / 2, 0, 0], [0.18, 2.9, 0.18], false, true);
      [-1.56, 1.56].forEach(ex => {
        bakePart(root, unitCyl, snowRoofMat, [ex, 1.99, 0], [Math.PI / 2, 0, 0], [0.16, 2.9, 0.16], false, true);
      });

      // Brick chimney with snow cap on the roof slope.
      bakePart(root, unitBox, brickMat, [0.82, 2.88, -0.35], [0, 0, 0], [0.54, 1.05, 0.54]);
      bakePart(root, unitBox, stoneMat, [0.82, 3.4, -0.35], [0, 0, 0], [0.64, 0.12, 0.64], false, true);
      bakePart(root, unitBox, snowRoofMat, [0.82, 3.49, -0.35], [0, 0, 0], [0.66, 0.12, 0.66], false, true);

      // Front door with golden Epiphany star medallion, brass knob, and snow-dusted porch lintel (+Z faces inward).
      bakePart(root, unitBox, woodTrimMat, [0, 0.7, 1.14], [0, 0, 0], [0.74, 1.02, 0.08], false, true);
      bakePart(root, unitBox, doorMat, [0, 0.68, 1.17], [0, 0, 0], [0.6, 0.92, 0.08], false, true);
      bakePart(root, unitBox, snowRoofMat, [0, 1.23, 1.21], [0, 0, 0], [0.86, 0.09, 0.2], false, true);
      bakePart(root, wreathGeo, goldMat, [0, 0.83, 1.23], [0, 0, 0], [0.82, 0.82, 0.82], false, false);
      bakePart(root, unitSphere, goldGlowMat, [0, 0.83, 1.25], [0, 0, 0], [0.09, 0.09, 0.06], false, false);
      bakePart(root, unitSphere, goldMat, [0.21, 0.66, 1.23], [0, 0, 0], [0.04, 0.04, 0.04], false, false);

      // Glowing mullioned windows on ALL 4 walls so bottom & side cottages glow warmly too.
      const addWin = (wx, wy, wz, ry, w = 0.52, h = 0.52) => {
        bakePart(root, unitPlane, winMat, [wx, wy, wz], [0, ry, 0], [w, h, 1], false, false);
        bakePart(root, unitBox, snowRoofMat, [wx + Math.sin(ry) * 0.05, wy - h * 0.52, wz + Math.cos(ry) * 0.05], [0, ry, 0], [w + 0.14, 0.09, 0.14], false, true);
      };
      // Front (+Z) flanking windows + gable attic window.
      addWin(-0.84, 0.96, 1.14, 0);
      addWin(0.84, 0.96, 1.14, 0);
      addWin(0, 2.42, 1.44, 0, 0.44, 0.44);
      // Back (-Z) two warm windows + attic window (visible on the bottom half of the board!).
      addWin(-0.68, 1.02, -1.14, Math.PI);
      addWin(0.68, 1.02, -1.14, Math.PI);
      addWin(0, 2.42, -1.44, Math.PI, 0.44, 0.44);
      // Left (-X) and right (+X) side walls.
      [-0.5, 0.5].forEach(sz => {
        addWin(-1.39, 1.02, sz, -Math.PI / 2, 0.48, 0.48);
        addWin(1.39, 1.02, sz, Math.PI / 2, 0.48, 0.48);
      });

      // Warm fairy-light bulbs strung along both front and back gable eaves.
      [-1.44, 1.44].forEach(gz => {
        for (let i = -3; i <= 3; i++) {
          const frac = i / 3;
          const bx = frac * 1.44, by = 1.96 + (1 - Math.abs(frac)) * 1.16;
          bakePart(root, eaveBulbGeo, fairyMat, [bx, by, gz], [0, 0, 0], [1, 1, 1], false, false);
        }
      });

      // Crisp category medallion plaque mounted on both front and back walls so all 6 cottages read from the TV angle.
      const signMat = new T.MeshBasicMaterial({ map: this.emblemTex(k), transparent: true });
      bakePart(root, unitPlane, signMat, [0, 1.59, 1.24], [0, 0, 0], [0.64, 0.64, 1], false, false);
      bakePart(root, unitPlane, signMat, [0, 1.59, -1.24], [0, Math.PI, 0], [0.64, 0.64, 1], false, false);

      // Plated cake slice beside the cottage.
      const ca = a + 0.21;
      const cx = Math.cos(ca) * (R + 3.05), cz = Math.sin(ca) * (R + 3.05);
      props.push([cx, cz, 2.0]);
      addPlatedCake(cx, cz, -ca + 0.55, c.color, k);
    });

    // The Market Square: gold-rimmed star-inlaid cobblestone plaza & Three Kings Crown monument.
    const hubTopMat = new T.MeshStandardMaterial({ map: this.hubPlazaTex(), roughness: 0.5 });
    const hubCyl = new T.Mesh(new T.CylinderGeometry(HUB, HUB + 0.14, 0.34, 48), [goldMat, hubTopMat, stoneMat]);
    hubCyl.position.set(0, 0.17, 0);
    hubCyl.castShadow = hubCyl.receiveShadow = true;
    scene.add(hubCyl);
    const hubRim = this.add(new T.TorusGeometry(HUB - 0.04, 0.08, 8, 48), goldMat, [0, 0.34, 0], false);
    hubRim.rotation.x = Math.PI / 2;

    // Three Kings Centrepiece: stepped royal pedestal, jewelled golden Crown, radiant 8-pointed Star of Bethlehem, and the Three Gifts of the Magi.
    const royalPurpleMat = this.std('#47207a', { roughness: 0.52, metalness: 0.12 });
    const royalVelvetMat = this.std('#a6142c', { roughness: 0.62, metalness: 0.06 });
    const royalMarbleMat = this.std('#e8dfcf', { roughness: 0.45, metalness: 0.06 });
    const rubyMat = this.std('#e52244', { roughness: 0.14, metalness: 0.25, emissive: '#a00c26', emissiveIntensity: 0.42 });
    const sapphireMat = this.std('#1d72f0', { roughness: 0.14, metalness: 0.25, emissive: '#0c3da0', emissiveIntensity: 0.42 });
    const emeraldMat = this.std('#1eb864', { roughness: 0.14, metalness: 0.25, emissive: '#0c6b36', emissiveIntensity: 0.42 });
    const crownBandGeo = new T.CylinderGeometry(0.79, 0.72, 0.42, 24);
    const crownRimGeo = new T.TorusGeometry(0.75, 0.085, 8, 28);
    crownRimGeo.rotateX(Math.PI / 2);
    const pedTrimGeo = new T.TorusGeometry(0.84, 0.055, 8, 28);
    pedTrimGeo.rotateX(Math.PI / 2);

    const centerRoot = new T.Object3D();
    bakePart(centerRoot, glowDiskGeo, glowDecalMat, [0, 0.355, 0], [0, 0, 0], [1.55, 1, 1.55], false, false);
    // Stepped royal pedestal (max radius 0.94, clear of pieces standing at 2.05).
    bakePart(centerRoot, unitCyl, royalPurpleMat, [0, 0.52, 0], [0, 0, 0], [0.94, 0.36, 0.94]);
    bakePart(centerRoot, pedTrimGeo, goldMat, [0, 0.7, 0], [0, 0, 0], [1.08, 1, 1.08], false, true);
    bakePart(centerRoot, unitCyl, royalMarbleMat, [0, 0.92, 0], [0, 0, 0], [0.76, 0.44, 0.76]);
    bakePart(centerRoot, pedTrimGeo, goldMat, [0, 1.14, 0], [0, 0, 0], [0.94, 1, 0.94], false, true);

    // Grand Royal Crown: crimson velvet cushion inside a gleaming jewelled golden circlet.
    bakePart(centerRoot, crownBandGeo, goldMat, [0, 1.38, 0], [0, 0, 0], [1, 1, 1]);
    bakePart(centerRoot, crownRimGeo, goldMat, [0, 1.18, 0], [0, 0, 0], [1, 1, 1]);
    bakePart(centerRoot, crownRimGeo, goldMat, [0, 1.58, 0], [0, 0, 0], [1.06, 0.8, 1.06]);
    bakePart(centerRoot, unitSphere, royalVelvetMat, [0, 1.62, 0], [0, 0, 0], [0.72, 0.52, 0.72]);
    // 8 royal crown points with pearl tips and alternating Ruby / Sapphire / Emerald jewels.
    const gemMats = [rubyMat, sapphireMat, emeraldMat];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const tall = i % 2 === 0;
      const rx = Math.cos(ang) * 0.77, rz = Math.sin(ang) * 0.77;
      const ph = tall ? 0.62 : 0.44;
      bakePart(centerRoot, unitCone, goldMat, [rx, 1.56 + ph / 2, rz], [0, ang, 0], [tall ? 0.17 : 0.13, ph, tall ? 0.17 : 0.13]);
      bakePart(centerRoot, unitSphere, goldGlowMat, [rx, 1.56 + ph + 0.04, rz], [0, 0, 0], [tall ? 0.085 : 0.065, tall ? 0.085 : 0.065, tall ? 0.085 : 0.065], false, false);
      bakePart(centerRoot, unitSphere, gemMats[i % 3], [Math.cos(ang) * 0.81, 1.38, Math.sin(ang) * 0.81], [0, 0, 0], [0.095, 0.115, 0.075], false, false);
    }
    // Golden royal finial orb and slender spire rising to the Star of Bethlehem.
    bakePart(centerRoot, unitSphere, goldMat, [0, 2.22, 0], [0, 0, 0], [0.22, 0.22, 0.22]);
    bakePart(centerRoot, unitCyl, goldMat, [0, 2.55, 0], [0, 0, 0], [0.055, 0.52, 0.055], false, false);
    // Ring of warm twinkling starlight bulbs around the pedestal ledge.
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      bakePart(centerRoot, eaveBulbGeo, fairyMat, [Math.cos(ang) * 0.9, 0.73, Math.sin(ang) * 0.9], [0, 0, 0], [1.2, 1.2, 1.2], false, false);
    }

    // Radiant beveled 8-pointed golden Star of Bethlehem gently turning above the crown.
    const starShape = new T.Shape();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + Math.PI / 2;
      const r = i % 2 ? 0.22 : (i % 4 === 0 ? 0.66 : 0.44);
      starShape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    const starGeo = new T.ExtrudeGeometry(starShape, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 1 });
    starGeo.translate(0, 0, -0.07);
    this.star = this.add(starGeo, goldGlowMat, [0, 3.42, 0], false);

    // The Three Gifts of the Magi arranged cleanly around the pedestal (radius 1.0, clear of pieces at 2.05).
    const gifts = [
      { ang: 0.45, mat: emeraldMat, trim: goldMat, kind: 'chest' },   // Gold treasure chest
      { ang: 2.54, mat: sapphireMat, trim: goldMat, kind: 'urn' },    // Frankincense royal censer
      { ang: 4.64, mat: royalPurpleMat, trim: goldMat, kind: 'box' }, // Myrrh jewelled casket
    ];
    gifts.forEach(gf => {
      const pr = new T.Object3D();
      pr.position.set(Math.cos(gf.ang) * 1.02, 0.34, Math.sin(gf.ang) * 1.02);
      pr.rotation.y = -gf.ang + Math.PI / 2;
      pr.scale.setScalar(0.84);
      if (gf.kind === 'chest') {
        bakePart(pr, unitBox, gf.mat, [0, 0.16, 0], [0, 0, 0], [0.46, 0.28, 0.34], false, true);
        bakePart(pr, unitCyl, gf.mat, [0, 0.31, 0], [0, 0, Math.PI / 2], [0.16, 0.46, 0.16], false, true);
        bakePart(pr, unitBox, gf.trim, [0, 0.22, 0], [0, 0, 0], [0.49, 0.06, 0.37], false, false);
        bakePart(pr, unitBox, gf.trim, [-0.14, 0.22, 0], [0, 0, 0], [0.06, 0.36, 0.37], false, false);
        bakePart(pr, unitBox, gf.trim, [0.14, 0.22, 0], [0, 0, 0], [0.06, 0.36, 0.37], false, false);
      } else if (gf.kind === 'urn') {
        bakePart(pr, unitCyl, gf.trim, [0, 0.06, 0], [0, 0, 0], [0.18, 0.12, 0.18], false, true);
        bakePart(pr, unitSphere, gf.mat, [0, 0.24, 0], [0, 0, 0], [0.22, 0.2, 0.22], false, true);
        bakePart(pr, unitCyl, gf.trim, [0, 0.41, 0], [0, 0, 0], [0.14, 0.1, 0.14], false, false);
        bakePart(pr, unitCone, gf.trim, [0, 0.54, 0], [0, 0, 0], [0.14, 0.2, 0.14], false, false);
      } else {
        bakePart(pr, unitBox, gf.mat, [0, 0.16, 0], [0, 0, 0], [0.42, 0.32, 0.38], false, true);
        bakePart(pr, unitBox, gf.trim, [0, 0.16, 0], [0, 0, 0], [0.45, 0.34, 0.07], false, false);
        bakePart(pr, unitBox, gf.trim, [0, 0.16, 0], [0, 0, 0], [0.07, 0.34, 0.41], false, false);
        bakePart(pr, unitSphere, rubyMat, [0, 0.36, 0], [0, 0, 0], [0.08, 0.08, 0.08], false, false);
      }
    });

    // Evenly balanced village greenery, Victorian lampposts, and snowmen across all 6 wedges.
    const sqList = Object.values(sq);
    const lanePts = lanes.flatMap(l => l.pts);
    const placed = [];
    const isClear = (x, z, minProp = 2.0, minLane = 1.75) => {
      const r = Math.hypot(x, z);
      if (r < HUB + 1.5 || r > islandR - 1.15) return false;
      if (Math.abs(r - R) < 2.05) return false;
      if (sqList.some(s => Math.hypot(s.x - x, s.z - z) < 2.15)) return false;
      if (lanePts.some(([px, pz]) => Math.hypot(px - x, pz - z) < minLane)) return false;
      if (props.some(([px, pz, pr]) => Math.hypot(px - x, pz - z) < pr)) return false;
      if (placed.some(([px, pz, pr]) => Math.hypot(px - x, pz - z) < Math.max(minProp, pr))) return false;
      return true;
    };

    let seed = 29;
    const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const tryPlaceInWedge = (k, rMin, rMax, tries, minGap, fn) => {
      const a0 = ringA(k * SEG), span = Math.PI / 3;
      for (let i = 0; i < tries; i++) {
        const a = a0 + (0.12 + rnd() * 0.76) * span;
        const r = rMin + rnd() * (rMax - rMin);
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (isClear(x, z, minGap)) { placed.push([x, z, minGap]); fn(x, z, a); return true; }
      }
      return false;
    };

    // 1 Victorian streetlamp in every wedge, plus 2 snow-tipped pines per wedge, plus 4 snowmen.
    for (let k = 0; k < 6; k++) {
      tryPlaceInWedge(k, HUB + 2.3, R - 3.0, 260, 2.2, (x, z) => addStreetLamp(x, z));
      if (k === 0 || k === 2 || k === 3 || k === 5) {
        tryPlaceInWedge(k, HUB + 2.4, R - 2.6, 260, 2.0, (x, z, a) => addSnowman(x, z, -a + Math.PI / 2));
      }
      for (let t = 0; t < 2; t++) {
        tryPlaceInWedge(k, HUB + 2.2, R - 2.3, 300, 2.1, (x, z) => addPineTree(x, z, 0.78 + rnd() * 0.36, rnd() * 6));
      }
      // 2 outer snow-tipped pines framing the snowy rim between cottages.
      for (let t = 0; t < 2; t++) {
        tryPlaceInWedge(k, R + 2.7, islandR - 1.35, 300, 2.15, (x, z) => addPineTree(x, z, 0.8 + rnd() * 0.38, rnd() * 6));
      }
    }

    // Flush all static scenery batches into single draw calls per material, then free template geometries.
    batch.flush(scene);
    [unitBox, unitCyl, unitCone, pineCone, unitSphere, unitPlane, wreathGeo, eaveBulbGeo, roofBaseGeo, roofTrimGeo,
      glowDiskGeo, wBottom, wJam, wTop, wIcing, plateRimGeo, crownBandGeo, crownRimGeo, pedTrimGeo].forEach(g => g.dispose());

    // Background golden Epiphany stars in the royal midnight sky.
    const starPos = [];
    for (let i = 0; i < 240; i++) {
      const a = rnd() * Math.PI * 2, r = 24 + rnd() * 52;
      starPos.push(Math.cos(a) * r, -16 + rnd() * 30, Math.sin(a) * r);
    }
    const sg = new T.BufferGeometry();
    sg.setAttribute('position', new T.Float32BufferAttribute(starPos, 3));
    scene.add(new T.Points(sg, new T.PointsMaterial({ color: '#ffeab8', size: 0.26, transparent: true, opacity: 0.8 })));

    // Falling snow.
    const pos = [];
    for (let i = 0; i < 520; i++) pos.push((rnd() - 0.5) * 56, rnd() * 26, (rnd() - 0.5) * 56);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    this.snow = new T.Points(g, new T.PointsMaterial({ color: '#ffffff', size: 0.15, transparent: true, opacity: 0.82 }));
    scene.add(this.snow);
  },

  /* ------------------------- Pieces ------------------------- */
  /* A glossy cake tray in the player's colour with a gold rim, their illustrated portrait on top,
     and a shiny cherry for each cake slice they've won. */
  makePiece(p) {
    const T = this.T, g = new T.Group();
    const base = new T.Mesh(new T.CylinderGeometry(0.62, 0.69, 0.34, 24), this.std(p.color, { roughness: 0.3, metalness: 0.1 }));
    base.position.y = 0.17; g.add(base);
    const goldBand = new T.Mesh(new T.TorusGeometry(0.62, 0.038, 6, 24), this.std('#f5c44b', { roughness: 0.28, metalness: 0.5 }));
    goldBand.rotation.x = Math.PI / 2; goldBand.position.y = 0.34; g.add(goldBand);
    const top = new T.Mesh(new T.CylinderGeometry(0.54, 0.61, 0.08, 24), this.std('#fff9ee', { roughness: 0.38 }));
    top.position.y = 0.38; g.add(top);
    const cherries = TRIVIA_CATEGORIES.map((c, i) => {
      const a = i / 6 * Math.PI * 2 - Math.PI / 2;
      const socket = new T.Mesh(new T.CylinderGeometry(0.11, 0.11, 0.025, 10), this.std('#dfd2bc', { roughness: 0.7 }));
      socket.position.set(Math.cos(a) * 0.39, 0.43, Math.sin(a) * 0.39); g.add(socket);
      const ch = new T.Mesh(new T.SphereGeometry(0.135, 10, 8), this.std(c.color, { roughness: 0.16, metalness: 0.15, emissive: c.color, emissiveIntensity: 0.25 }));
      ch.position.set(Math.cos(a) * 0.39, 0.53, Math.sin(a) * 0.39);
      ch.visible = false; g.add(ch);
      return ch;
    });
    const token = new T.Sprite(new T.SpriteMaterial({ map: this.tokenTex(p.token, p.emoji, p.color) }));
    token.scale.setScalar(1.02); token.position.y = 1.02; g.add(token);
    const glow = new T.Mesh(new T.TorusGeometry(0.88, 0.075, 8, 28), new T.MeshBasicMaterial({ color: '#ffd86b' }));
    glow.rotation.x = Math.PI / 2; glow.position.y = 0.05; glow.visible = false; g.add(glow);
    // Only the tray base and won cherries cast visible shadows; skipping flush sockets/rims halves shadow draw calls.
    base.castShadow = true;
    for (const ch of cherries) ch.castShadow = true;
    g.scale.setScalar(1.15);
    this.scene.add(g);
    return { g, base, cherries, glow, token: p.token, color: p.color, emoji: p.emoji, node: null, anim: null };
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
  /* A piece's own geometries and materials (its portrait picture is shared, and kept). */
  dropPiece(pc) {
    this.scene.remove(pc.g);
    pc.g.traverse(o => { if (!o.isSprite) o.geometry?.dispose(); o.material?.dispose(); });   // sprites share Three's one geometry
    this.shadowsDirty = true;
  },

  attach(stage) {
    if (!this.renderer) return;
    // Moving the canvas into a redrawn #cbStage does not move anything in the 3D scene,
    // so don't force a full shadow-map rebuild on every roll or header redraw.
    if (this.el.parentNode !== stage) { stage.append(this.el); this.frameDirty = true; }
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
    Object.assign(this, { w, h, frameDirty: true });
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
      if (!pc || pc.color !== p.color || pc.emoji !== p.emoji || pc.token !== p.token) {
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
      pc.glow.material.color.set(p.color).lerp(new T.Color('#ffe07d'), 0.45);
      pc.cherries.forEach((ch, i) => {
        const on = p.won.includes(i);
        if (on && !ch.visible) ch.pop = performance.now();
        ch.visible = on;
      });
      const scale = (p.node !== 'hub' && g.length > 1 ? 0.85 : 1.15) * (p.off ? 0.85 : 1);
      if (pc.g.scale.x !== scale) { pc.g.scale.setScalar(scale); this.shadowsDirty = true; }
    }
    for (const [pid, pc] of this.pieces) if (!seen.has(pid)) { this.dropPiece(pc); this.pieces.delete(pid); }

    // The squares this roll can reach: a thick bright ring in a wide glow of the player's colour
    // (plain gold got lost on the snow), a crisp letter badge above it, and breadcrumb dots.
    const mk = JSON.stringify([st.markers, st.turnColor]);
    if (mk !== this.markerKey) {
      this.markerKey = mk;
      this.frameDirty = true;
      this.clearMarkers();
      const color = st.turnColor, sq = CAKE_BOARD.sq;
      st.markers.forEach((m, i) => {
        const s = sq[m.node];
        const r = m.node === 'hub' ? CAKE.HUB - 0.12 : 1.22;
        const glow = new T.Mesh(new T.PlaneGeometry(r * 5, r * 5),
          new T.MeshBasicMaterial({ map: this.markerGlowTex(color), transparent: true, depthWrite: false, toneMapped: false }));
        glow.rotation.x = -Math.PI / 2;
        glow.position.set(s.x, s.top + 0.08, s.z);
        glow.userData.glow = i;
        this.markers.add(glow);
        const ring = new T.Mesh(new T.TorusGeometry(r, 0.17, 10, 40), new T.MeshBasicMaterial({ color: '#ffe600', toneMapped: false }));
        ring.rotation.x = Math.PI / 2;
        ring.position.set(s.x, s.top + 0.12, s.z);
        ring.userData.pulse = i;
        this.markers.add(ring);
        const sp = new T.Sprite(new T.SpriteMaterial({ map: this.letterTex(m.letter, color), depthTest: false }));
        sp.scale.setScalar(1.65);
        sp.position.set(s.x, s.top + (m.node === 'hub' ? 4.6 : 2.45), s.z);
        sp.renderOrder = 10;
        this.markers.add(sp);
        for (const id of m.path.slice(0, -1)) {
          const d = new T.Mesh(new T.SphereGeometry(0.14, 6, 5), new T.MeshBasicMaterial({ color: '#ffea9e' }));
          d.position.set(sq[id].x, sq[id].top + 0.22, sq[id].z);
          this.markers.add(d);
        }
      });
    }

    // The camera: the whole board, or flying in on the squares that matter.
    const key = st.focus.kind === 'overview' ? 'overview' : `${st.focus.kind}:${st.focus.key}:${st.focus.nodes.join(',')}`;
    if (key !== this.focusKey) {
      this.focusKey = key;
      this.frameDirty = true;
      const to = st.focus.kind === 'overview' ? this.overview() : this.frame(st.focus.nodes, st.focus.kind === 'close');
      this.flyTo(to.pos, to.look, st.focus.kind === 'overview' ? 1100 : 1300);
    }
  },

  /* A full game is hundreds of rolls: free each roll's rings and dots (the letters' pictures are kept for next time). */
  clearMarkers() {
    for (const m of this.markers.children) { m.geometry?.dispose(); m.material.dispose(); }
    this.markers.clear();
  },

  /* A wide glow round a ring a fifth of its size across, clear in the middle so the square
     still shows, with a dark edge either side of the ring. */
  markerGlowTex(color) {
    return this.canvasTex('mark' + color, (g, S) => {
      const h = S / 2, r = S / 5;
      g.clearRect(0, 0, S, S);
      const rad = g.createRadialGradient(h, h, r * 0.8, h, h, h);
      const c = new this.T.Color(color), rgba = a => `rgba(${c.getStyle().match(/[\d.]+/g).slice(0, 3).join(',')},${a})`;
      rad.addColorStop(0, rgba(0));
      rad.addColorStop(0.14, rgba(1));
      rad.addColorStop(0.45, rgba(0.85));
      rad.addColorStop(1, rgba(0));
      g.fillStyle = rad;
      g.fillRect(0, 0, S, S);
      g.lineWidth = r * 0.5; g.strokeStyle = 'rgba(20,8,40,.92)';
      g.beginPath(); g.arc(h, h, r, 0, 7); g.stroke();
    }, 256);
  },

  letterTex(letter, color) {
    return this.canvasTex('L' + letter + color, g => {
      g.clearRect(0, 0, 256, 256);
      g.fillStyle = 'rgba(0,0,0,.32)';
      g.beginPath(); g.arc(128, 136, 108, 0, 7); g.fill();
      g.fillStyle = '#fffdf8';
      g.beginPath(); g.arc(128, 128, 106, 0, 7); g.fill();
      g.lineWidth = 20; g.strokeStyle = color; g.stroke();
      g.lineWidth = 5; g.strokeStyle = '#ffdf78';
      g.beginPath(); g.arc(128, 128, 114, 0, 7); g.stroke();
      g.fillStyle = '#182230'; g.font = '900 144px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(letter, 128, 138);
    }, 256, false, 2);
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
    return this.pose(new T.Vector3(0, 0, 1.35), CAKE.R + 4.85, new T.Vector3(0, 0, 1), 50, false);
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
    r += close ? 6.2 : 2.6;
    const far = Math.hypot(c.x, c.z) > 2;
    const out = far ? new T.Vector3(c.x, 0, c.z).normalize() : new T.Vector3(0, 0, 1);
    // Around the middle, look from the front instead (as the overview does).
    if (!far) return this.pose(c, r, out, 56, false);
    return this.pose(c.clone().addScaledVector(out, close ? r * 0.22 : r * 0.1), r, out, close ? 46 : 56, true);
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
    // While the 3D dice overlay is actively tumbling, let its WebGL context have the GPU
    // rather than competing with idle background snow frames on older TV laptops.
    const diceRolling = typeof Dice3D !== 'undefined' && Dice3D.showing() && Dice3D.roll_ && !Dice3D.roll_.idle && Dice3D.roll_.t < Dice3D.roll_.ms;
    if (diceRolling && !this.fly && !this.shadowsDirty && !this.frameDirty) {
      let busy = false;
      for (const pc of this.pieces.values()) {
        if (pc.anim || pc.cherries.some(ch => ch.pop)) { busy = true; break; }
      }
      if (!busy) return;
    }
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
    for (const m of this.markers.children) {
      if (m.userData.pulse != null) m.scale.setScalar(1 + 0.08 * Math.sin(now / 220 + m.userData.pulse));
      if (m.userData.glow != null) {   // in step with its ring, and brighter as it grows
        const w = Math.sin(now / 220 + m.userData.glow);
        m.scale.setScalar(1 + 0.08 * w);
        m.material.opacity = 0.85 + 0.15 * w;
      }
    }
    if (!this.reduce) {
      const w = 0.5 + 0.5 * Math.sin(now / 520);
      for (const fm of this.twinkleMats) fm.color.setRGB(1, 0.85 + 0.12 * w, 0.45 + 0.2 * w);
      if (this.star) this.star.rotation.y = Math.sin(now / 2400) * 0.16;
      if (!this.fly && !(typeof Dice3D !== 'undefined' && Dice3D.showing())) {
        const a = this.snow.geometry.attributes.position;
        for (let i = 1; i < a.array.length; i += 3) { a.array[i] -= 0.02; if (a.array[i] < 0) a.array[i] = 26; }
        a.needsUpdate = true;
      }
    }
    // Pieces that moved (or cherries that popped) this frame: their shadows move too.
    this.renderer.shadowMap.needsUpdate = moved;
    this.shadowsDirty = false;
    this.frameDirty = false;
    this.renderer.render(this.scene, this.camera);
  },
};
