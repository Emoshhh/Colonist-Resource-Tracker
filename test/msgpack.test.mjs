/**
 * MessagePack çözücü.
 *
 * Colonist'in WebSocket trafiği ikili; tahtayı okumanın tek yolu bu
 * paketleri çözmek. Çözücü yanlış çalışırsa protokolü yanlış tanırız ve
 * tahta okuyucusu baştan sakat doğar — o yüzden hem doğru çözdüğü hem de
 * YANLIŞ formatı reddettiği test ediliyor.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  decodeMsgpack,
  toHex,
  fromHex,
  printableStrings,
} from '../extension/src/core/msgpack.js';

const b = (...nums) => Uint8Array.from(nums);
const dec = (...nums) => decodeMsgpack(b(...nums));

test('küçük tamsayılar', () => {
  assert.deepEqual(dec(0x00), { ok: true, value: 0, consumed: 1 });
  assert.deepEqual(dec(0x7f), { ok: true, value: 127, consumed: 1 });
  assert.deepEqual(dec(0xff), { ok: true, value: -1, consumed: 1 });
  assert.deepEqual(dec(0xe0), { ok: true, value: -32, consumed: 1 });
});

test('geniş tamsayılar ve ondalıklar', () => {
  assert.equal(dec(0xcc, 0xff).value, 255);
  assert.equal(dec(0xcd, 0x01, 0x00).value, 256);
  assert.equal(dec(0xce, 0x00, 0x01, 0x00, 0x00).value, 65536);
  assert.equal(dec(0xd0, 0x80).value, -128);
  assert.equal(dec(0xd1, 0xff, 0x00).value, -256);
  assert.equal(dec(0xcb, 0x3f, 0xf0, 0, 0, 0, 0, 0, 0).value, 1);
});

test('sabitler', () => {
  assert.equal(dec(0xc0).value, null);
  assert.equal(dec(0xc2).value, false);
  assert.equal(dec(0xc3).value, true);
});

test('metin', () => {
  // fixstr "hex"
  assert.equal(dec(0xa3, 0x68, 0x65, 0x78).value, 'hex');
  // str8 "tile"
  assert.equal(dec(0xd9, 0x04, 0x74, 0x69, 0x6c, 0x65).value, 'tile');
});

test('dizi ve harita', () => {
  // [1, 2, 3]
  assert.deepEqual(dec(0x93, 0x01, 0x02, 0x03).value, [1, 2, 3]);
  // {"a": 5}
  assert.deepEqual(dec(0x81, 0xa1, 0x61, 0x05).value, { a: 5 });
  // iç içe: {"hexes": [1, {"t": 2}]}
  const r = decodeMsgpack(
    b(0x81, 0xa5, 0x68, 0x65, 0x78, 0x65, 0x73, 0x92, 0x01, 0x81, 0xa1, 0x74, 0x02),
  );
  assert.deepEqual(r.value, { hexes: [1, { t: 2 }] });
});

test('eksik bayt varsa başarısız sayılır', () => {
  // fixarray 3 eleman diyor ama iki tane var
  const r = dec(0x93, 0x01, 0x02);
  assert.equal(r.ok, false);
  assert.match(r.error, /tampon yetersiz/);
});

test('artık bayt kalırsa format tutmamış sayılır', () => {
  // Bu, "msgpack sandım ama değilmiş"i yakalayan asıl koruma:
  // tek bir 0x01 çözülür ama arkasında çöp kalır.
  const r = dec(0x01, 0xaa, 0xbb);
  assert.equal(r.ok, false);
  assert.match(r.error, /artık bayt/);
});

test('rastgele ikili veri msgpack sanılmaz', () => {
  // colonist paketleri msgpack değilse çözücü bunu söylemeli.
  const rastgele = b(0xc1, 0x12, 0x34, 0x56, 0x78, 0x9a);
  const r = decodeMsgpack(rastgele);
  assert.equal(r.ok, false);
});

test('boş tampon', () => {
  assert.equal(decodeMsgpack(new Uint8Array(0)).ok, false);
  assert.equal(decodeMsgpack(null).ok, false);
});

/* ------------------------------------------------------------ yardımcılar */

test('hex çevrimi iki yönlü çalışır', () => {
  const src = b(0x00, 0x0f, 0xa5, 0xff);
  assert.equal(toHex(src), '000fa5ff');
  assert.deepEqual([...fromHex('000fa5ff')], [...src]);
  assert.deepEqual([...fromHex('00 0f a5 ff')], [...src], 'boşluklar yok sayılmalı');
});

test('hex kırpıldığında kaç bayt kaldığını yazar', () => {
  assert.match(toHex(b(1, 2, 3, 4, 5), 2), /^0102…\(\+3 bayt\)$/);
});

test('okunabilir metin parçaları çıkarılır', () => {
  // İkili çöp arasına gömülü alan adları: format tanımanın en hızlı yolu.
  const bytes = b(0x01, 0x02, ...Buffer.from('tileType'), 0x00, 0xff, ...Buffer.from('hexes'));
  assert.deepEqual(printableStrings(bytes), ['tileType', 'hexes']);
});

test('kısa metin parçaları gürültü sayılır', () => {
  const bytes = b(0x41, 0x00, 0x42, 0x00); // "A", "B"
  assert.deepEqual(printableStrings(bytes, 4), []);
});
