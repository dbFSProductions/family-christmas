/*
 * Reads song details (title / artist / album / year) from audio files in the
 * browser. Supports ID3 (MP3), MP4 atoms (M4A/AAC from iTunes) and FLAC.
 * Only small slices of each file are read, so it's quick even over a network share.
 * Falls back to the folder/file name ("Artist/Album/01 Title.mp3").
 */
const Tags = (() => {
  const AUDIO_RE = /\.(mp3|m4a|aac|mp4|flac|ogg|oga|opus|wav)$/i;

  async function bytes(file, start, len) {
    return new Uint8Array(await file.slice(start, start + len).arrayBuffer());
  }
  const be32 = (d, p) => ((d[p] << 24) >>> 0) + (d[p + 1] << 16) + (d[p + 2] << 8) + d[p + 3];
  const le32 = (d, p) => (d[p] | (d[p + 1] << 8) | (d[p + 2] << 16) | (d[p + 3] << 24)) >>> 0;
  const synch = (d, p) => ((d[p] & 0x7f) << 21) | ((d[p + 1] & 0x7f) << 14) | ((d[p + 2] & 0x7f) << 7) | (d[p + 3] & 0x7f);
  const ascii = (d, p, n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(d[p + i]); return s; };
  const dec = enc => new TextDecoder(enc);
  const firstValue = s => s.split('\0').map(x => x.trim()).find(Boolean) || '';

  /* ---------------- ID3v2 ---------------- */
  function id3Text(data) {
    const enc = data[0];
    const body = data.subarray(1);
    let s;
    try {
      if (enc === 0) s = dec('latin1').decode(body);
      else if (enc === 3) s = dec('utf-8').decode(body);
      else if (enc === 2) s = dec('utf-16be').decode(body);
      else if (enc === 1) {
        if (body[0] === 0xfe && body[1] === 0xff) s = dec('utf-16be').decode(body.subarray(2));
        else if (body[0] === 0xff && body[1] === 0xfe) s = dec('utf-16le').decode(body.subarray(2));
        else s = dec('utf-16le').decode(body);
      } else s = dec('latin1').decode(data);
    } catch { s = ''; }
    return firstValue(s.replace(/﻿/g, ''));
  }

  async function readId3v2(file) {
    const h = await bytes(file, 0, 10);
    if (h.length < 10 || ascii(h, 0, 3) !== 'ID3') return null;
    const ver = h[3];
    const flags = h[5];
    const size = synch(h, 6);
    // Text frames normally come before the album art, so 64KB is usually plenty.
    let out = parseId3(await bytes(file, 10, Math.min(size, 64 * 1024)), ver, flags);
    if ((!out.title || !out.artist) && size > 64 * 1024) {
      out = parseId3(await bytes(file, 10, Math.min(size, 1024 * 1024)), ver, flags);
    }
    return out;
  }

  function parseId3(d, ver, flags) {
    let p = 0;
    if ((flags & 0x40) && ver >= 3) p = ver === 4 ? synch(d, 0) : be32(d, 0) + 4;
    const idLen = ver === 2 ? 3 : 4;
    const hdr = ver === 2 ? 6 : 10;
    const validId = q => q + idLen <= d.length && /^[A-Z0-9]{3,4}$/.test(ascii(d, q, idLen));
    const out = {};
    while (p + hdr <= d.length) {
      const id = ascii(d, p, idLen);
      if (!/^[A-Z0-9]+$/.test(id)) break;
      let fsize;
      if (ver === 2) fsize = (d[p + 3] << 16) | (d[p + 4] << 8) | d[p + 5];
      else if (ver === 4) {
        fsize = synch(d, p + 4);
        // Some old taggers wrote plain sizes in v2.4 — detect and correct.
        const plain = be32(d, p + 4);
        if (plain !== fsize && !validId(p + hdr + fsize) && validId(p + hdr + plain)) fsize = plain;
      } else fsize = be32(d, p + 4);
      if (fsize <= 0) break;
      let start = p + hdr;
      const end = start + fsize;
      if (end > d.length) break;
      if (ver === 4 && (d[p + 9] & 0x01)) start += 4; // data length indicator
      const frame = d.subarray(start, end);
      switch (id) {
        case 'TIT2': case 'TT2': out.title = id3Text(frame); break;
        case 'TPE1': case 'TP1': out.artist = id3Text(frame); break;
        case 'TPE2': case 'TP2': out.albumArtist = id3Text(frame); break;
        case 'TALB': case 'TAL': out.album = id3Text(frame); break;
        case 'TYER': case 'TYE': case 'TDRC': out.year = out.year || id3Text(frame); break;
        case 'TDOR': case 'TORY': case 'TOR': out.origYear = id3Text(frame); break;
        case 'TCMP': case 'TCP': out.compilation = id3Text(frame) === '1'; break;
      }
      p = end;
    }
    return out;
  }

  async function readId3v1(file) {
    if (file.size < 128) return null;
    const d = await bytes(file, file.size - 128, 128);
    if (ascii(d, 0, 3) !== 'TAG') return null;
    const t = (p, n) => firstValue(dec('latin1').decode(d.subarray(p, p + n)));
    return { title: t(3, 30), artist: t(33, 30), album: t(63, 30), year: t(93, 4) };
  }

  /* ---------------- MP4 / M4A ---------------- */
  function walk(d, start, end, cb) {
    let p = start;
    while (p + 8 <= end) {
      let size = be32(d, p);
      const type = ascii(d, p + 4, 4);
      let h = 8;
      if (size === 1) { size = be32(d, p + 12); h = 16; }
      else if (size === 0) size = end - p;
      if (size < h || p + size > end) break;
      if (cb(type, p + h, p + size) === false) return;
      p += size;
    }
  }
  function findChild(d, start, end, type) {
    let found = null;
    walk(d, start, end, (t, s, e) => { if (t === type) { found = [s, e]; return false; } });
    return found;
  }
  function parseIlst(d, s, e) {
    const out = {};
    walk(d, s, e, (type, is, ie) => {
      const data = findChild(d, is, ie, 'data');
      if (!data) return;
      const val = d.subarray(data[0] + 8, data[1]);
      const str = () => firstValue(dec('utf-8').decode(val));
      switch (type) {
        case '\xa9nam': out.title = str(); break;
        case '\xa9ART': out.artist = str(); break;
        case 'aART': out.albumArtist = str(); break;
        case '\xa9alb': out.album = str(); break;
        case '\xa9day': out.year = str(); break;
        case 'cpil': out.compilation = val[0] === 1; break;
      }
    });
    return out;
  }
  async function readMp4(file) {
    let off = 0;
    for (let i = 0; i < 64 && off + 8 <= file.size; i++) {
      const h = await bytes(file, off, 16);
      let size = be32(h, 0);
      const type = ascii(h, 4, 4);
      let hdr = 8;
      if (i === 0 && type !== 'ftyp') return null;
      if (size === 1) { size = be32(h, 8) * 2 ** 32 + be32(h, 12); hdr = 16; }
      else if (size === 0) size = file.size - off;
      if (size < 8) return null;
      if (type === 'moov') {
        const d = await bytes(file, off + hdr, Math.min(size - hdr, 16 * 1024 * 1024));
        const udta = findChild(d, 0, d.length, 'udta');
        const metaParent = udta || [0, d.length];
        const meta = findChild(d, metaParent[0], metaParent[1], 'meta') || findChild(d, 0, d.length, 'meta');
        if (!meta) return {};
        // 'meta' normally has 4 bytes of version/flags before its children.
        const ms = ascii(d, meta[0] + 4, 4) === 'hdlr' ? meta[0] : meta[0] + 4;
        const ilst = findChild(d, ms, meta[1], 'ilst');
        return ilst ? parseIlst(d, ilst[0], ilst[1]) : {};
      }
      off += size;
    }
    return null;
  }

  /* ---------------- FLAC ---------------- */
  async function readFlac(file) {
    const h = await bytes(file, 0, 4);
    if (ascii(h, 0, 4) !== 'fLaC') return null;
    let off = 4;
    for (let i = 0; i < 32; i++) {
      const b = await bytes(file, off, 4);
      if (b.length < 4) return null;
      const last = b[0] & 0x80;
      const type = b[0] & 0x7f;
      const len = (b[1] << 16) | (b[2] << 8) | b[3];
      if (type === 4) {
        const d = await bytes(file, off + 4, len);
        const out = {};
        let p = 4 + le32(d, 0);
        const n = le32(d, p); p += 4;
        const utf8 = dec('utf-8');
        for (let k = 0; k < n && p + 4 <= d.length; k++) {
          const l = le32(d, p);
          const s = utf8.decode(d.subarray(p + 4, p + 4 + l));
          p += 4 + l;
          const eq = s.indexOf('=');
          if (eq < 0) continue;
          const key = s.slice(0, eq).toUpperCase();
          const v = s.slice(eq + 1).trim();
          if (key === 'TITLE') out.title = out.title || v;
          else if (key === 'ARTIST') out.artist = out.artist || v;
          else if (key === 'ALBUMARTIST' || key === 'ALBUM ARTIST') out.albumArtist = v;
          else if (key === 'ALBUM') out.album = v;
          else if (key === 'DATE' || key === 'YEAR') out.year = out.year || v;
          else if (key === 'ORIGINALDATE' || key === 'ORIGINALYEAR') out.origYear = v;
          else if (key === 'COMPILATION') out.compilation = v === '1';
        }
        return out;
      }
      if (last) return {};
      off += 4 + len;
    }
    return {};
  }

  /* ---------------- Names & clean-up ---------------- */
  function fromPath(file) {
    const rel = file.webkitRelativePath || file.name;
    const parts = rel.split('/');
    let name = parts[parts.length - 1].replace(/\.[^.]+$/, '');
    name = name.replace(/^(\d{1,2}[-.])?\d{1,3}(\s*[-._]\s*|\s+)/, ''); // "01 - ", "1-02 ", "03."
    const out = { title: name, folderArtist: parts.length >= 3 ? parts[parts.length - 3] : '', album: parts.length >= 2 ? parts[parts.length - 2] : '' };
    const m = name.match(/^(.+?)\s+-\s+(.+)$/);
    if (m) { out.dashArtist = m[1]; out.dashTitle = m[2]; }
    return out;
  }

  function cleanTitle(t) {
    return String(t || '')
      .replace(/\s*[([][^)\]]*\b(remaster(ed)?|mono|stereo|version|edit|mix|live|bonus|demo|single|digital|take)\b[^)\]]*[)\]]/gi, '')
      .replace(/\s+-\s+((\d{4}\s+)?(digital\s+)?remaster(ed)?|mono|stereo|single version|radio edit|live)\b.*$/i, '')
      .replace(/\s+/g, ' ').trim();
  }
  function cleanArtist(a) {
    return String(a || '').replace(/\s*[([]?\b(feat\.?|ft\.?|featuring)\s.*$/i, '').replace(/\s+/g, ' ').trim();
  }
  function parseYear(y) {
    const m = String(y || '').match(/\b(19[0-9]{2}|20[0-9]{2})\b/);
    return m ? +m[1] : null;
  }
  const COMPILATION_RE = /greatest|hits|best of|collection|anthology|essential|gold|remaster|compilation|now that|classics|ultimate|definitive|platinum|singles|very best|top of the pops|\d+s\b/i;

  async function read(file) {
    const name = file.name.toLowerCase();
    let t = null;
    try {
      if (/\.(mp3)$/.test(name)) t = (await readId3v2(file)) || (await readId3v1(file));
      else if (/\.(m4a|mp4|aac)$/.test(name)) t = (await readMp4(file)) || (await readId3v2(file));
      else if (/\.flac$/.test(name)) t = await readFlac(file);
      if (!t || (!t.title && !t.artist)) {
        const v1 = /\.mp3$/.test(name) ? await readId3v1(file) : null;
        if (v1) t = { ...v1, ...(t || {}) };
      }
    } catch (e) { console.warn('Tag read failed', file.name, e); }
    t = t || {};
    const p = fromPath(file);
    let artist = t.artist || t.albumArtist || p.dashArtist || p.folderArtist;
    let title = t.title || p.dashTitle || p.title;
    if (/^various( artists)?$/i.test(artist || '')) artist = p.dashArtist || '';
    if (/^(unknown|unknown artist|track \d+)$/i.test(artist || '')) artist = '';
    if (/^track\s*\d+$/i.test(title || '')) title = '';
    const album = t.album || p.album || '';
    const year = parseYear(t.origYear) || parseYear(t.year);
    return {
      file,
      title: cleanTitle(title),
      artist: cleanArtist(artist),
      album,
      year,
      compilation: !!t.compilation || COMPILATION_RE.test(album),
    };
  }

  return { read, fromPath, isAudio: f => AUDIO_RE.test(f.name) && !f.name.startsWith('._'), _cleanTitle: cleanTitle };
})();
