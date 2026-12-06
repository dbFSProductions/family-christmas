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
          if (msg.type === 'hello' && msg.pid) {
            pid = String(msg.pid);
            const old = byPid.get(pid);
            // Point the player at the new connection first: closing the old one can fire its
            // 'close' straight away, and that must not look like the player leaving.
            byPid.set(pid, conn);
            if (old && old !== conn) { try { old.close(); } catch { /* ignore */ } }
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
    let retryTimer = null;
    let stopped = false;

    function scheduleRetry(ms = 2500) {
      clearTimeout(retryTimer);
      if (!stopped) retryTimer = setTimeout(connect, ms);
    }

    function ensurePeer(cb) {
      if (peer && !peer.destroyed && peer.open) return cb();
      if (peer && !peer.destroyed && peer.disconnected) {
        peer.reconnect();
        return scheduleRetry(2000);
      }
      if (peer && !peer.destroyed && !peer.open) return; // still opening; 'open' will call back
      peer = new Peer(PEER_OPTS);
      peer.on('open', () => { if (!stopped) cb(); });
      peer.on('disconnected', () => scheduleRetry(2000));
      peer.on('error', err => {
        if (stopped) return;
        console.warn('Player peer error', err.type, err);
        if (err.type === 'peer-unavailable') onStatus('nohost');
        else onStatus('offline');
        if (['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible'].includes(err.type)) {
          try { peer.destroy(); } catch { /* ignore */ }
          peer = null;
        }
        scheduleRetry(3000);
      });
    }

    function connect() {
      if (stopped) return;
      if (conn && conn.open) return;
      onStatus('connecting');
      ensurePeer(() => {
        if (conn) { try { conn.close(); } catch { /* ignore */ } }
        const c = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        conn = c;
        // Each handler checks it still belongs to the current connection: an older attempt
        // that opens, closes or times out late must not disturb a newer one.
        const current = () => conn === c && !stopped;
        const openTimer = setTimeout(() => { if (current() && !c.open) { try { c.close(); } catch { /* ignore */ } scheduleRetry(500); } }, 9000);
        c.on('open', () => { clearTimeout(openTimer); if (!current()) return; onStatus('open'); onOpen(); });
        c.on('data', msg => { if (current()) onMessage(msg); });
        c.on('close', () => { clearTimeout(openTimer); if (current()) { onClose(); scheduleRetry(1500); } });
        c.on('error', () => { clearTimeout(openTimer); if (current()) { onClose(); scheduleRetry(1500); } });
      });
    }

    connect();

    return {
      send(msg) { if (conn && conn.open) { try { conn.send(msg); } catch (e) { console.warn(e); } } },
      isOpen() { return !!(conn && conn.open); },
      reconnect() {
        if (stopped) return;
        if (conn) { try { conn.close(); } catch { /* ignore */ } }
        conn = null;
        connect();
      },
      /* Leave for good (e.g. the player is changing their name or code). */
      stop() {
        stopped = true;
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
