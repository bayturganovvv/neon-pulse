/* Real-time Online Presence Engine via MQTT over WebSocket + BroadcastChannel
   - Shows live active user counts in green when online (hub + per game)
   - Never fakes counts offline: shows Offline status when internet is unavailable */
(() => {
  'use strict';

  const PREFIX = 'neon_games_hub_v1/p/';
  const BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt'
  ];

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function u16(n) { return [(n >> 8) & 255, n & 255]; }
  function utf8(str) {
    const b = enc.encode(str);
    return [...u16(b.length), ...b];
  }
  function remLen(len) {
    const out = [];
    do {
      let d = len % 128;
      len = Math.floor(len / 128);
      if (len > 0) d |= 128;
      out.push(d);
    } while (len > 0);
    return out;
  }

  function pktConnect(cid, willTopic) {
    const vh = [0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, 0x04, 0x26, 0x00, 0x2d]; // MQTT 3.1.1, clean+will+willRetain, keepalive 45s
    const pl = [...utf8(cid), ...utf8(willTopic), 0x00, 0x00]; // empty will payload clears retained presence
    const body = [...vh, ...pl];
    return new Uint8Array([0x10, ...remLen(body.length), ...body]);
  }
  function pktSubscribe(pid, filter) {
    const body = [...u16(pid), ...utf8(filter), 0x00];
    return new Uint8Array([0x82, ...remLen(body.length), ...body]);
  }
  function pktPublish(topic, payloadStr, retain) {
    const t = utf8(topic);
    const p = enc.encode(payloadStr);
    const body = [...t, ...p];
    return new Uint8Array([retain ? 0x31 : 0x30, ...remLen(body.length), ...body]);
  }

  function createPresence(opts) {
    const room = (opts && opts.room) || 'hub';
    const cid = 'ng_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    const myTopic = PREFIX + room + '/' + cid;
    const peers = Object.create(null); // room -> Map<cid, ts>
    const listeners = [];

    let ws = null;
    let brokerIdx = 0;
    let connected = false;
    let hbTimer = 0;
    let reconnTimer = 0;
    let pruneTimer = 0;
    let rxBuf = new Uint8Array(0);
    let stopped = false;

    // Same-browser tab sync as immediate local layer
    const localPeers = Object.create(null);
    let bc = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('ng_presence_v1');
        bc.onmessage = (ev) => {
          const d = ev.data;
          if (!d || !d.cid || d.cid === cid) return;
          if (d.type === 'bye') {
            if (localPeers[d.room]) delete localPeers[d.room][d.cid];
          } else {
            if (!localPeers[d.room]) localPeers[d.room] = Object.create(null);
            localPeers[d.room][d.cid] = Date.now();
          }
          emit();
        };
      }
    } catch (e) { /* ignore */ }

    function setPeer(r, id, alive) {
      if (!peers[r]) peers[r] = Object.create(null);
      if (alive) peers[r][id] = Date.now();
      else delete peers[r][id];
    }

    function snapshot() {
      const now = Date.now();
      const byRoom = Object.create(null);
      const seenTotal = new Set();

      if (navigator.onLine) {
        seenTotal.add(cid);
        byRoom[room] = 1;
      }

      const mergeSource = (src) => {
        for (const r in src) {
          for (const id in src[r]) {
            if (now - src[r][id] > 75000) {
              delete src[r][id];
              continue;
            }
            if (id === cid) continue;
            seenTotal.add(id);
            byRoom[r] = (byRoom[r] || 0) + 1;
          }
        }
      };

      if (navigator.onLine) {
        mergeSource(peers);
        mergeSource(localPeers);
      }

      return {
        online: navigator.onLine,
        connected,
        room,
        roomCount: byRoom[room] || (navigator.onLine ? 1 : 0),
        total: navigator.onLine ? Math.max(1, seenTotal.size) : 0,
        byRoom
      };
    }

    function emit() {
      const snap = snapshot();
      for (let i = 0; i < listeners.length; i++) {
        try { listeners[i](snap); } catch (e) { /* ignore */ }
      }
    }

    function appendRx(chunk) {
      const next = new Uint8Array(rxBuf.length + chunk.length);
      next.set(rxBuf, 0);
      next.set(chunk, rxBuf.length);
      rxBuf = next;
    }

    function processRx() {
      while (rxBuf.length >= 2) {
        let mul = 1, rem = 0, pos = 1, b = 0;
        do {
          if (pos >= rxBuf.length) return;
          b = rxBuf[pos++];
          rem += (b & 127) * mul;
          mul *= 128;
        } while ((b & 128) !== 0);

        if (rxBuf.length < pos + rem) return;
        const type = rxBuf[0] >> 4;
        const flags = rxBuf[0] & 0x0f;
        const pkt = rxBuf.subarray(pos, pos + rem);
        rxBuf = rxBuf.subarray(pos + rem);

        if (type === 2 && pkt.length >= 2 && pkt[1] === 0) {
          // CONNACK accepted
          connected = true;
          try {
            ws.send(pktSubscribe(1, PREFIX + '#'));
            ws.send(pktPublish(myTopic, String(Date.now()), true));
          } catch (e) { /* ignore */ }
          emit();
        } else if (type === 3 && pkt.length >= 2) {
          // PUBLISH
          const tlen = (pkt[0] << 8) | pkt[1];
          let p = 2 + tlen;
          if (p <= pkt.length) {
            const topic = dec.decode(pkt.subarray(2, p));
            const qos = (flags >> 1) & 3;
            if (qos > 0) p += 2;
            const payload = pkt.subarray(p);
            if (topic.startsWith(PREFIX)) {
              const rest = topic.slice(PREFIX.length);
              const slash = rest.indexOf('/');
              if (slash > 0) {
                const r = rest.slice(0, slash);
                const id = rest.slice(slash + 1);
                setPeer(r, id, payload.length > 0);
                emit();
              }
            }
          }
        }
      }
    }

    function cleanupWs(sendBye) {
      clearInterval(hbTimer); hbTimer = 0;
      if (ws) {
        const old = ws;
        ws = null;
        if (sendBye && old.readyState === 1) {
          try {
            old.send(pktPublish(myTopic, '', true));
            old.send(new Uint8Array([0xe0, 0x00]));
          } catch (e) { /* ignore */ }
        }
        try { old.onopen = old.onmessage = old.onerror = old.onclose = null; old.close(); } catch (e) { /* ignore */ }
      }
      connected = false;
    }

    function connect() {
      if (stopped || !navigator.onLine) {
        cleanupWs(false);
        emit();
        return;
      }
      if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
      cleanupWs(false);
      rxBuf = new Uint8Array(0);

      const url = BROKERS[brokerIdx % BROKERS.length];
      try {
        ws = new WebSocket(url, 'mqtt');
        ws.binaryType = 'arraybuffer';
      } catch (e) {
        scheduleReconnect();
        return;
      }

      const connTimeout = setTimeout(() => {
        if (!connected && ws) {
          brokerIdx++;
          cleanupWs(false);
          scheduleReconnect();
        }
      }, 6000);

      ws.onopen = () => {
        clearTimeout(connTimeout);
        try { ws.send(pktConnect(cid, myTopic)); } catch (e) { /* ignore */ }
        hbTimer = setInterval(() => {
          if (!ws || ws.readyState !== 1) return;
          try {
            ws.send(new Uint8Array([0xc0, 0x00])); // PINGREQ
            if (document.visibilityState === 'visible') {
              ws.send(pktPublish(myTopic, String(Date.now()), true));
            }
          } catch (e) { /* ignore */ }
          if (bc) { try { bc.postMessage({ type: 'hb', room, cid }); } catch (e) {} }
        }, 24000);
      };

      ws.onmessage = (ev) => {
        if (ev.data instanceof ArrayBuffer) {
          appendRx(new Uint8Array(ev.data));
          processRx();
        }
      };

      ws.onerror = () => {
        clearTimeout(connTimeout);
      };

      ws.onclose = () => {
        clearTimeout(connTimeout);
        connected = false;
        ws = null;
        clearInterval(hbTimer); hbTimer = 0;
        emit();
        if (!stopped && navigator.onLine) {
          brokerIdx++;
          scheduleReconnect();
        }
      };
    }

    function scheduleReconnect() {
      clearTimeout(reconnTimer);
      if (stopped || !navigator.onLine) return;
      reconnTimer = setTimeout(connect, 3500);
    }

    function broadcastBye() {
      if (bc) { try { bc.postMessage({ type: 'bye', room, cid }); } catch (e) {} }
      cleanupWs(true);
    }

    window.addEventListener('online', () => { connect(); emit(); });
    window.addEventListener('offline', () => { cleanupWs(false); emit(); });
    window.addEventListener('pagehide', broadcastBye);
    window.addEventListener('beforeunload', broadcastBye);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        if (!ws || ws.readyState !== 1) connect();
        else { try { ws.send(pktPublish(myTopic, String(Date.now()), true)); } catch (e) {} }
      }
    });

    pruneTimer = setInterval(emit, 15000);
    if (bc) { try { bc.postMessage({ type: 'hb', room, cid }); } catch (e) {} }
    connect();
    emit();

    return {
      subscribe(fn) {
        listeners.push(fn);
        try { fn(snapshot()); } catch (e) { /* ignore */ }
      },
      getSnapshot: snapshot,
      destroy() {
        stopped = true;
        clearTimeout(reconnTimer);
        clearInterval(pruneTimer);
        broadcastBye();
        if (bc) { try { bc.close(); } catch (e) {} }
      }
    };
  }

  window.Presence = { create: createPresence };
})();
