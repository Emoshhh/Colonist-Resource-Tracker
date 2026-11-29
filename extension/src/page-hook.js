/**
 * Sayfa dünyasına enjekte edilen kanca.
 *
 * NEDEN GEREKLİ: colonist tahtayı canvas'a çiziyor. Araziler, sayı pulları,
 * limanlar ve binalar DOM'da yok — dolayısıyla DOM okuyarak tahta
 * çıkarılamaz. Oyunun kendi verisi WebSocket'ten geliyor; tahtayı ancak
 * oradan öğrenebiliriz.
 *
 * İçerik betiği sayfanın JS dünyasına erişemez (ayrı "isolated world"),
 * bu yüzden bu dosya <script> olarak sayfaya enjekte edilir ve sonuçları
 * window.postMessage ile içerik betiğine geri yollar.
 *
 * ŞU AN KEŞİF MODUNDA: mesajları ayrıştırmıyor, yalnızca ne geldiğini
 * örnekliyor. Gerçek ayrıştırıcı bu örneklere bakılarak yazılacak —
 * işaretlemeyi tahmin ederek kod yazmak önceki denemede boşa gitti.
 */

(() => {
  if (window.__ctHooked) return;
  window.__ctHooked = true;

  const MAX_SAMPLES = 40;
  /** Mesaj başına saklanan en fazla karakter: döküm okunabilir kalsın. */
  const MAX_CHARS = 4000;

  const samples = [];
  const kinds = new Map();

  /** Mesajın "türünü" tahmin et: JSON'sa type/action alanı, değilse ilk sözcük. */
  function kindOf(data) {
    if (typeof data !== 'string') return `(${typeof data})`;
    const t = data.trim();
    if (t.startsWith('{') || t.startsWith('[')) {
      try {
        const o = JSON.parse(t);
        const first = Array.isArray(o) ? o[0] : o;
        if (first && typeof first === 'object') {
          for (const key of ['type', 'action', 'id', 'event', 'name']) {
            if (first[key] !== undefined) return `${key}=${JSON.stringify(first[key])}`;
          }
          return Object.keys(first).slice(0, 4).join(',');
        }
      } catch {
        /* JSON değil */
      }
    }
    return t.slice(0, 24);
  }

  /** Tahta verisi içeriyor olabilir mi? (hex / tile / port geçiyor mu) */
  function looksLikeBoard(data) {
    return typeof data === 'string' && /hex|tile|port|harbor|dice|resource/i.test(data);
  }

  function note(dir, data) {
    try {
      const kind = kindOf(data);
      kinds.set(kind, (kinds.get(kind) || 0) + 1);
      // Tahta içerebilecek mesajları öncelikli sakla; gerisinden birkaç örnek.
      const interesting = looksLikeBoard(data);
      if (samples.length < MAX_SAMPLES && (interesting || samples.length < 10)) {
        const text =
          typeof data === 'string'
            ? data
            : `(ikili veri, ${data && data.byteLength ? data.byteLength : '?'} bayt)`;
        samples.push({
          dir,
          kind,
          interesting,
          text: text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) + ' …(kırpıldı)' : text,
        });
      }
    } catch {
      /* kanca hiçbir koşulda oyunu bozmamalı */
    }
  }

  const NativeWS = window.WebSocket;
  if (NativeWS) {
    function HookedWS(...args) {
      const ws = new NativeWS(...args);
      try {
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
    }
    HookedWS.prototype = NativeWS.prototype;
    for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) HookedWS[k] = NativeWS[k];
    window.WebSocket = HookedWS;
  }

  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.__ct !== 'dump-request') return;
    const lines = [
      `WebSocket kancası: ${NativeWS ? 'kuruldu' : 'WebSocket yok'}`,
      `görülen mesaj türleri (${kinds.size}):`,
      ...[...kinds.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 40)
        .map(([k, v]) => `  ${k} ×${v}`),
      '',
      `örnek mesajlar (${samples.length}):`,
      ...samples.map(
        (s, i) => `\n--- [${i}] ${s.dir}${s.interesting ? ' · tahta olabilir' : ''} · ${s.kind}\n${s.text}`,
      ),
    ];
    window.postMessage({ __ct: 'dump-reply', text: lines.join('\n') }, '*');
  });
})();
