/**
 * Tahta okuyucunun resim sınıflandırması ve tahta bulma keşfi.
 *
 * Gerçek colonist işaretlemesi elimizde olmadığı için burada yalnız
 * resim adlarından çıkarım ve "tahtayı bul" mantığı sınanıyor; asıl
 * ayrıştırıcı canlı dökümden sonra yazılacak.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { parseHtml, asDocument } from './helpers/html.mjs';
import {
  tileResource,
  tileNumber,
  portInfo,
  findBoardElement,
  dumpBoard,
} from '../extension/src/dom/board.js';

const CDN = 'https://cdn.colonist.io/dist/images';

test('arazi altıgenleri tanınır, çöl ayrı', () => {
  assert.equal(tileResource(`${CDN}/generated_tile_grain.svg`), 'grain');
  assert.equal(tileResource(`${CDN}/tile_ore.svg`), 'ore');
  assert.equal(tileResource(`${CDN}/generated_tile_desert.svg`), 'desert');
  assert.equal(tileResource(`${CDN}/card_grain.svg`), null, 'kart arazi değil');
});

test('sayı pulları okunur', () => {
  assert.equal(tileNumber(`${CDN}/prob_8.svg`), 8);
  assert.equal(tileNumber(`${CDN}/prob_12.svg`), 12);
  assert.equal(tileNumber(`${CDN}/card_wool.svg`), null);
});

test('limanlar ve oranları tanınır', () => {
  assert.deepEqual(portInfo(`${CDN}/port_wool.svg`), { res: 'wool', ratio: 2 });
  assert.deepEqual(portInfo(`${CDN}/harbor_3to1.svg`), { res: null, ratio: 3 });
  assert.equal(portInfo(`${CDN}/card_wool.svg`), null, 'kart liman değil');
});

/* Sahte tahta: arazi + sayı pulu + liman resimleri olan bir kap. */
function boardHtml() {
  const tiles = ['grain', 'ore', 'wool', 'lumber', 'brick', 'desert']
    .map((r) => `<div class="hex-AB"><img src="${CDN}/generated_tile_${r}.svg"></div>`)
    .join('');
  const nums = [8, 5, 9, 4, 6]
    .map((n) => `<div class="num-CD"><img src="${CDN}/prob_${n}.svg"></div>`)
    .join('');
  const ports = `<img src="${CDN}/port_wool.svg"><img src="${CDN}/harbor_3to1.svg">`;
  return `<div class="wrap-XX"><div class="gameBoard-ZZ">${tiles}${nums}${ports}</div></div>`;
}

test('tahta kabı bulunur', () => {
  const doc = asDocument(parseHtml(boardHtml()));
  const el = findBoardElement(doc);
  assert.ok(el, 'tahta bulunamadı');
  assert.match(String(el.className), /gameBoard/);
});

test('döküm arazileri, sayıları ve limanları sayar', () => {
  const doc = asDocument(parseHtml(boardHtml()));
  const out = dumpBoard(doc);
  assert.match(out, /araziler \(6\)/);
  assert.match(out, /sayı pulları \(5\)/);
  assert.match(out, /limanlar \(2\)/);
  assert.match(out, /wool 2:1/);
  assert.match(out, /3:1/);
});

test('tahta yoksa çökmez', () => {
  const doc = asDocument(parseHtml('<div class="bos"><span>merhaba</span></div>'));
  assert.equal(findBoardElement(doc), null);
  assert.match(dumpBoard(doc), /bulunamadı/);
});

test('tahta bulunamazsa teşhis döker, sadece "bulunamadı" demez', () => {
  const doc = asDocument(
    parseHtml(
      '<div class="app">' +
        '<canvas id="game" class="board-canvas" width="1200" height="800"></canvas>' +
        `<img src="${CDN}/card_lumber.svg">` +
        '</div>',
    ),
  );
  const out = dumpBoard(doc);
  assert.match(out, /canvas sayısı: 1/);
  assert.match(out, /board-canvas/);
  assert.match(out, /canvas\/WebGL ile çiziliyorsa DOM'dan okunamaz/);
  assert.match(out, /card_lumber ×1/);
});
