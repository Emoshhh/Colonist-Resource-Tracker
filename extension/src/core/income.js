/**
 * Gelir motoru: kim hangi zar sayısında ne üretiyor?
 *
 * Tahtayı okumaya gerek yok. Log zaten her atıştan sonra kimin ne aldığını
 * yazıyor; aynı sayı birkaç kez gelince oyuncunun o sayıdaki ÜRETİM
 * KAPASİTESİ ortaya çıkıyor. Gözlenen en yüksek değer alınır, çünkü:
 *   - haydut bir araziyi kapattığında o atışta eksik alınır (düşük örnek),
 *   - köy şehre dönünce üretim artar ve bir daha azalmaz (yüksek örnek).
 * Yani maksimum, "şu an bu sayıdan kaç kart alır" sorusunun en iyi cevabı.
 *
 * Beklenen gelir, GERÇEK zar olasılıklarıyla hesaplanır — gelmiş zarların
 * sıklığıyla değil. "9 az geldi, artık gelir" diye oynamak kumarbaz
 * yanılgısıdır; zar hafızasız. (Colonist'in karma sistemi bunu bozuyor
 * olabilir ama elimizdeki veri henüz bunu göstermiyor, o yüzden adil
 * olasılığa göre oynuyoruz.)
 */

import { RESOURCES, RES_INDEX, emptyHand } from './resources.js';

/** İki zarın gerçek olasılıkları: 36'da kaç. */
export const DICE_WAYS = [0, 0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1];
export const DICE_PROB = DICE_WAYS.map((w) => w / 36);

/** Oyuncu başına 2..12 için kaynak vektörü. */
export function emptyIncome() {
  return Array.from({ length: 13 }, () => emptyHand());
}

/**
 * Bir atıştaki üretimi kaydet. Aynı sayı için daha yüksek bir değer
 * görülürse kapasite güncellenir.
 */
export function noteProduction(table, roll, vec) {
  if (!table || roll < 2 || roll > 12 || !vec) return table;
  const row = table[roll];
  for (let i = 0; i < row.length; i += 1) {
    if (vec[i] > row[i]) row[i] = vec[i];
  }
  return table;
}

/** Zar başına beklenen kart: { lumber: 0.42, ..., total: 1.9 } */
export function expectedIncome(table) {
  const out = { total: 0 };
  for (const res of RESOURCES) out[res] = 0;
  if (!table) return out;
  for (let n = 2; n <= 12; n += 1) {
    const p = DICE_PROB[n];
    if (!p) continue;
    for (const res of RESOURCES) {
      const v = table[n][RES_INDEX[res]] * p;
      out[res] += v;
      out.total += v;
    }
  }
  return out;
}

/**
 * Haydut bu sayıya konursa zar başına kaç kart kesilir?
 * Bir arazi engellenir, ama log tek tek arazileri değil toplam üretimi
 * gösterdiği için bu "o sayının tamamı" üzerinden üst sınırdır.
 */
export function blockValue(table, roll) {
  if (!table || roll < 2 || roll > 12) return 0;
  const sum = table[roll].reduce((a, b) => a + b, 0);
  return sum * DICE_PROB[roll];
}

/** Haydut için en değerli sayılar, yüksekten düşüğe. */
export function bestBlocks(table, limit = 3) {
  const out = [];
  for (let n = 2; n <= 12; n += 1) {
    if (n === 7) continue;
    const value = blockValue(table, n);
    if (value > 0) out.push({ roll: n, value, cards: table[n].reduce((a, b) => a + b, 0) });
  }
  out.sort((a, b) => b.value - a.value);
  return out.slice(0, limit);
}

/**
 * Banka takaslarından liman çıkarımı.
 * 4:1 herkeste var; 3:1 genel liman, 2:1 o kaynağın limanı demektir.
 * Oyuncunun yaptığı takas oranı, sahip olduğu limanı ele veriyor.
 */
export function emptyPorts() {
  return { generic: false, lumber: false, brick: false, wool: false, grain: false, ore: false };
}

export function notePort(ports, gave, took) {
  if (!ports || !Array.isArray(gave) || !Array.isArray(took) || !took.length) return ports;
  const ratio = gave.length / took.length;
  const kinds = [...new Set(gave)];
  // Karışık kaynak verilmişse (ör. 2 koyun + 4 maden) oran tek bir limana
  // ait değildir; böyle takaslar atlanır.
  if (kinds.length !== 1) return ports;
  const res = kinds[0];
  if (ratio <= 2 && ports[res] !== undefined) ports[res] = true;
  else if (ratio <= 3) ports.generic = true;
  return ports;
}

/** Bir kaynağı bankaya kaça veriyoruz? */
export function tradeRate(ports, res) {
  if (!ports) return 4;
  if (ports[res]) return 2;
  if (ports.generic) return 3;
  return 4;
}
