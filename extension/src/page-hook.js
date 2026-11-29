/**
 * Sayfa dünyasına enjekte edilen kanca.
 *
 * NEDEN: colonist tahtayı canvas'a çiziyor (game-canvas 1590x911), araziler
 * ve limanlar DOM'da hiç yok. Oyunun verisi WebSocket'ten geliyor ve İKİLİ
 * (ilk dökümde yalnız iki el sıkışma mesajı JSON'dı, gerisi 26-101 baytlık
 * ikili paketler). Tahtayı okumanın tek yolu bu paketleri çözmek.
 *
 * Bu dosya yalnız YAKALAR: baytları hex olarak biriktirir ve istendiğinde
 * postMessage ile içerik betiğine verir. Çözme işi içerik betiğinde
 * (core/msgpack.js) yapılıyor — orası modül olarak test edilebiliyor,
 * burası ise sayfa açılır açılmaz çalışması gereken sade bir betik.
 *
 * Kanca hiçbir koşulda oyunu bozmamalı: her şey try/catch içinde ve
 * trafiğe müdahale edilmiyor, sadece okunuyor.
 */

(() => {
  if (window.__ctHooked) return;
  window.__ctHooked = true;

  /** İlk N mesaj her hâlükârda saklanır (el sıkışma + oyun kurulumu). */
  const FIRST_N = 40;
  /** Ayrıca en büyük M mesaj saklanır: tahta durumu büyük paket olmalı. */
  const BIGGEST_M = 8;
  /** Mesaj başına saklanan en fazla bayt. */
  const MAX_BYTES = 8192;

  const first = [];
  const biggest = [];
  let total = 0;

  const hex = (u8, limit) => {
    const n = Math.min(u8.length, limit);
    let s = '';
    for (let i = 0; i < n; i += 1) s += u8[i].toString(16).padStart(2, '0');
    return s;
  };

  function record(dir, u8, isText, text) {
    total += 1;
    const item = {
      i: total,
      dir,
      bytes: isText ? text.length : u8.length,
      text: isText ? (text.length > 4000 ? text.slice(0, 4000) + '…' : text) : null,
      hex: isText ? null : hex(u8, MAX_BYTES),
      truncated: !isText && u8.length > MAX_BYTES,
    };
    if (first.length < FIRST_N) first.push(item);
    if (!isText) {
      biggest.push(item);
      biggest.sort((a, b) => b.bytes - a.bytes);
      if (biggest.length > BIGGEST_M) biggest.length = BIGGEST_M;
    }
  }

  function note(dir, data) {
    try {
      if (typeof data === 'string') {
        record(dir, null, true, data);
      } else if (data instanceof ArrayBuffer) {
        record(dir, new Uint8Array(data), false);
      } else if (ArrayBuffer.isView(data)) {
        record(dir, new Uint8Array(data.buffer, data.byteOffset, data.byteLength), false);
      } else if (typeof Blob !== 'undefined' && data instanceof Blob) {
        // Blob eşzamanlı okunamıyor; sonucu geldiğinde kaydet.
        data.arrayBuffer().then(
          (buf) => record(dir, new Uint8Array(buf), false),
          () => {},
        );
      }
    } catch {
      /* yok say */
    }
  }

  const NativeWS = window.WebSocket;
  if (NativeWS) {
    const HookedWS = function (...args) {
      const ws = new NativeWS(...args);
      try {
        // binaryType'ı değiştirmiyoruz: oyunun beklediği tip neyse o kalsın.
        ws.addEventListener('message', (ev) => note('gelen', ev.data));
        const send = ws.send.bind(ws);
        ws.send = (data) => {
          note('giden', data);
          return send(data);
        };
      } catch {
        /* yok say */
      }
      return ws;
    };
    HookedWS.prototype = NativeWS.prototype;
    for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) HookedWS[k] = NativeWS[k];
    window.WebSocket = HookedWS;
  }

  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.__ct !== 'dump-request') return;
    // Aynı mesaj iki listede olabilir; numarasıyla tekilleştir.
    const seen = new Set();
    const items = [];
    for (const it of [...first, ...biggest]) {
      if (seen.has(it.i)) continue;
      seen.add(it.i);
      items.push(it);
    }
    items.sort((a, b) => a.i - b.i);
    window.postMessage(
      { __ct: 'dump-reply', hooked: Boolean(NativeWS), total, items },
      '*',
    );
  });
})();
