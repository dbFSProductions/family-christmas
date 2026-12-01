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

    function create() {
      onStatus('connecting');
      peer = new Peer(PREFIX + code, PEER_OPTS);
      peer.on('open', () => { idTakenTries = 0; onStatus('ready'); });
      peer.on('connection', conn => {
        let pid = null;
        conn.on('data', msg => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'hello' && msg.pid) {
            pid = String(msg.pid);
            const old = byPid.get(pid);
            if (old && old !== conn) { try { old.close(); } catch { /* ignore */ } }
            byPid.set(pid, conn);
          }
          if (pid) onMessage(pid, msg);
        });
        const gone = () => {
          if (pid && byPid.get(pid) === conn) { byPid.delete(pid); onDisconnect(pid); }
        };
        conn.on('close', gone);
        conn.on('error', gone);
      });
      peer.on('disconnected', () => {
        onStatus('reconnecting');
        setTimeout(() => { if (peer && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 1500);
      });
      peer.on('error', err => {
        console.warn('Host peer error', err.type, err);
        if (err.type === 'unavailable-id') {
          // Usually: the page was reloaded and the server hasn't noticed the old one left yet.
          idTakenTries++;
          onStatus('code-busy');
          peer.destroy();
          setTimeout(create, 3000);
        } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
          onStatus('reconnecting');
          setTimeout(() => {
            if (peer.destroyed) create();
            else if (peer.disconnected) peer.reconnect();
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
      destroy() { try { peer.destroy(); } catch { /* ignore */ } },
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
      peer.on('open', () => cb());
      peer.on('disconnected', () => scheduleRetry(2000));
      peer.on('error', err => {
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
        const openTimer = setTimeout(() => { if (!c.open) { try { c.close(); } catch { /* ignore */ } scheduleRetry(500); } }, 9000);
        c.on('open', () => { clearTimeout(openTimer); onStatus('open'); onOpen(); });
        c.on('data', msg => onMessage(msg));
        c.on('close', () => { if (conn === c) { onClose(); scheduleRetry(1500); } });
        c.on('error', () => { if (conn === c) { onClose(); scheduleRetry(1500); } });
      });
    }

    connect();

    return {
      send(msg) { if (conn && conn.open) { try { conn.send(msg); } catch (e) { console.warn(e); } } },
      isOpen() { return !!(conn && conn.open); },
      reconnect() {
        if (conn) { try { conn.close(); } catch { /* ignore */ } }
        conn = null;
        connect();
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
    const api = {
      setPid(pid) { me = pid; },
      send(msg) {
        if (msg.type === 'hello') me = msg.pid;
        ch.postMessage({ to: 'host', from: me, data: msg });
      },
      isOpen() { return true; },
      reconnect() { onOpen(); },
    };
    ch.onmessage = e => { if (e.data.to === me) onMessage(e.data.data); };
    window.addEventListener('pagehide', () => ch.postMessage({ to: 'host', from: me, kind: 'close' }));
    setTimeout(() => { onStatus('open'); onOpen(); }, 50);
    return api;
  }

  return { host, join };
})();
