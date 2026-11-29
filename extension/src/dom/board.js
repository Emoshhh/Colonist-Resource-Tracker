/**
 * Tahta okuyucu.
 *
 * Log elleri ve üretimi veriyor ama araziler, sayı pulları, limanlar ve
 * kimin nerede binası olduğu yalnız tahtada. "Tüm kurallara göre en iyi
 * hamle" bunlar olmadan hesaplanamaz.
 *
 * Colonist'in tahta işaretlemesini elimizde örnek olmadan tahmin etmek
 * yanlış olur (class adlarına build hash'i ekleniyor, sürümle değişiyor).
 * Bu yüzden önce KEŞİF: dumpBoard() tahtayı bulur ve yapısını özetler;
 * gerçek ayrıştırıcı o çıktıya bakılarak yazılır.
 */

import { normalizeImageName, imageToResource, RES_LABEL } from '../core/resources.js';

/** Tahta kabı için denenecek seçiciler (hash'e dayanıklı önekler). */
export const BOARD_SELECTORS = [
  '#game_board',
  '[class*="gameBoard"]',
  '[class*="board-container"]',
  '[id*="board"]',
  'canvas',
];

/**
 * Alt elemanları gez. getElementsByTagName'e bağlanmıyoruz: bazı
 * düğümlerde yok ve testteki mini DOM'da da bulunmuyor; children ile
 * yürümek her yerde çalışıyor.
 */
function* descendants(el, limit = 5000) {
  let n = 0;
  const stack = [...(el.children || [])];
  while (stack.length && n < limit) {
    const node = stack.pop();
    n += 1;
    yield node;
    const kids = node.children;
    if (kids && kids.length) for (const k of kids) stack.push(k);
  }
}

function countDescendants(el, limit = 5000) {
  let n = 0;
  for (const _ of descendants(el, limit)) n += 1;
  return n;
}

/** Bir elemandaki arka plan / img adreslerini toplar. */
function imagesIn(el, limit = 400) {
  const out = [];
  const push = (raw) => {
    if (!raw) return;
    const name = normalizeImageName(raw);
    if (name) out.push(name);
  };
  if (el.tagName === 'IMG') push(el.getAttribute('src'));
  const bg = el.style && el.style.backgroundImage;
  if (bg) {
    const m = bg.match(/url\(["']?(.*?)["']?\)/);
    if (m) push(m[1]);
  }
  for (const k of descendants(el, limit)) {
    if (k.tagName === 'IMG') push(k.getAttribute && k.getAttribute('src'));
    const kbg = k.style && k.style.backgroundImage;
    if (kbg) {
      const m = kbg.match(/url\(["']?(.*?)["']?\)/);
      if (m) push(m[1]);
    }
  }
  return out;
}

/** Arazi altıgeni resmi mi? ("generated_tile_grain", "tile_ore"...) */
export function tileResource(name) {
  const m = /^(?:generated_tile|tile|hex)[_-]?(.*)$/.exec(normalizeImageName(name) || '');
  if (!m) return null;
  if (/desert/.test(m[1])) return 'desert';
  return imageToResource(m[1]);
}

/** Sayı pulu mu? ("prob_8") */
export function tileNumber(name) {
  const m = /^prob[_-]?(\d+)/.exec(normalizeImageName(name) || '');
  return m ? Number(m[1]) : null;
}

/**
 * Liman resmi mi? Colonist bunları "port_wool", "harbor_3to1" gibi
 * adlandırıyor olabilir; ikisini de dene ve oranı çıkar.
 * @returns {{res:string|null, ratio:number}|null}
 */
export function portInfo(name) {
  const base = normalizeImageName(name) || '';
  if (!/^(?:port|harbor|harbour)/.test(base)) return null;
  if (/3to1|3_1|generic|any/.test(base)) return { res: null, ratio: 3 };
  const res = imageToResource(base.replace(/^(?:port|harbor|harbour)[_-]?/, ''));
  if (res) return { res, ratio: 2 };
  return { res: null, ratio: 3 };
}

/** Tahta kabını bul: en çok arazi resmi barındıran eleman. */
export function findBoardElement(root = document) {
  const body = root.body || root;
  if (!body) return null;

  for (const sel of BOARD_SELECTORS) {
    const found = root.querySelectorAll ? root.querySelectorAll(sel) : [];
    for (const el of found) {
      if (imagesIn(el, 200).some((n) => tileResource(n))) return el;
    }
  }

  // Seçiciler tutmazsa içeriğe bak: en çok arazi resmi olan en dar eleman.
  let best = null;
  let bestHits = 0;
  let bestSize = Infinity;
  for (const el of descendants(body, 6000)) {
    const kids = countDescendants(el, 4001);
    if (kids < 5 || kids > 4000) continue;
    const hits = imagesIn(el, 300).filter((n) => tileResource(n)).length;
    if (hits < 5) continue;
    if (hits > bestHits || (hits === bestHits && kids < bestSize)) {
      best = el;
      bestHits = hits;
      bestSize = kids;
    }
  }
  return best;
}

/**
 * Keşif dökümü: tahtayı bul, içindeki resimleri sınıflandır, ham HTML'den
 * bir örnek ver. Amaç ayrıştırmak değil, işaretlemeyi GÖRMEK.
 */
export function dumpBoard(root = document) {
  const el = findBoardElement(root);
  if (!el) return diagnose(root);

  const names = imagesIn(el, 2000);
  const tiles = [];
  const numbers = [];
  const ports = [];
  const other = new Map();
  for (const n of names) {
    const t = tileResource(n);
    if (t) {
      tiles.push(t);
      continue;
    }
    const num = tileNumber(n);
    if (num) {
      numbers.push(num);
      continue;
    }
    const p = portInfo(n);
    if (p) {
      ports.push(p.res ? `${p.res} 2:1` : '3:1');
      continue;
    }
    other.set(n, (other.get(n) || 0) + 1);
  }

  const say = (arr) => {
    const m = new Map();
    for (const v of arr) m.set(v, (m.get(v) || 0) + 1);
    return [...m.entries()].map(([k, v]) => `${k}×${v}`).join(', ') || '(yok)';
  };

  const head = [
    `<${el.tagName.toLowerCase()} id="${el.id}" class="${el.className}">`,
    `alt eleman sayısı: ${countDescendants(el)}`,
    '',
    `araziler (${tiles.length}): ${say(tiles.map((t) => RES_LABEL[t] || t))}`,
    `sayı pulları (${numbers.length}): ${say(numbers)}`,
    `limanlar (${ports.length}): ${say(ports)}`,
    `tanınmayan resimler: ${[...other.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40)
      .map(([k, v]) => `${k}×${v}`)
      .join(', ') || '(yok)'}`,
    '',
    '--- ham HTML (kırpılmış) ---',
  ];

  const LIMIT = 120000;
  const html = el.outerHTML || '';
  return (
    head.join('\n') +
    '\n' +
    (html.length > LIMIT ? html.slice(0, LIMIT) + `\n…(${html.length} karakterden kırpıldı)` : html)
  );
}

/**
 * Tahta bulunamadığında ne olduğunu ANLAT.
 *
 * İlk sürüm sadece "bulunamadı" diyordu; bu hiçbir işe yaramadı. Tahta
 * ekranda görünüyorsa ama DOM'da arazi resmi yoksa büyük ihtimalle
 * canvas'a çiziliyor demektir — o zaman DOM okumak hiç çalışmaz ve
 * bambaşka bir yol gerekir. Bunu ayırt edebilmek için sayfadaki
 * canvas'ları, en büyük kapları ve rastlanan resim adlarını döküyoruz.
 */
function diagnose(root) {
  const body = root.body || root;
  const lines = ['tahta elemanı bulunamadı — sayfanın durumu:', ''];

  const canvases = [];
  const names = new Map();
  let nodes = 0;
  for (const n of descendants(body, 20000)) {
    nodes += 1;
    if (n.tagName === 'CANVAS') {
      canvases.push(
        `<canvas id="${n.id || ''}" class="${n.className || ''}" ` +
          `width=${n.getAttribute ? n.getAttribute('width') : '?'} ` +
          `height=${n.getAttribute ? n.getAttribute('height') : '?'}>`,
      );
    }
    if (n.tagName === 'IMG') {
      const nm = normalizeImageName(n.getAttribute && n.getAttribute('src'));
      if (nm) names.set(nm, (names.get(nm) || 0) + 1);
    }
    const bg = n.style && n.style.backgroundImage;
    if (bg) {
      const m = bg.match(/url\(["']?(.*?)["']?\)/);
      if (m) {
        const nm = normalizeImageName(m[1]);
        if (nm) names.set(nm, (names.get(nm) || 0) + 1);
      }
    }
  }

  lines.push(`toplam DOM düğümü: ${nodes}`);
  lines.push(`canvas sayısı: ${canvases.length}`);
  for (const c of canvases.slice(0, 10)) lines.push('  ' + c);
  if (canvases.length) {
    lines.push('');
    lines.push('  >> Tahta canvas/WebGL ile çiziliyorsa DOM\'dan okunamaz.');
  }

  lines.push('');
  lines.push(`sayfadaki farklı resim adı: ${names.size}`);
  const top = [...names.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60);
  for (const [k, v] of top) lines.push(`  ${k} ×${v}`);

  lines.push('');
  lines.push('body alt elemanları:');
  for (const c of (body.children || [])) {
    lines.push(
      `  <${String(c.tagName).toLowerCase()} id="${c.id || ''}" class="${c.className || ''}"> ` +
        `(${countDescendants(c, 50000)} düğüm)`,
    );
  }
  return lines.join('\n');
}
