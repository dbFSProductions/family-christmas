/*
 * Networking between the TV (host) and the players.
 *
 * Normal mode uses PeerJS (WebRTC): devices talk directly to each other,
 * with the free PeerJS server used only to introduce them.
 *
 * Add ?local to the URL to use BroadcastChannel instead — every "device"
 * is then a tab in the same browser. Handy for testing without internet.
 */
const Net = (() => {
  const PREFIX = 'boxingday-games-v1-';
  const PEER_OPTS = { debug: 1 };
  // For testing against a self-hosted PeerJS server: ?peerserver=localhost:9000
  if (PARAMS.get('peerserver')) {
    const [h, port] = PARAMS.get('peerserver').split(':');
    Object.assign(PEER_OPTS, { host: h, port: +(port || 9000), path: '/', secure: false });
  }

  /* ------------------------------------------------------------------ */
  /* HOST                                                                */
  /* ------------------------------------------------------------------ */
  function host(code, { onMessage, onDisconnect, onStatus }) {
    if (LOCAL_MODE) return localHost(code, { onMessage, onDisconnect, onStatus });

    const byPid = new Map();
    let peer = null;
    let idTakenTries = 0;
    let dead = false; // set by destroy(): stops pending retries from bringing this peer back

    function create() {
      if (dead) return;
      onStatus('connecting');
      const me = new Peer(PREFIX + code, PEER_OPTS);
      peer = me;
      // Ignore events from a peer we've already thrown away (destroying one fires 'disconnected').
      const stale = () => dead || peer !== me;
      me.on('open', () => { if (!stale()) { idTakenTries = 0; onStatus('ready'); } });
      me.on('connection', conn => {
        let pid = null;
        conn.on('data', msg => {
          if (!msg || typeof msg !== 'object') return;
          // One player per connection: a second hello with a different id is ignored.
          if (msg.type === 'hello' && msg.pid && (!pid || pid === String(msg.pid))) {
            pid = String(msg.pid);
            const old = byPid.get(pid);
            // Point the player at the new connection first: closing the old one can fire its
            // 'close' straight away, and that must not look like the player leaving.
            byPid.set(pid, conn);
            if (old && old !== conn) {
              // Tell the old connection first: if it's another phone (one that answered
              // "Are you Katie?" with Yes), it stops trying to take the player back. The
              // same phone reconnecting has already stopped listening to it.
              try { old.send({ type: 'replaced' }); } catch { /* ignore */ }
              setTimeout(() => { try { old.close(); } catch { /* ignore */ } }, 500);
            }
          }
          if (pid) onMessage(pid, msg);
        });
        const gone = () => {
          if (pid && byPid.get(pid) === conn) { byPid.delete(pid); onDisconnect(pid); }
        };
        conn.on('close', gone);
        conn.on('error', gone);
      });
      me.on('disconnected', () => {
        if (stale()) return;
        onStatus('reconnecting');
        setTimeout(() => { if (!stale() && !me.destroyed && me.disconnected) me.reconnect(); }, 1500);
      });
      me.on('error', err => {
        if (stale()) return;
        console.warn('Host peer error', err.type, err);
        if (err.type === 'unavailable-id') {
          // Usually: the page was reloaded and the server hasn't noticed the old one left yet.
          idTakenTries++;
          onStatus('code-busy');
          peer = null;
          me.destroy();
          setTimeout(create, 3000);
        } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
          onStatus('reconnecting');
          setTimeout(() => {
            if (stale()) return;
            if (me.destroyed) { peer = null; create(); }
            else if (me.disconnected) me.reconnect();
          }, 3000);
        }
      });
    }
    create();

    return {
      send(pid, msg) {
        const c = byPid.get(pid);
        if (c && c.open) { try { c.send(msg); } catch (e) { console.warn(e); } }
      },
      idTakenTries: () => idTakenTries,
      destroy() { dead = true; try { peer?.destroy(); } catch { /* ignore */ } },
    };
  }

  /* ------------------------------------------------------------------ */
  /* PLAYER                                                              */
  /* ------------------------------------------------------------------ */
  function join(code, { onOpen, onMessage, onClose, onStatus }) {
    if (LOCAL_MODE) return localJoin(code, { onOpen, onMessage, onClose, onStatus });

    let peer = null;
    let conn = null;
    let attempt = null;   // a connection still being set up (its own 9-second timeout ends it)
    let retryTimer = null;
    let stopped = false;
    let peerStarted = 0;  // when the current peer started opening (or reopening)

    function scheduleRetry(ms = 2500) {
      clearTimeout(retryTimer);
      if (!stopped) retryTimer = setTimeout(connect, ms);
    }

    function ensurePeer(cb) {
      if (peer && !peer.destroyed && peer.open) return cb();
      if (peer && !peer.destroyed && peer.disconnected) {
        peer.reconnect();
        peerStarted = Date.now();
        return scheduleRetry(2000);
      }
      if (peer && !peer.destroyed && !peer.open) {
        // Still opening: 'open' will call back. But on a phone the link to the PeerJS server
        // can hang without ever failing (screen locked, Wi-Fi changed), and then nothing
        // would ever try again. Keep checking, and after 10 seconds start a new one.
        if (Date.now() - peerStarted < 10000) return scheduleRetry(2000);
        dropPeer();
      }
      // Each handler checks this is still the current peer: a late event from one that
      // has been replaced mustn't disturb its replacement.
      const p = peer = new Peer(PEER_OPTS);
      peerStarted = Date.now();
      scheduleRetry(2000); // come back to check it opened (see above)
      const mine = () => peer === p && !stopped;
      p.on('open', () => { if (mine()) cb(); });
      p.on('disconnected', () => { if (mine()) scheduleRetry(2000); });
      p.on('error', err => {
        if (!mine()) return;
        console.warn('Player peer error', err.type, err);
        if (err.type === 'peer-unavailable') onStatus('nohost');
        else onStatus('offline');
        if (['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible'].includes(err.type)) {
          peer = null;
          try { p.destroy(); } catch { /* ignore */ }
        }
        // A connection still being set up won't get anywhere now (e.g. the TV isn't there
        // yet): let the retry start a new one rather than wait for it to time out.
        if (conn && !conn.open) drop();
        scheduleRetry(3000);
      });
    }

    /* Throw away the link to the PeerJS server, so the next try starts a new one. */
    function dropPeer() {
      const old = peer;
      peer = null;
      if (old) { try { old.destroy(); } catch { /* ignore */ } }
    }

    /* Drop the current connection without it counting as a new disconnection. */
    function drop() {
      const old = conn;
      conn = null;
      attempt = null;
      if (old) { try { old.close(); } catch { /* ignore */ } }
    }

    function connect() {
      if (stopped) return;
      // Already connected, or a connection is still being set up (WebRTC can take a few
      // seconds): don't close it to start another.
      if (conn && (conn.open || conn === attempt)) return;
      onStatus('connecting');
      ensurePeer(() => {
        if (stopped || (conn && (conn.open || conn === attempt))) return;
        drop();
        const c = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        conn = attempt = c;
        // Each handler checks it still belongs to the current connection: an older attempt
        // that opens, closes or times out late must not disturb a newer one.
        const current = () => conn === c && !stopped;
        const settle = () => { clearTimeout(openTimer); if (attempt === c) attempt = null; };
        // No answer at all in 9 seconds (not even "no such game"): the link to the PeerJS
        // server may look open but have gone silent (a phone's locked screen, a Wi-Fi
        // change), so start a new one as well.
        const openTimer = setTimeout(() => { if (current() && !c.open) { drop(); dropPeer(); scheduleRetry(500); } }, 9000);
        c.on('open', () => { settle(); if (!current()) return; onStatus('open'); onOpen(); });
        c.on('data', msg => { if (current()) onMessage(msg); });
        c.on('close', () => { settle(); if (current()) { conn = null; onClose(); scheduleRetry(1500); } });
        c.on('error', () => { settle(); if (current()) { conn = null; onClose(); scheduleRetry(1500); } });
      });
    }

    connect();

    return {
      send(msg) { if (conn && conn.open) { try { conn.send(msg); } catch (e) { console.warn(e); } } },
      isOpen() { return !!(conn && conn.open); },
      /* Start afresh (the phone woke up, or the TV stopped answering). */
      reconnect() {
        if (stopped) return;
        clearTimeout(retryTimer);
        const had = !!conn;
        drop();
        if (had) onClose();
        connect();
      },
      /* Leave for good (e.g. the player is changing their name or code). */
      stop() {
        stopped = true;
        attempt = null;
        clearTimeout(retryTimer);
        if (conn) { try { conn.close(); } catch { /* ignore */ } }
        if (peer) { try { peer.destroy(); } catch { /* ignore */ } }
        conn = null;
        peer = null;
      },
    };
  }

  /* ------------------------------------------------------------------ */
  /* Local (same browser, many tabs) transport for testing               */
  /* ------------------------------------------------------------------ */
  function localHost(code, { onMessage, onDisconnect, onStatus }) {
    const ch = new BroadcastChannel('bdg-' + code);
    ch.onmessage = e => {
      const m = e.data;
      if (m.to !== 'host') return;
      if (m.kind === 'close') onDisconnect(m.from);
      else onMessage(m.from, m.data);
    };
    setTimeout(() => onStatus('ready'), 50);
    return {
      send(pid, msg) { ch.postMessage({ to: pid, from: 'host', data: msg }); },
      idTakenTries: () => 0,
      destroy() { ch.close(); },
    };
  }

  function localJoin(code, { onOpen, onMessage, onClose, onStatus }) {
    const ch = new BroadcastChannel('bdg-' + code);
    let me = null;
    let stopped = false;
    const bye = () => { if (!stopped && me) ch.postMessage({ to: 'host', from: me, kind: 'close' }); };
    const api = {
      setPid(pid) { me = pid; },
      send(msg) {
        if (stopped) return;
        if (msg.type === 'hello') me = msg.pid;
        ch.postMessage({ to: 'host', from: me, data: msg });
      },
      isOpen() { return !stopped; },
      reconnect() { if (!stopped) onOpen(); },
      stop() { bye(); stopped = true; window.removeEventListener('pagehide', bye); ch.close(); },
    };
    ch.onmessage = e => { if (!stopped && e.data.to === me) onMessage(e.data.data); };
    window.addEventListener('pagehide', bye);
    setTimeout(() => { if (!stopped) { onStatus('open'); onOpen(); } }, 50);
    return api;
  }

  return { host, join };
})();
