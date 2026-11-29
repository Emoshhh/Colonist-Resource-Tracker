/**
 * Öneri motoru.
 *
 * Girdi: takip ettiğimiz durum (eller, yapı taşları, gelir tabloları,
 * limanlar). Çıktı: sıralı öneri listesi. Saf fonksiyon — DOM yok, rastgele
 * yok, test edilebilir.
 *
 * İki kural:
 *  1. Yalnız KESİN bildiğimizle öneri verilir. Rakibin elinde "olabilecek"
 *     kartlara göre tehdit uydurmak paniğe yol açar; garanti alt sınır
 *     kullanılır, belirsizlik ayrıca söylenir.
 *  2. Zar olasılıkları GERÇEK olasılıklardır. "6 çok geldi artık gelmez"
 *     gibi bir şey yok.
 */

import { RESOURCES, RES_LABEL, COSTS, PIECE_LABEL, toVector } from './resources.js';
import { expectedIncome, bestBlocks, tradeRate, DICE_PROB } from './income.js';

/** Önem sırası: büyük sayı üste çıkar. */
const LEVEL_RANK = { tehdit: 3, firsat: 2, bilgi: 1 };

const sumVec = (v) => v.reduce((a, b) => a + b, 0);

/** Eldeki kesin kartlar: [odun, tuğla, koyun, buğday, maden] */
function certainHand(player) {
  return player.res.map((c) => c.min);
}

/** cost vektörü elde var mı? Yoksa eksik vektörü döner. */
function missingFor(hand, cost) {
  const need = toVector(cost);
  const miss = need.map((n, i) => Math.max(0, n - hand[i]));
  return { need, miss, total: sumVec(miss) };
}

/** Hangi yapılar şu an kurulabilir? (taş stoğu da hesaba katılır) */
export function affordable(player) {
  const hand = certainHand(player);
  const pieces = player.pieces || {};
  const out = [];
  for (const item of ['city', 'settlement', 'road', 'devcard']) {
    const { total } = missingFor(hand, COSTS[item]);
    if (total > 0) continue;
    // Taşı kalmamış bir yapıyı önermenin anlamı yok.
    if (item !== 'devcard' && pieces[item] === 0) continue;
    out.push(item);
  }
  return out;
}

/**
 * Elindeki fazlalığı bankaya verip hedefi kurabilir misin?
 * Fazlalık = hedefte gerekmeyen kartlar. Liman oranları kullanılır.
 */
function tradePlan(hand, cost, ports) {
  const { need, miss, total } = missingFor(hand, cost);
  if (total === 0) return { ready: true, trades: [] };

  // Hedefte gerekmeyen (ya da fazla olan) kartlar takas için harcanabilir.
  const spare = hand.map((n, i) => Math.max(0, n - need[i]));
  const trades = [];
  for (let i = 0; i < miss.length; i += 1) {
    for (let k = 0; k < miss[i]; k += 1) {
      // Her eksik kart için en ucuz kaynaktan takas ara.
      let best = -1;
      let bestRate = Infinity;
      for (let j = 0; j < spare.length; j += 1) {
        if (j === i) continue;
        const rate = tradeRate(ports, RESOURCES[j]);
        if (spare[j] >= rate && rate < bestRate) {
          bestRate = rate;
          best = j;
        }
      }
      if (best < 0) return { ready: false, trades: null };
      spare[best] -= bestRate;
      trades.push({ give: RESOURCES[best], count: bestRate, take: RESOURCES[i] });
    }
  }
  return { ready: false, trades };
}

/** Rakibin kesin eliyle kurabilecekleri + kaç kart uzakta olduğu. */
function threatsFrom(player) {
  const hand = certainHand(player);
  const out = [];
  for (const item of ['city', 'settlement', 'road', 'devcard']) {
    const { miss, total } = missingFor(hand, COSTS[item]);
    out.push({ item, missing: total, missVec: miss });
  }
  return out;
}

/**
 * Haydut kime, hangi sayıya, hangi kaynağı çalmaya?
 * Sayı seçimi beklenen gelir kaybına göre; kaynak seçimi rakibin bir
 * sonraki yapısını en çok geciktirene göre.
 */
function robberAdvice(rival, rivalIncome) {
  const blocks = rivalIncome ? bestBlocks(rivalIncome, 2) : [];
  const threats = threatsFrom(rival).sort((a, b) => a.missing - b.missing);
  const next = threats[0];

  /*
   * Çalınacak kaynak: DARBOĞAZ çalınır, bolluk değil.
   *
   * Rakibin 4 koyunu ve 2 madeni varsa, koyun çalmak hiçbir şeyi
   * geciktirmez — maden çalmak şehri erteler. Bu yüzden hedefin
   * gerektirdiği kaynaklar arasından "elinde en az PAYI olan"
   * (hand - need en küçük) seçilir.
   *
   * Hedef de en değerli yakın yapıdır: şehir > köy > gelişim kartı > yol.
   */
  const hand = certainHand(rival);
  const VALUE = ['city', 'settlement', 'devcard', 'road'];
  const near = VALUE.map((item) => threats.find((t) => t.item === item)).filter(
    (t) => t && t.missing <= 1,
  );
  const target = near[0] || next;

  let steal = null;
  if (target) {
    const need = toVector(COSTS[target.item]);
    let bestSlack = Infinity;
    for (let i = 0; i < RESOURCES.length; i += 1) {
      if (need[i] <= 0 || hand[i] <= 0) continue;
      const slack = hand[i] - need[i];
      if (slack < bestSlack || (slack === bestSlack && steal && hand[i] < hand[RESOURCES.indexOf(steal)])) {
        bestSlack = slack;
        steal = RESOURCES[i];
      }
    }
  }
  return { blocks, next: target, steal };
}

/**
 * Ana giriş.
 * @param {object} arg
 * @param {object} arg.report  Game.report() çıktısı
 * @param {string} arg.me      kendi adımız
 * @param {Map}    arg.income  ad -> gelir tablosu
 * @param {Map}    arg.ports   ad -> liman bilgisi
 * @returns {Array<{level:string, text:string, detail?:string}>}
 */
export function advise({ report, me, income = new Map(), ports = new Map() } = {}) {
  const out = [];
  if (!report || !report.players || !report.players.length) return out;

  const mine = report.players.find((p) => p.name === me);
  const rivals = report.players.filter((p) => p.name !== me);
  if (!mine) return out;

  const myHand = certainHand(mine);
  const myPorts = ports.get(me);
  const handSize = mine.totalMax;

  /* ---------------------------------------------------------- 7 riski */
  if (handSize >= 8) {
    out.push({
      level: 'tehdit',
      text: `Elinde ${handSize} kart var — 7 gelirse ${Math.floor(handSize / 2)} tanesini atarsın`,
      detail: `7 olasılığı %${Math.round(DICE_PROB[7] * 100)}. Harca ya da takas et.`,
    });
  }

  /* ------------------------------------------------- şimdi kurulabilir */
  const can = affordable(mine);
  if (can.length) {
    const label = can.map((i) => (i === 'devcard' ? 'gelişim kartı' : PIECE_LABEL[i])).join(', ');
    out.push({
      level: 'firsat',
      text: `Şimdi kurabilirsin: ${label}`,
      detail: can.includes('city')
        ? 'Şehir önceliklidir: üretimi ikiye katlar ve 7 riskini azaltır.'
        : undefined,
    });
  }

  /* ---------------------------------------------- bir takasla kurulabilir */
  if (!can.includes('city') || !can.includes('settlement')) {
    for (const item of ['city', 'settlement', 'road']) {
      if (can.includes(item)) continue;
      if ((mine.pieces || {})[item] === 0) continue;
      const plan = tradePlan(myHand, COSTS[item], myPorts);
      if (plan.ready || !plan.trades || !plan.trades.length) continue;
      if (plan.trades.length > 2) continue;
      const adim = plan.trades
        .map((t) => `${t.count} ${RES_LABEL[t.give]} -> 1 ${RES_LABEL[t.take]}`)
        .join(' ve ');
      out.push({
        level: 'firsat',
        text: `Takasla ${PIECE_LABEL[item]} kurabilirsin: ${adim}`,
      });
      break;
    }
  }

  /* ------------------------------------------------------- rakip tehdidi */
  for (const rival of rivals) {
    const threats = threatsFrom(rival).sort((a, b) => a.missing - b.missing);
    const ready = threats.filter((t) => t.missing === 0 && (rival.pieces || {})[t.item] !== 0);
    if (ready.length) {
      const label = ready
        .map((t) => (t.item === 'devcard' ? 'gelişim kartı' : PIECE_LABEL[t.item]))
        .join(', ');
      out.push({
        level: 'tehdit',
        text: `${rival.name} şu an kurabilir: ${label}`,
        detail: rival.unknown ? `${rival.unknown} kartının türü bilinmiyor, daha fazlası olabilir.` : undefined,
      });
    } else {
      const next = threats.find((t) => t.missing > 0);
      if (next && next.missing <= 2) {
        const eksik = RESOURCES.filter((_, i) => next.missVec[i] > 0)
          .map((r, idx) => `${next.missVec[RESOURCES.indexOf(r)]} ${RES_LABEL[r]}`)
          .join(' + ');
        out.push({
          level: 'bilgi',
          text: `${rival.name} ${PIECE_LABEL[next.item] || next.item} için ${eksik} uzakta`,
        });
      }
    }

    /* -------------------------------------------------------- haydut */
    // Hangi SAYIYI kapatacağımız gelir tablosunu ister (oyun ilerleyince
    // dolar); hangi KAYNAĞI çalacağımız yalnız rakibin elini ister, o
    // yüzden ikisi ayrı: tablo boşken de çalma önerisi verilebilmeli.
    const table = income.get(rival.name);
    const { blocks, steal } = robberAdvice(rival, table || null);
    if (blocks.length) {
      const b = blocks[0];
      out.push({
        level: 'firsat',
        text: `Haydut: ${b.roll} sayısını kapat — ${rival.name} orada ${b.cards} kart alıyor`,
        detail:
          `zar başına ${b.value.toFixed(2)} kart keser` +
          (blocks[1] ? ` · alternatif: ${blocks[1].roll} (${blocks[1].value.toFixed(2)})` : ''),
      });
    }
    if (steal) {
      out.push({
        level: 'bilgi',
        text: `Çalarsan ${RES_LABEL[steal]} çal — ${rival.name}'in bir sonraki yapısında lazım`,
      });
    }
  }

  /* ------------------------------------------------------- gelir dengesi */
  const myInc = expectedIncome(income.get(me));
  if (myInc.total > 0) {
    const rivalIncs = rivals
      .map((r) => ({ name: r.name, inc: expectedIncome(income.get(r.name)) }))
      .filter((x) => x.inc.total > 0);
    if (rivalIncs.length) {
      const best = rivalIncs.sort((a, b) => b.inc.total - a.inc.total)[0];
      const fark = myInc.total - best.inc.total;
      // En zayıf kaynağın: takas/liman ya da yeni köy buraya.
      const zayif = RESOURCES.reduce((a, b) => (myInc[a] <= myInc[b] ? a : b));
      out.push({
        level: 'bilgi',
        text:
          `Beklenen gelir: sen ${myInc.total.toFixed(2)} · ${best.name} ${best.inc.total.toFixed(2)}` +
          ` (${fark >= 0 ? '+' : ''}${fark.toFixed(2)})`,
        detail: `En zayıf kaynağın ${RES_LABEL[zayif]} (${myInc[zayif].toFixed(2)}/zar).`,
      });
    }
  }

  out.sort((a, b) => (LEVEL_RANK[b.level] || 0) - (LEVEL_RANK[a.level] || 0));
  return out;
}

/* ------------------------------------------------------------------------
 * Sadeleştirilmiş arayüz: tek bir "en iyi hamle" (gerekirse ikincisi) ve
 * en fazla BİR uyarı.
 *
 * Gerekçe: beş satırlık öneri listesi oyun sırasında okunmuyor. Oyuncunun
 * ihtiyacı "şimdi ne yapayım" ve "neyi kaçırıyorum" — ikisi de tek satır.
 * ---------------------------------------------------------------------- */

/** Yapıların kabaca değeri. Şehir en üstte: üretimi ikiye katlar + 1 ZP. */
const MOVE_SCORE = { city: 100, settlement: 90, devcard: 55, road: 25 };
/** Takasla kurmak aynı yapıyı daha pahalıya getirir; biraz ceza. */
const TRADE_PENALTY = 18;
/*
 * Haydut: 7 attığında bu bir SEÇİM değil, zorunlu hamle — turda inşadan
 * önce geliyor, o yüzden her şeyin üstünde. Şövalye elindeyken ise
 * isteğe bağlı: şehir/köy kurmanın önüne geçmemeli.
 */
const ROBBER_FORCED = 200;
const ROBBER_KNIGHT = 60;

const ITEM_LABEL = (item) => (item === 'devcard' ? 'Gelişim kartı' : PIECE_LABEL[item] || item);

/**
 * "Şehri nereye kurayım?" sorusuna tahtasız verilebilen en iyi cevap.
 *
 * Hangi köşede köyümüz olduğunu bilmiyoruz ama hangi SAYIDA ne ürettiğimizi
 * biliyoruz. Şehir, değdiği arazilerin üretimini ikiye katladığı için en
 * değerli sayıya değen köy yükseltilmeli. Oyuncu tahtada o sayıyı bulup
 * yanındaki kendi köyüne bakar.
 *
 * Sınır: bir köy üç araziye birden değebilir, bunu tahta olmadan
 * çözemiyoruz — o yüzden "en değerli sayı", "kesin şu köy" değil.
 */
function bestCitySpot(myIncome) {
  if (!myIncome) return null;
  const ranked = bestBlocks(myIncome, 2);
  if (!ranked.length) return null;
  const first = ranked[0];
  const alt = ranked[1];
  return (
    `${first.roll} sayısına değen köyünü yükselt (zar başına +${first.value.toFixed(2)} kart)` +
    (alt ? ` · ikinci seçenek ${alt.roll} (+${alt.value.toFixed(2)})` : '')
  );
}

/** Yapıyı NEREYE kuracağına dair, tahtasız verilebilen ipucu. */
function whereHint(item, myIncome) {
  if (item === 'city') return bestCitySpot(myIncome);
  if (item === 'settlement') {
    return 'Boş köşelerden 6/8 olanı seç; yoksa 5/9. Liman köşesi de değerli.';
  }
  if (item === 'road') {
    return 'Yolu, kurmak istediğin köşeye giden en kısa yönde uzat.';
  }
  return undefined;
}

/**
 * @returns {{moves: Array<{text:string, detail?:string, score:number}>,
 *            warning: {text:string, detail?:string}|null}}
 */
export function bestMoves({ report, me, income = new Map(), ports = new Map() } = {}) {
  const empty = { moves: [], warning: null };
  if (!report || !report.players || !report.players.length) return empty;

  const mine = report.players.find((p) => p.name === me);
  if (!mine) return empty;
  const rivals = report.players.filter((p) => p.name !== me);
  const myHand = certainHand(mine);
  const myPorts = ports.get(me);
  const pieces = mine.pieces || {};
  const moves = [];

  /* --- haydut: yalnız 7 attığımız anda ya da şövalyemiz varken anlamlı */
  const ev = report.lastEvent;
  const justRolledSeven = ev && ev.kind === 'roll' && ev.total === 7 && ev.player === me;
  if (justRolledSeven || mine.devCards > 0) {
    for (const rival of rivals) {
      const table = income.get(rival.name);
      const { blocks, steal } = robberAdvice(rival, table || null);
      if (!blocks.length && !steal) continue;
      const b = blocks[0];
      const parts = [];
      if (b) parts.push(`${b.roll} sayısını kapat`);
      if (steal) parts.push(`${RES_LABEL[steal]} çal`);
      moves.push({
        score: justRolledSeven ? ROBBER_FORCED : ROBBER_KNIGHT,
        text: `Haydut: ${parts.join(', ')}`,
        detail: b
          ? `${rival.name} ${b.roll}'de ${b.cards} kart alıyor (zar başına ${b.value.toFixed(2)})`
          : `${rival.name}'in bir sonraki yapısında lazım`,
      });
      break;
    }
  }

  /* --- doğrudan kurulabilenler */
  const myIncome = income.get(me);
  for (const item of affordable(mine)) {
    moves.push({
      score: MOVE_SCORE[item],
      text: `${ITEM_LABEL(item)} kur`,
      detail: whereHint(item, myIncome),
    });
  }

  /* --- tek takasla kurulabilenler */
  for (const item of ['city', 'settlement', 'devcard', 'road']) {
    if (moves.some((m) => m.text.startsWith(ITEM_LABEL(item)))) continue;
    if (item !== 'devcard' && pieces[item] === 0) continue;
    const plan = tradePlan(myHand, COSTS[item], myPorts);
    if (plan.ready || !plan.trades || !plan.trades.length || plan.trades.length > 2) continue;
    const adim = plan.trades
      .map((t) => `${t.count} ${RES_LABEL[t.give]} -> 1 ${RES_LABEL[t.take]}`)
      .join(' + ');
    moves.push({
      score: MOVE_SCORE[item] - TRADE_PENALTY * plan.trades.length,
      text: `${adim}, sonra ${ITEM_LABEL(item)} kur`,
      detail: whereHint(item, myIncome),
    });
  }

  moves.sort((a, b) => b.score - a.score);
  // İkinciyi ancak birinciye yakınsa göster; "yol kur" gibi zayıf bir
  // hamleyi ikinci diye yazmak dikkati asıl hamleden dağıtıyor.
  const top = moves.slice(0, 1);
  if (moves[1] && moves[1].score >= moves[0].score * 0.7) top.push(moves[1]);

  return { moves: top, warning: pickWarning({ mine, rivals, myHand, report }) };
}

/** En fazla bir uyarı: en ciddi olanı. */
function pickWarning({ mine, rivals, myHand, report }) {
  const hand = mine.totalMax;
  const ev = report.lastEvent;
  const sevenNow = ev && ev.kind === 'roll' && ev.total === 7;

  // 1) Şu anda 7 atıldı ve elin kalabalık: hangi kartları atacağın önemli.
  if (sevenNow && hand >= 8) {
    const at = [...RESOURCES]
      .map((res, i) => ({ res, n: myHand[i] }))
      .sort((a, b) => b.n - a.n)
      .filter((x) => x.n > 0)
      .slice(0, 2)
      .map((x) => RES_LABEL[x.res])
      .join(' / ');
    return {
      text: `7 geldi — ${Math.floor(hand / 2)} kart atacaksın`,
      detail: at ? `Fazlandan at: ${at}` : undefined,
    };
  }

  // 2) Rakip şehir/köy kurabilir durumda: en ağır tehdit.
  for (const rival of rivals) {
    const hand2 = certainHand(rival);
    for (const item of ['city', 'settlement']) {
      if ((rival.pieces || {})[item] === 0) continue;
      if (missingFor(hand2, COSTS[item]).total === 0) {
        return {
          text: `${rival.name} ${ITEM_LABEL(item).toLowerCase()} kurabilir`,
          detail: rival.unknown ? `${rival.unknown} kartı bilinmiyor, fazlası olabilir` : undefined,
        };
      }
    }
  }

  // 3) Elin kalabalık ama 7 henüz gelmedi.
  if (hand >= 8) {
    return {
      text: `Elinde ${hand} kart — 7 gelirse yarısı gider`,
      detail: `7 olasılığı %${Math.round(DICE_PROB[7] * 100)}`,
    };
  }

  return null;
}
