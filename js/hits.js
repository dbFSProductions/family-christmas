/*
 * The built-in list of well-known hits (data/hits-*.js) and fuzzy matching of
 * song files against it, so Name That Tune only plays songs people will know.
 */
const Hits = (() => {
  const list = [];          // { id, artist, title, year, artistKey, titleKey }
  const byKey = new Map();  // artistKey|titleKey -> hit
  const byTitle = new Map(); // titleKey -> [hit]
  const byArtist = new Map(); // canonical artist -> [hit]

  function base(s) {
    return String(s || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[’‘`´']/g, '')
      .replace(/\./g, '')
      .replace(/&/g, ' and ');
  }
  // Collapse punctuation; treat "-ing" and "-in'" alike (Shakin' / Shaking / Shakin).
  const squash = s => s.replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/ing\b/g, 'in').replace(/\b n \b/g, ' and ');

  function normArtist(s) {
    let a = squash(base(s));
    a = a.replace(/^the /, '').replace(/ and his orchestra$/, '');
    return a.replace(/ /g, '');
  }

  function normTitle(s) {
    let t = base(s)
      .replace(/\s+[-–—]\s+.*$/, '')        // "Song - 2011 Remaster", "Song - Live"
      .replace(/\([^)]*\)|\[[^\]]*\]/g, ' '); // drop bracketed parts on both sides
    t = squash(t).replace(/^the /, '');
    return (t || squash(base(s))).replace(/ /g, '');
  }

  /* Other ways a title might be written: the bracketed part alone ("Bang a Gong (Get It On)"), or everything. */
  function titleVariants(s) {
    const out = [normTitle(s)];
    const b = base(s);
    for (const m of b.matchAll(/\(([^)]*)\)|\[([^\]]*)\]/g)) {
      const v = squash(m[1] || m[2] || '').replace(/^the /, '').replace(/ /g, '');
      if (v && !out.includes(v)) out.push(v);
    }
    const full = squash(b.replace(/[()[\]]/g, ' ')).replace(/^the /, '').replace(/ /g, '');
    if (full && !out.includes(full)) out.push(full);
    return out;
  }

  /* Split "A & B", "A feat. B", "A, B and C" into candidate artist names. */
  function artistVariants(s) {
    const out = [normArtist(s)];
    // "Bowie, David" -> "david bowie"
    const comma = String(s || '').match(/^\s*([^,&]+),\s*([^,&]+)\s*$/);
    if (comma && comma[2].trim().split(/\s+/).length <= 2) out.push(normArtist(comma[2] + ' ' + comma[1]));
    const parts = base(s).split(/\s*(?:,|;|\/|\band\b|\bwith\b|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bvs\b\.?|\bversus\b|\bx\b|\+)\s*/);
    for (const p of parts) { const n = normArtist(p); if (n && !out.includes(n)) out.push(n); }
    return out;
  }

  function load(lines) {
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('//')) continue;
      const eq = line.indexOf(' = ');
      if (eq < 0) continue;
      const names = line.slice(0, eq).split(' | ').map(s => s.trim()).filter(Boolean);
      const artist = names[0];
      for (const item of line.slice(eq + 3).split(' / ')) {
        // "72 Title" is 1972; the newer hits give the full year, "2003 Title".
        const m = item.trim().match(/^(\d{4}|\d{2})\s+(.+)$/);
        if (!m) continue;
        const year = m[1].length === 4 ? +m[1] : 1900 + +m[1];
        const title = m[2].trim();
        const hit = { id: list.length, artist, title, year, titleKey: normTitle(title), artistParts: new Set() };
        for (const n of names) for (const v of artistVariants(n)) hit.artistParts.add(v);
        list.push(hit);
        if (!byArtist.has(artist)) byArtist.set(artist, []);
        byArtist.get(artist).push(hit);
        for (const n of names) {
          const key = normArtist(n) + '|' + hit.titleKey;
          if (!byKey.has(key)) byKey.set(key, hit);
        }
        if (!byTitle.has(hit.titleKey)) byTitle.set(hit.titleKey, []);
        if (!byTitle.get(hit.titleKey).includes(hit)) byTitle.get(hit.titleKey).push(hit);
      }
    }
  }
  load(window.HITS_RAW || []);

  /* Find the hit for an artist + title, trying "A & B" splits and alternative titles too. */
  function match(artist, title) {
    if (!title || !artist) return null;
    const variants = artistVariants(artist);
    for (const t of titleVariants(title)) {
      if (!t) continue;
      for (const a of variants) {
        const h = byKey.get(a + '|' + t);
        if (h) return h;
      }
      // Duets and features: "Queen" or "David Bowie feat. Queen" for "Queen & David Bowie".
      for (const h of byTitle.get(t) || []) {
        if (variants.some(v => h.artistParts.has(v))) return h;
      }
    }
    return null;
  }

  /* Could this title be a hit (ignoring who sang it)? Used to decide which files are worth opening. */
  const titleMightBeHit = title => !!title && titleVariants(title).some(t => byTitle.has(t));

  return {
    list,
    count: () => list.length,
    match,
    titleMightBeHit,
    byArtist: artist => byArtist.get(artist) || [],
    artists: () => Array.from(byArtist.keys()),
    _normTitle: normTitle,
    _normArtist: normArtist,
  };
})();
