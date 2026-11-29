/**
 * Canlı panel. Oyunun üstünde sabit duran, sürüklenebilir bir tablo.
 */

import { bestMoves } from '../core/advisor.js';
import {
  RESOURCES,
  RES_LABEL,
  RES_COLOR,
  DEFAULT_CARD_ICONS,
  DEFAULT_BUILDING_ICONS,
  PIECE_SUPPLY,
  PIECE_LABEL,
  PIECE_SHORT,
  PIECE_COLOR,
} from '../core/resources.js';

const STORAGE_KEY = 'colonist-tracker-ui';

const PIECES = ['road', 'settlement', 'city'];

const SIZES = ['s', 'm', 'l'];
const SIZE_LABEL = { s: 'küçük', m: 'normal', l: 'büyük' };

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function loadUiState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

function saveUiState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* yok say */
  }
}

export class Overlay {
  constructor({ onReset, onCopyDebug, onPickMe, onDumpFullLog, onDumpBoard } = {}) {
    this.onReset = onReset || (() => {});
    this.onCopyDebug = onCopyDebug || (() => {});
    this.onPickMe = onPickMe || (() => {});
    this.onDumpFullLog = onDumpFullLog || (() => {});
    this.onDumpBoard = onDumpBoard || (() => {});
    this.ui = loadUiState();
    this.showRolls = this.ui.showRolls ?? true;
    this.showTips = this.ui.showTips ?? true;
    this.size = SIZES.includes(this.ui.size) ? this.ui.size : 'm';
    this.root = null;
    this.me = null;
    this.icons = {};
    this.panelRows = [];
  }

  /** Oyunun kendi oyuncu panelinden okunan sayılar (bağımsız doğrulama). */
  setPanelRows(rows) {
    this.panelRows = Array.isArray(rows) ? rows : [];
  }

  _panelFor(name) {
    return this.panelRows.find((r) => r.name === name) || null;
  }

  /** Log'da görülen gerçek kart görsellerini kullan (hash'ler sürümle değişiyor). */
  setIcons(icons) {
    let changed = false;
    for (const [key, url] of Object.entries(icons)) {
      if (url && this.icons[key] !== url) {
        this.icons[key] = url;
        changed = true;
      }
    }
    return changed;
  }

  mount() {
    if (this.root) return;
    const root = el('div', 'ct-root');
    root.id = 'colonist-tracker';

    // --- başlık
    const header = el('div', 'ct-header');
    const title = el('div', 'ct-title', 'Kaynak Takibi');
    const status = el('span', 'ct-status');
    title.appendChild(status);

    const actions = el('div', 'ct-actions');
    const rollsBtn = el('button', 'ct-btn', '🎲');
    rollsBtn.title = 'Zar istatistiğini göster/gizle';
    rollsBtn.onclick = () => {
      this.showRolls = !this.showRolls;
      this.ui.showRolls = this.showRolls;
      saveUiState(this.ui);
      this.rollsBox.style.display = this.showRolls ? '' : 'none';
    };
    const resetBtn = el('button', 'ct-btn', '⟲');
    resetBtn.title = 'Sayacı sıfırla ve log’u baştan oku';
    resetBtn.onclick = () => this.onReset();
    const debugBtn = el('button', 'ct-btn', '⧉');
    debugBtn.title = 'Tanınmayan log satırlarını panoya kopyala';
    debugBtn.onclick = () => this.onCopyDebug();
    const sizeBtn = el('button', 'ct-btn', '⤢');
    sizeBtn.onclick = () => this.cycleSize();
    this.sizeBtn = sizeBtn;

    const minBtn = el('button', 'ct-btn', '–');
    minBtn.title = 'Küçült';
    minBtn.onclick = () => this.toggleCollapse();

    const fullLogBtn = el('button', 'ct-btn', '≡');
    fullLogBtn.title =
      'Tüm log kaydını al: dosyaya yaz + panoya kopyala\n' +
      '(log kutusunu baştan sona kaydırır; birkaç saniye sürer)';
    fullLogBtn.onclick = () => {
      if (fullLogBtn.disabled) return;
      fullLogBtn.disabled = true;
      fullLogBtn.classList.add('ct-btn-on');
      // Sonucu işleyen taraf kendi bilgi mesajını veriyor; burada yalnız
      // düğmeyi serbest bırakıyoruz, hata olursa onu gösteriyoruz.
      const done = () => {
        fullLogBtn.disabled = false;
        fullLogBtn.classList.remove('ct-btn-on');
      };
      Promise.resolve(this.onDumpFullLog()).then(done, (err) => {
        done();
        this.flash(`hata: ${(err && err.message) || err}`);
      });
    };

    const tipsBtn = el('button', 'ct-btn', '💡');
    tipsBtn.title = 'Hamle önerilerini göster/gizle';
    tipsBtn.onclick = () => {
      this.showTips = !this.showTips;
      this.ui.showTips = this.showTips;
      this.saveUi();
      this.tipsBox.style.display = this.showTips ? '' : 'none';
      tipsBtn.classList.toggle('ct-btn-on', this.showTips);
      if (this.lastReport) this.render(this.lastReport);
    };
    tipsBtn.classList.toggle('ct-btn-on', this.showTips);

    const boardBtn = el('button', 'ct-btn', '⬡');
    boardBtn.title = 'Tahtanın işaretlemesini dök (geliştirme için)';
    boardBtn.onclick = () => {
      boardBtn.classList.add('ct-btn-on');
      Promise.resolve(this.onDumpBoard()).then(
        () => boardBtn.classList.remove('ct-btn-on'),
        (err) => {
          boardBtn.classList.remove('ct-btn-on');
          this.flash(`hata: ${(err && err.message) || err}`);
        },
      );
    };

    actions.append(tipsBtn, boardBtn, rollsBtn, sizeBtn, resetBtn, debugBtn, fullLogBtn, minBtn);
    header.append(title, actions);

    // --- gövde
    const body = el('div', 'ct-body');
    this.table = el('table', 'ct-table');
    body.appendChild(this.table);

    this.tipsBox = el('div', 'ct-tips');
    this.tipsBox.style.display = this.showTips ? '' : 'none';
    body.appendChild(this.tipsBox);

    this.warn = el('div', 'ct-warn');
    this.warn.style.display = 'none';
    body.appendChild(this.warn);

    this.rollsBox = el('div', 'ct-rolls');
    this.rollsBox.style.display = this.showRolls ? '' : 'none';
    body.appendChild(this.rollsBox);

    this.footer = el('div', 'ct-footer');
    body.appendChild(this.footer);

    root.append(header, body);
    document.body.appendChild(root);

    this.root = root;
    this.statusEl = status;
    this.bodyEl = body;

    if (this.ui.left !== undefined && this.ui.top !== undefined) {
      root.style.left = this.ui.left + 'px';
      root.style.top = this.ui.top + 'px';
      root.style.right = 'auto';
    }
    this._applySize();
    if (this.ui.collapsed) this.toggleCollapse(true);

    this._makeDraggable(header);
  }

  /** Panel boyutu: küçük / normal / büyük. Ölçüler CSS'te --ct-scale ile türetilir. */
  cycleSize() {
    this.size = SIZES[(SIZES.indexOf(this.size) + 1) % SIZES.length];
    this.ui.size = this.size;
    saveUiState(this.ui);
    this._applySize();
    if (this.lastReport) this.render(this.lastReport); // çubuk yükseklikleri JS'ten
  }

  /** Geçerli ölçek katsayısı (CSS'teki --ct-scale). */
  _scale() {
    if (!this.root || typeof getComputedStyle !== 'function') return 1;
    const raw = getComputedStyle(this.root).getPropertyValue('--ct-scale');
    const n = parseFloat(raw);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  _applySize() {
    if (!this.root) return;
    for (const s of SIZES) this.root.classList.toggle(`ct-size-${s}`, s === this.size);
    if (this.sizeBtn) {
      this.sizeBtn.title = `Panel boyutu: ${SIZE_LABEL[this.size]} (tıkla: sıradaki)`;
    }
  }

  /** Uyarı satırında birkaç saniyelik bilgi mesajı. */
  flash(text, ms = 4000) {
    if (!this.warn) return;
    this.warn.textContent = text;
    this.warn.style.display = '';
    clearTimeout(this._flashTimer);
    this._flashTimer = setTimeout(() => {
      if (this.lastReport) this.render(this.lastReport);
    }, ms);
  }

  toggleCollapse(force) {
    const collapsed = force !== undefined ? force : !this.root.classList.contains('ct-collapsed');
    this.root.classList.toggle('ct-collapsed', collapsed);
    this.ui.collapsed = collapsed;
    saveUiState(this.ui);
  }

  _makeDraggable(handle) {
    let startX = 0;
    let startY = 0;
    let originLeft = 0;
    let originTop = 0;
    let dragging = false;

    const onMove = (e) => {
      if (!dragging) return;
      const left = Math.max(0, originLeft + e.clientX - startX);
      const top = Math.max(0, originTop + e.clientY - startY);
      this.root.style.left = left + 'px';
      this.root.style.top = top + 'px';
      this.root.style.right = 'auto';
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      this.ui.left = parseInt(this.root.style.left, 10);
      this.ui.top = parseInt(this.root.style.top, 10);
      saveUiState(this.ui);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };

    handle.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      const rect = this.root.getBoundingClientRect();
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      originLeft = rect.left;
      originTop = rect.top;
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      e.preventDefault();
    });
  }

  setStatus(state) {
    this.status = state;
    if (!this.statusEl) return;
    const map = {
      connected: ['#48c774', 'Log’a bağlandı'],
      waiting: ['#ffb020', 'Oyun log’u bekleniyor'],
      error: ['#ff5c5c', 'Hata'],
    };
    const [color, tip] = map[state] || map.waiting;
    this.statusEl.style.background = color;
    this.statusEl.title = tip;
  }

  /**
   * @param {string|null} name  çözülen kendi adımız
   * @param {boolean} ambiguous birden fazla insan oyuncu var, seçim gerekiyor
   */
  setMe(name, ambiguous = false) {
    this.me = name;
    this.ambiguous = ambiguous;
  }

  /** report(): Game#report() çıktısı */
  render(report) {
    if (!this.root) return;
    this.lastReport = report;
    this._renderTable(report);
    this._renderTips(report);
    this._renderRolls(report);

    const problems = [];
    if (this.mismatches) {
      problems.push(`${this.mismatches} sayı oyun paneliyle uyuşmuyor`);
    }
    if (report.corrections) {
      problems.push(`${report.corrections} sayı oyun panelinden düzeltildi`);
    }
    if (report.unresolvedYou) {
      problems.push(`${report.unresolvedYou} "sen" satırı işlenemedi — kendi adına tıkla`);
    }
    if (report.missed) problems.push(`${report.missed} satır okunamadı (sayım eksik olabilir)`);
    if (report.desyncs) problems.push(`${report.desyncs} log satırı hesapla çelişti`);
    if (report.pruned) {
      problems.push('olasılık ağacı kırpıldı — alt/üst sınırlar kesin değil');
    }
    if (report.unknownCount) problems.push(`${report.unknownCount} satır tanınmadı`);
    this.warn.textContent = problems.length ? '⚠ ' + problems.join(' · ') : '';
    this.warn.style.display = problems.length ? '' : 'none';

    const certainty = report.worlds === 1 ? 'kesin' : `${report.worlds} olası dağılım`;
    const setup = report.setupPhase ? ' · kurulum' : '';
    this.footer.textContent = `${certainty}${setup}`;

    // Birden fazla insan oyuncu varsa "you" satırları için seçim gerekir.
    if (!this.me && this.ambiguous && report.players.length) {
      this.footer.textContent += ' · ';
      const pick = el('span', 'ct-hint', 'kendini seç ↑');
      pick.title = 'Log seninle ilgili satırları "you" diye yazar.\nKendi adına tıklayarak eşle.';
      this.footer.appendChild(pick);
    }
  }

  /**
   * Başlık hücresi: oyunun kendi kart görseli.
   * Görsel yoksa ya da yüklenemezse renkli harf rozetine düşer.
   */
  _resourceIcon(res) {
    const src = this.icons[res] || DEFAULT_CARD_ICONS[res];
    const chip = () => {
      const node = el('span', 'ct-chip', RES_LABEL[res][0]);
      node.style.background = RES_COLOR[res];
      node.title = RES_LABEL[res];
      return node;
    };
    if (!src) return chip();

    const img = el('img', 'ct-icon');
    img.src = src;
    img.alt = RES_LABEL[res];
    img.title = RES_LABEL[res];
    img.addEventListener('error', () => {
      const parent = img.parentNode;
      if (parent) parent.replaceChild(chip(), img);
    });
    return img;
  }

  /**
   * Yapı başlığı: log'da görülen oyun görseli (road_black vb.), yoksa harf rozeti.
   * Görseller oyuncu rengine göre değiştiği için ilk görülen kullanılır.
   */
  _buildingIcon(item) {
    const src = this.icons[item] || DEFAULT_BUILDING_ICONS[item];
    const chip = () => {
      const node = el('span', 'ct-chip', PIECE_SHORT[item]);
      node.style.background = PIECE_COLOR[item];
      node.title = PIECE_LABEL[item];
      return node;
    };
    if (!src) return chip();
    const img = el('img', 'ct-icon');
    img.src = src;
    img.alt = PIECE_LABEL[item];
    img.title = PIECE_LABEL[item];
    img.addEventListener('error', () => {
      const parent = img.parentNode;
      if (parent) parent.replaceChild(chip(), img);
    });
    return img;
  }

  _renderTable(report) {
    const table = this.table;
    table.textContent = '';

    const head = el('tr', 'ct-row ct-head');
    head.appendChild(el('th', 'ct-th ct-name', ''));
    RESOURCES.forEach((res) => {
      const th = el('th', 'ct-th');
      th.appendChild(this._resourceIcon(res));
      head.appendChild(th);
    });

    const unknownTh = el('th', 'ct-th');
    if (this.icons.unknown) {
      const img = el('img', 'ct-icon');
      img.src = this.icons.unknown;
      img.alt = 'Bilinmeyen';
      unknownTh.appendChild(img);
    } else {
      unknownTh.textContent = '?';
    }
    unknownTh.title = 'Türü bilinmeyen kartlar (çalınanlar)';
    unknownTh.classList.add('ct-unknown');
    head.appendChild(unknownTh);

    PIECES.forEach((item, i) => {
      // İlk yapı sütunu kart sütunlarından ince bir çizgi ve boşlukla ayrılır.
      const th = el('th', `ct-th ct-piece-th${i === 0 ? ' ct-piece-first' : ''}`);
      th.appendChild(this._buildingIcon(item));
      th.title = `${PIECE_LABEL[item]}: kalan taş (başlangıç ${PIECE_SUPPLY[item]})`;
      head.appendChild(th);
    });

    table.appendChild(head);

    this.mismatches = 0;

    if (!report.players.length) {
      const tr = el('tr', 'ct-row');
      const td = el('td', 'ct-td ct-empty');
      td.colSpan = 10;
      td.textContent =
        this.status === 'connected'
          ? 'Log’a bağlandı, ilk hamle bekleniyor…'
          : 'Oyun log’u bulunamadı — bir oyuna gir, sonra ⟲’ye bas';
      tr.appendChild(td);
      table.appendChild(tr);
      return;
    }

    let mismatches = 0;
    report.players.forEach((player) => {
      const tr = el('tr', 'ct-row');
      const name = el('td', 'ct-td ct-name', player.name);
      if (player.name === this.me) name.classList.add('ct-me');
      // Σ ve GK sütunları kaldırıldı; sayılar burada erişilebilir kalsın.
      name.title =
        `${player.name}\n` +
        `toplam kart: ${player.totalMax} (${player.known} kesin + ${player.unknown} bilinmeyen)\n` +
        `gelişim kartı: ${player.devCards}\n` +
        '(tıkla: "ben buyum" olarak işaretle)';
      name.addEventListener('click', () => this.onPickMe(player.name));
      tr.appendChild(name);

      player.res.forEach((cell) => {
        // Garanti alt sınır gösterilir; fazlası "?" sütununda toplanır.
        const td = el('td', 'ct-td', String(cell.min));
        if (cell.min === 0) td.classList.add('ct-zero');
        if (!cell.certain) td.classList.add('ct-maybe');
        td.title = cell.certain
          ? `${RES_LABEL[cell.res]}: kesin ${cell.min}`
          : `${RES_LABEL[cell.res]}: kesin ${cell.min}, en fazla ${cell.max}\n` +
            `beklenen ${cell.mean.toFixed(2)} · en az 1 bulundurma %${Math.round(cell.p * 100)}`;
        tr.appendChild(td);
      });

      const unknown = el('td', 'ct-td ct-unknown', String(player.unknown));
      if (!player.unknown) unknown.classList.add('ct-zero');
      unknown.title = player.unknown
        ? `${player.unknown} kartın türü bilinmiyor (çalınan kartlar).\n` +
          'Rakip harcama yaptıkça bu sayı kendiliğinden çözülür.'
        : 'Kimliği bilinmeyen kart yok — tüm el kesin.';
      tr.appendChild(unknown);

      // Toplam ve gelişim kartı sütunları gösterilmiyor ama panelle
      // KARŞILAŞTIRMA sürüyor: tutmayan sayı üstteki uyarı satırında çıkar.
      const truth = this._panelFor(player.name);
      if (truth && typeof truth.cards === 'number' && truth.cards !== player.totalMax) {
        mismatches += 1;
      }
      if (truth && typeof truth.devCards === 'number' && truth.devCards !== player.devCards) {
        mismatches += 1;
      }

      const left = player.pieces || PIECE_SUPPLY;
      PIECES.forEach((item, i) => {
        const n = left[item] ?? PIECE_SUPPLY[item];
        const td = el('td', `ct-td ct-piece${i === 0 ? ' ct-piece-first' : ''}`, String(n));
        if (!n) td.classList.add('ct-piece-out');
        else if (n <= 2) td.classList.add('ct-piece-low');
        td.title =
          `${PIECE_LABEL[item]}: ${n} taş kaldı (başlangıç ${PIECE_SUPPLY[item]})` +
          (item === 'settlement' ? '\nŞehir kurulunca köy taşı geri döner.' : '');
        tr.appendChild(td);
      });

      table.appendChild(tr);
    });

    this.mismatches = mismatches;
  }

  /**
   * Hamle önerileri. Motor saf fonksiyon (core/advisor.js); burada yalnız
   * ilk birkaçı gösterilir — panelin yarısını öneri kaplarsa kimse okumaz.
   */
  _renderTips(report) {
    const box = this.tipsBox;
    box.textContent = '';
    if (!this.showTips) return;

    let result = { moves: [], warning: null };
    try {
      result = bestMoves({
        report,
        me: this.me,
        income: report.income || new Map(),
        ports: report.ports || new Map(),
      });
    } catch (err) {
      console.warn('[colonist-tracker] öneri motoru hata verdi', err);
      return;
    }

    const { moves, warning } = result;
    if (!moves.length && !warning) {
      box.appendChild(el('div', 'ct-tip ct-tip-bilgi', 'Şimdilik yapılacak bir şey yok.'));
      return;
    }

    moves.forEach((m, i) => {
      const row = el('div', `ct-tip ct-tip-firsat${i ? ' ct-tip-alt' : ''}`);
      row.appendChild(el('span', 'ct-tip-text', `${i ? '2.' : '➤'} ${m.text}`));
      if (m.detail) row.appendChild(el('span', 'ct-tip-detail', m.detail));
      box.appendChild(row);
    });

    if (warning) {
      const row = el('div', 'ct-tip ct-tip-tehdit');
      row.appendChild(el('span', 'ct-tip-text', `⚠ ${warning.text}`));
      if (warning.detail) row.appendChild(el('span', 'ct-tip-detail', warning.detail));
      box.appendChild(row);
    }
  }

  _renderRolls(report) {
    const box = this.rollsBox;
    box.textContent = '';
    if (!report.rollCount) {
      box.appendChild(el('div', 'ct-rolls-empty', 'Henüz zar atılmadı'));
      return;
    }
    const max = Math.max(...report.rolls.slice(2, 13));
    // Çubuk yüksekliği JS'ten geliyor; panel ölçeğiyle birlikte büyümesi için
    // CSS değişkeni okunur (kutu yüksekliği de aynı katsayıyla ölçekleniyor).
    const scale = this._scale();
    const bars = el('div', 'ct-bars');
    for (let n = 2; n <= 12; n++) {
      const count = report.rolls[n];
      const col = el('div', 'ct-bar-col');
      const bar = el('div', 'ct-bar');
      bar.style.height = `${max ? (count / max) * 34 * scale : 0}px`;
      // İpucunda kim kaç kez attığı da yazsın.
      const byPlayer = [];
      if (report.rollsByPlayer) {
        for (const [name, arr] of report.rollsByPlayer) {
          if (arr[n]) byPlayer.push(`${name}: ${arr[n]}`);
        }
      }
      bar.title = `${n} geldi: ${count} kez` + (byPlayer.length ? `\n${byPlayer.join('\n')}` : '');
      const countLabel = el('div', 'ct-bar-count', String(count));
      if (!count) countLabel.classList.add('ct-zero');
      col.append(countLabel, bar, el('div', 'ct-bar-label', String(n)));
      bars.appendChild(col);
    }
    box.appendChild(bars);
    box.appendChild(el('div', 'ct-rolls-meta', `${report.rollCount} zar`));
    this._renderDiceTable(box, report);
  }

  /**
   * Kim hangi zarı attı tablosu.
   *
   * Oyunun kendi istatistiklerinde bu kırılım yok — yalnız toplam dağılım var.
   * Grafiğin altında kalıcı tablo olarak duruyor; ipucuna gizlemek yerine
   * doğrudan görünsün diye.
   */
  _renderDiceTable(box, report) {
    const byPlayer = report.rollsByPlayer;
    if (!byPlayer || !byPlayer.size) return;

    const table = el('table', 'ct-dice-table');

    const head = el('tr');
    head.appendChild(el('th', '', ''));
    for (let n = 2; n <= 12; n += 1) {
      const th = el('th', n === 7 ? 'ct-dice-7' : '', String(n));
      head.appendChild(th);
    }
    head.appendChild(el('th', 'ct-dice-total', 'Σ'));
    table.appendChild(head);

    for (const [name, arr] of byPlayer) {
      const tr = el('tr');
      const nameCell = el('td', 'ct-dice-name', name);
      if (name === this.me) nameCell.classList.add('ct-me');
      nameCell.title = name;
      tr.appendChild(nameCell);

      let total = 0;
      for (let n = 2; n <= 12; n += 1) {
        const c = arr[n];
        total += c;
        const td = el('td', n === 7 ? 'ct-dice-7' : '', String(c));
        if (!c) td.classList.add('ct-zero');
        td.title = `${name} · ${n}: ${c} kez`;
        tr.appendChild(td);
      }
      const totalCell = el('td', 'ct-dice-total', String(total));
      totalCell.title = `${name} toplam ${total} zar attı`;
      tr.appendChild(totalCell);
      table.appendChild(tr);
    }

    box.appendChild(table);
  }
}
