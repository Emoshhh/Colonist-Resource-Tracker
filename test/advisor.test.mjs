/**
 * Öneri motoru ve gelir tahmini.
 *
 * Buradaki testlerin derdi "öneri çıkıyor mu" değil, ÖNERİNİN DOĞRU olması:
 * yanlış bir "şimdi şehir kurabilirsin" önerisi, hiç öneri vermemekten
 * kötüdür — oyuncu panele güvenip hamlesini ona göre yapıyor.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  emptyIncome,
  noteProduction,
  expectedIncome,
  blockValue,
  bestBlocks,
  emptyPorts,
  notePort,
  tradeRate,
  DICE_PROB,
} from '../extension/src/core/income.js';
import { advise, affordable } from '../extension/src/core/advisor.js';
import { toVector } from '../extension/src/core/resources.js';

/* ------------------------------------------------------------- gelir */

test('aynı sayıda görülen en yüksek üretim kapasite sayılır', () => {
  const t = emptyIncome();
  // 6 geldiğinde önce 1 odun (haydut yarısını kesmiş), sonra 2 odun.
  noteProduction(t, 6, toVector({ lumber: 1 }));
  noteProduction(t, 6, toVector({ lumber: 2 }));
  noteProduction(t, 6, toVector({ lumber: 1 }));
  assert.equal(t[6][0], 2, 'kapasite düşmemeli');
});

test('beklenen gelir gerçek zar olasılığıyla hesaplanır', () => {
  const t = emptyIncome();
  noteProduction(t, 6, toVector({ lumber: 2 })); // 5/36
  noteProduction(t, 8, toVector({ ore: 1 })); // 5/36
  const inc = expectedIncome(t);
  assert.ok(Math.abs(inc.lumber - (2 * 5) / 36) < 1e-9);
  assert.ok(Math.abs(inc.ore - 5 / 36) < 1e-9);
  assert.ok(Math.abs(inc.total - 15 / 36) < 1e-9);
});

test('gelmiş zar sıklığı beklentiyi değiştirmez (kumarbaz yanılgısı yok)', () => {
  // Aynı tablo, farklı "geçmiş" — expectedIncome geçmişe hiç bakmıyor.
  const t = emptyIncome();
  noteProduction(t, 9, toVector({ grain: 1 }));
  assert.equal(expectedIncome(t).grain, DICE_PROB[9]);
});

test('haydut değeri: hangi sayıyı kapatmak daha çok keser', () => {
  const t = emptyIncome();
  noteProduction(t, 8, toVector({ ore: 3 })); // 5/36 * 3 = 0.417
  noteProduction(t, 4, toVector({ grain: 4 })); // 3/36 * 4 = 0.333
  assert.ok(blockValue(t, 8) > blockValue(t, 4));
  const best = bestBlocks(t, 2);
  assert.equal(best[0].roll, 8);
  assert.equal(best[0].cards, 3);
  assert.equal(best[1].roll, 4);
});

test('7 haydut hedefi olarak önerilmez', () => {
  const t = emptyIncome();
  noteProduction(t, 7, toVector({ ore: 9 }));
  assert.deepEqual(bestBlocks(t), []);
});

/* ------------------------------------------------------------ liman */

test('takas oranı limanı ele verir', () => {
  const p = emptyPorts();
  notePort(p, ['wool', 'wool'], ['grain']);
  assert.equal(p.wool, true);
  assert.equal(tradeRate(p, 'wool'), 2);
  assert.equal(tradeRate(p, 'ore'), 4);

  notePort(p, ['ore', 'ore', 'ore'], ['grain']);
  assert.equal(p.generic, true);
  assert.equal(tradeRate(p, 'ore'), 3);
});

test('karışık kaynaklı takastan liman çıkarılmaz', () => {
  const p = emptyPorts();
  notePort(p, ['wool', 'wool', 'ore', 'ore'], ['grain', 'brick']);
  assert.deepEqual(p, emptyPorts(), 'belirsiz takas liman sayılmamalı');
});

/* ---------------------------------------------------------- öneriler */

/** Rapor satırı kurucu: min değerleri kesin eldir. */
function player(name, hand, extra = {}) {
  const v = toVector(hand);
  return {
    name,
    res: ['lumber', 'brick', 'wool', 'grain', 'ore'].map((res, i) => ({
      res,
      min: v[i],
      max: v[i],
      certain: true,
      mean: v[i],
      p: 1,
    })),
    unknown: 0,
    known: v.reduce((a, b) => a + b, 0),
    totalMax: v.reduce((a, b) => a + b, 0),
    devCards: 0,
    pieces: { road: 10, settlement: 3, city: 3 },
    ...extra,
  };
}

test('kesin elle kurulabilecekler doğru listelenir', () => {
  assert.deepEqual(affordable(player('A', { grain: 2, ore: 3 })), ['city']);
  assert.deepEqual(affordable(player('A', { lumber: 1, brick: 1 })), ['road']);
  assert.deepEqual(
    affordable(player('A', { lumber: 1, brick: 1, wool: 1, grain: 1 })),
    ['settlement', 'road'],
  );
  assert.deepEqual(affordable(player('A', { wool: 5 })), []);
});

test('taşı bitmiş yapı önerilmez', () => {
  const p = player('A', { grain: 2, ore: 3 }, { pieces: { road: 5, settlement: 2, city: 0 } });
  assert.deepEqual(affordable(p), []);
});

test('şehir kurulabiliyorsa öncelikli olarak söylenir', () => {
  const rep = { players: [player('Ben', { grain: 2, ore: 3 }), player('Rakip', {})] };
  const tips = advise({ report: rep, me: 'Ben' });
  const firsat = tips.find((t) => /Şimdi kurabilirsin/.test(t.text));
  assert.ok(firsat, 'kurulabilir önerisi olmalı');
  assert.match(firsat.text, /Şehir/);
  assert.match(firsat.detail, /üretimi ikiye katlar/);
});

test('elde 8+ kart varsa 7 uyarısı en üstte', () => {
  const rep = { players: [player('Ben', { wool: 5, grain: 4 }), player('Rakip', {})] };
  const tips = advise({ report: rep, me: 'Ben' });
  assert.equal(tips[0].level, 'tehdit');
  assert.match(tips[0].text, /9 kart/);
  assert.match(tips[0].text, /4 tanesini atarsın/);
});

test('7 kartta uyarı yok (atma sınırı 8)', () => {
  const rep = { players: [player('Ben', { wool: 4, grain: 3 }), player('Rakip', {})] };
  const tips = advise({ report: rep, me: 'Ben' });
  assert.ok(!tips.some((t) => /7 gelirse/.test(t.text)));
});

test('takas planı liman oranını kullanır', () => {
  // 2 koyun + 2 buğday + 3 maden: şehir için 1 buğday eksik.
  // Koyun limanı varsa 2 koyun -> 1 buğday ile tamamlanır.
  const rep = { players: [player('Ben', { wool: 2, grain: 1, ore: 3 }), player('Rakip', {})] };
  const ports = new Map([['Ben', { ...emptyPorts(), wool: true }]]);
  const tips = advise({ report: rep, me: 'Ben', ports });
  const takas = tips.find((t) => /Takasla/.test(t.text));
  assert.ok(takas, 'takas önerisi olmalı');
  assert.match(takas.text, /Şehir/);
  assert.match(takas.text, /2 Koyun -> 1 Buğday/);
});

test('limansız oyuncuya 4:1 oranı uygulanır', () => {
  // 3 koyun yetmez (4 gerekir), öneri çıkmamalı.
  const rep = { players: [player('Ben', { wool: 3, grain: 1, ore: 3 }), player('Rakip', {})] };
  const tips = advise({ report: rep, me: 'Ben' });
  assert.ok(!tips.some((t) => /Takasla/.test(t.text)));
});

test('rakibin kurabilecekleri tehdit olarak bildirilir', () => {
  const rep = {
    players: [player('Ben', {}), player('Rakip', { grain: 2, ore: 3 })],
  };
  const tips = advise({ report: rep, me: 'Ben' });
  const tehdit = tips.find((t) => /Rakip şu an kurabilir/.test(t.text));
  assert.ok(tehdit);
  assert.equal(tehdit.level, 'tehdit');
  assert.match(tehdit.text, /Şehir/);
});

test('rakibin belirsiz kartı varsa tehdit buna dikkat çeker', () => {
  const rival = player('Rakip', { grain: 2, ore: 3 });
  rival.unknown = 3;
  const tips = advise({ report: { players: [player('Ben', {}), rival] }, me: 'Ben' });
  const tehdit = tips.find((t) => /Rakip şu an kurabilir/.test(t.text));
  assert.match(tehdit.detail, /3 kartının türü bilinmiyor/);
});

test('haydut önerisi en çok kart kesen sayıyı seçer', () => {
  const income = new Map();
  const t = emptyIncome();
  noteProduction(t, 8, toVector({ ore: 3 }));
  noteProduction(t, 4, toVector({ grain: 1 }));
  income.set('Rakip', t);

  const rep = { players: [player('Ben', {}), player('Rakip', { ore: 1, grain: 2 })] };
  const tips = advise({ report: rep, me: 'Ben', income });
  const haydut = tips.find((t2) => /Haydut:/.test(t2.text));
  assert.ok(haydut);
  assert.match(haydut.text, /8 sayısını kapat/);
  assert.match(haydut.text, /3 kart/);
});

test('çalınacak kaynak rakibin bir sonraki yapısına göre seçilir', () => {
  // Rakip şehre 1 maden uzakta; elinde maden ve koyun var. Maden çalınmalı.
  const rep = {
    players: [player('Ben', {}), player('Rakip', { grain: 2, ore: 2, wool: 4 })],
  };
  const tips = advise({ report: rep, me: 'Ben', income: new Map() });
  const cal = tips.find((t) => /çal/.test(t.text));
  assert.ok(cal, 'çalma önerisi olmalı');
  assert.match(cal.text, /Maden çal/);
});

test('gelir karşılaştırması iki tarafı da hesaba katar', () => {
  const income = new Map();
  const mineT = emptyIncome();
  noteProduction(mineT, 6, toVector({ lumber: 2 }));
  const rivalT = emptyIncome();
  noteProduction(rivalT, 8, toVector({ ore: 2 }));
  noteProduction(rivalT, 5, toVector({ grain: 2 }));
  income.set('Ben', mineT);
  income.set('Rakip', rivalT);

  const rep = { players: [player('Ben', {}), player('Rakip', {})] };
  const tips = advise({ report: rep, me: 'Ben', income });
  const gelir = tips.find((t) => /Beklenen gelir/.test(t.text));
  assert.ok(gelir);
  assert.match(gelir.text, /sen 0\.28/);
  assert.match(gelir.text, /Rakip 0\.50/);
  assert.match(gelir.detail, /En zayıf kaynağın/);
});

test('oyuncu yoksa ya da rapor boşsa çökmez', () => {
  assert.deepEqual(advise({}), []);
  assert.deepEqual(advise({ report: { players: [] }, me: 'Ben' }), []);
  assert.deepEqual(advise({ report: { players: [player('X', {})] }, me: 'Ben' }), []);
});

test('öneriler önem sırasına göre sıralanır', () => {
  const rep = {
    players: [
      player('Ben', { wool: 5, grain: 4 }), // 7 riski (tehdit)
      player('Rakip', { grain: 2, ore: 3 }), // kurabilir (tehdit)
    ],
  };
  const tips = advise({ report: rep, me: 'Ben' });
  const ranks = tips.map((t) => t.level);
  const idxTehdit = ranks.lastIndexOf('tehdit');
  const idxBilgi = ranks.indexOf('bilgi');
  if (idxBilgi >= 0) assert.ok(idxTehdit < idxBilgi, 'tehditler bilgilerden önce gelmeli');
});

test('bolluk değil darboğaz çalınır', () => {
  // Rakipte 5 koyun var ama şehre 1 maden uzakta: koyun çalmak boşuna.
  const rep = {
    players: [player('Ben', {}), player('Rakip', { wool: 5, grain: 2, ore: 2 })],
  };
  const cal = advise({ report: rep, me: 'Ben' }).find((t) => /çal/.test(t.text));
  assert.match(cal.text, /Maden çal/, 'en bol kaynağı değil, eksiğe en yakın olanı');
});

test('hiç kart tutmayan rakipte çalma önerisi çıkmaz', () => {
  const rep = { players: [player('Ben', {}), player('Rakip', {})] };
  assert.ok(!advise({ report: rep, me: 'Ben' }).some((t) => /çal/.test(t.text)));
});

/* ======================================================= sade arayüz
 * bestMoves(): tek "en iyi hamle" (gerekirse ikincisi) + en fazla bir
 * uyarı. Buradaki testlerin derdi SIRALAMA: yanlış hamleyi en üste
 * koymak, hiç öneri vermemekten kötü.
 */
import { bestMoves } from '../extension/src/core/advisor.js';

test('şehir her zaman köyün önünde önerilir', () => {
  const rep = {
    players: [player('Ben', { lumber: 1, brick: 1, wool: 1, grain: 3, ore: 3 }), player('R', {})],
  };
  const { moves } = bestMoves({ report: rep, me: 'Ben' });
  assert.match(moves[0].text, /Şehir kur/);
  assert.ok(moves.length <= 2, 'en fazla iki hamle');
  if (moves[1]) assert.match(moves[1].text, /Köy kur/);
});

test('zayıf ikinci hamle gösterilmez', () => {
  // Şehir (100) + yol (25): yol çok geride, tek hamle kalmalı.
  const rep = { players: [player('Ben', { lumber: 1, brick: 1, grain: 2, ore: 3 }), player('R', {})] };
  const { moves } = bestMoves({ report: rep, me: 'Ben' });
  assert.equal(moves.length, 1);
  assert.match(moves[0].text, /Şehir kur/);
});

test('hiçbir şey kurulamıyorsa takas hamlesi önerilir', () => {
  const rep = { players: [player('Ben', { wool: 4, grain: 1, ore: 3 }), player('R', {})] };
  const { moves } = bestMoves({ report: rep, me: 'Ben' });
  assert.equal(moves.length >= 1, true);
  assert.match(moves[0].text, /4 Koyun -> 1 Buğday, sonra Şehir kur/);
});

test('7 attığımız anda haydut en iyi hamle olur', () => {
  const income = new Map();
  const t = emptyIncome();
  noteProduction(t, 8, toVector({ ore: 3 }));
  income.set('R', t);
  const rep = {
    players: [player('Ben', { grain: 2, ore: 3 }), player('R', { ore: 2, grain: 2 })],
    lastEvent: { kind: 'roll', total: 7, player: 'Ben' },
  };
  const { moves } = bestMoves({ report: rep, me: 'Ben', income });
  assert.match(moves[0].text, /^Haydut:/);
  assert.match(moves[0].text, /8 sayısını kapat/);
});

test('7 atılmadıysa ve şövalye yoksa haydut önerilmez', () => {
  const income = new Map();
  const t = emptyIncome();
  noteProduction(t, 8, toVector({ ore: 3 }));
  income.set('R', t);
  const rep = { players: [player('Ben', { grain: 2, ore: 3 }), player('R', { ore: 1 })] };
  const { moves } = bestMoves({ report: rep, me: 'Ben', income });
  assert.ok(!moves.some((m) => /Haydut/.test(m.text)));
});

test('7 geldiğinde uyarı ne atacağını söyler', () => {
  const rep = {
    players: [player('Ben', { wool: 6, grain: 3 }), player('R', {})],
    lastEvent: { kind: 'roll', total: 7, player: 'R' },
  };
  const { warning } = bestMoves({ report: rep, me: 'Ben' });
  assert.match(warning.text, /7 geldi/);
  assert.match(warning.text, /4 kart atacaksın/);
  assert.match(warning.detail, /Koyun/);
});

test('uyarı tek: rakip tehdidi 7 riskinin önüne geçmez', () => {
  // Hem elim kalabalık hem rakip şehir kurabilir; 7 henüz gelmedi.
  const rep = {
    players: [player('Ben', { wool: 5, grain: 4 }), player('R', { grain: 2, ore: 3 })],
  };
  const { warning } = bestMoves({ report: rep, me: 'Ben' });
  assert.match(warning.text, /R şehir kurabilir/, 'rakip tehdidi daha acil');
});

test('sakin durumda uyarı yok', () => {
  const rep = { players: [player('Ben', { wool: 2 }), player('R', { wool: 1 })] };
  assert.equal(bestMoves({ report: rep, me: 'Ben' }).warning, null);
});

test('boş girdide çökmez', () => {
  assert.deepEqual(bestMoves({}), { moves: [], warning: null });
  assert.deepEqual(bestMoves({ report: { players: [] }, me: 'Ben' }), { moves: [], warning: null });
});

/* ------------------------------------------------- "nereye kurayım?"
 * "Şehir kur" tek başına işe yaramıyor. Tahtayı okuyamadığımız sürece
 * verilebilecek en iyi cevap, en değerli SAYIYI söylemek: oyuncu tahtada
 * o sayıyı bulup yanındaki kendi köyüne bakıyor.
 */
test('şehir önerisi hangi sayıya kurulacağını söyler', () => {
  const income = new Map();
  const t = emptyIncome();
  noteProduction(t, 6, toVector({ ore: 2 })); // 5/36*2 = 0.28
  noteProduction(t, 4, toVector({ grain: 1 })); // 3/36 = 0.08
  income.set('Ben', t);

  const rep = { players: [player('Ben', { grain: 2, ore: 3 }), player('R', {})] };
  const { moves } = bestMoves({ report: rep, me: 'Ben', income });
  assert.match(moves[0].text, /Şehir kur/);
  assert.match(moves[0].detail, /6 sayısına değen köyünü yükselt/);
  assert.match(moves[0].detail, /\+0\.28 kart/);
  assert.match(moves[0].detail, /ikinci seçenek 4/);
});

test('gelir tablosu yokken şehir önerisi yine de verilir, ipucu olmadan', () => {
  const rep = { players: [player('Ben', { grain: 2, ore: 3 }), player('R', {})] };
  const { moves } = bestMoves({ report: rep, me: 'Ben' });
  assert.match(moves[0].text, /Şehir kur/);
  assert.equal(moves[0].detail, null, 'uydurma ipucu verilmemeli');
});

test('köy ve yol için de yön tarifi var', () => {
  const rep = {
    players: [player('Ben', { lumber: 2, brick: 2, wool: 1, grain: 1 }), player('R', {})],
  };
  const { moves } = bestMoves({ report: rep, me: 'Ben' });
  const koy = moves.find((m) => /Köy kur/.test(m.text));
  assert.match(koy.detail, /6\/8/);
});
