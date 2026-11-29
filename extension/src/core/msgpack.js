/**
 * MessagePack çözücü (okuma tarafı).
 *
 * Colonist'in WebSocket trafiği ikili. İlk iş hangi formatta olduğunu
 * anlamak; MessagePack en yaygın aday olduğu için önce o deneniyor.
 * Tüm tampon tam olarak tüketilirse format doğru demektir — yarım kalan
 * ya da hata veren çözümler "bu format değil" sayılır.
 *
 * Yalnız çözme var, kodlama yok: trafiğe karışmıyoruz, sadece okuyoruz.
 */

const DEC = typeof TextDecoder === 'function' ? new TextDecoder('utf-8') : null;

function readStr(view, bytes, off, len) {
  const slice = bytes.subarray(off, off + len);
  if (DEC) return DEC.decode(slice);
  let s = '';
  for (const b of slice) s += String.fromCharCode(b);
  return s;
}

/**
 * @param {Uint8Array} bytes
 * @returns {{ok: true, value: *, consumed: number} | {ok: false, error: string}}
 */
export function decodeMsgpack(bytes) {
  if (!bytes || !bytes.length) return { ok: false, error: 'boş' };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 0;

  const need = (n) => {
    if (off + n > bytes.length) throw new Error(`tampon yetersiz (${off}+${n}>${bytes.length})`);
  };

  const read = () => {
    need(1);
    const b = view.getUint8(off);
    off += 1;

    if (b <= 0x7f) return b; // positive fixint
    if (b >= 0xe0) return b - 256; // negative fixint
    if (b >= 0x80 && b <= 0x8f) return readMap(b & 0x0f);
    if (b >= 0x90 && b <= 0x9f) return readArray(b & 0x0f);
    if (b >= 0xa0 && b <= 0xbf) return readString(b & 0x1f);

    switch (b) {
      case 0xc0:
        return null;
      case 0xc2:
        return false;
      case 0xc3:
        return true;
      case 0xc4:
        return readBin(readUint(1));
      case 0xc5:
        return readBin(readUint(2));
      case 0xc6:
        return readBin(readUint(4));
      case 0xc7:
        return readExt(readUint(1));
      case 0xc8:
        return readExt(readUint(2));
      case 0xc9:
        return readExt(readUint(4));
      case 0xca: {
        need(4);
        const v = view.getFloat32(off);
        off += 4;
        return v;
      }
      case 0xcb: {
        need(8);
        const v = view.getFloat64(off);
        off += 8;
        return v;
      }
      case 0xcc:
        return readUint(1);
      case 0xcd:
        return readUint(2);
      case 0xce:
        return readUint(4);
      case 0xcf: {
        need(8);
        const v = view.getBigUint64(off);
        off += 8;
        return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v;
      }
      case 0xd0: {
        need(1);
        const v = view.getInt8(off);
        off += 1;
        return v;
      }
      case 0xd1: {
        need(2);
        const v = view.getInt16(off);
        off += 2;
        return v;
      }
      case 0xd2: {
        need(4);
        const v = view.getInt32(off);
        off += 4;
        return v;
      }
      case 0xd3: {
        need(8);
        const v = view.getBigInt64(off);
        off += 8;
        return v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER)
          ? Number(v)
          : v;
      }
      case 0xd4:
        return readExtFixed(1);
      case 0xd5:
        return readExtFixed(2);
      case 0xd6:
        return readExtFixed(4);
      case 0xd7:
        return readExtFixed(8);
      case 0xd8:
        return readExtFixed(16);
      case 0xd9:
        return readString(readUint(1));
      case 0xda:
        return readString(readUint(2));
      case 0xdb:
        return readString(readUint(4));
      case 0xdc:
        return readArray(readUint(2));
      case 0xdd:
        return readArray(readUint(4));
      case 0xde:
        return readMap(readUint(2));
      case 0xdf:
        return readMap(readUint(4));
      default:
        throw new Error(`bilinmeyen etiket 0x${b.toString(16)}`);
    }
  };

  function readUint(n) {
    need(n);
    let v = 0;
    if (n === 1) v = view.getUint8(off);
    else if (n === 2) v = view.getUint16(off);
    else v = view.getUint32(off);
    off += n;
    return v;
  }
  function readString(len) {
    need(len);
    const s = readStr(view, bytes, off, len);
    off += len;
    return s;
  }
  function readBin(len) {
    need(len);
    const b = bytes.subarray(off, off + len);
    off += len;
    return { __bin: b.length, hex: toHex(b, 32) };
  }
  function readExt(len) {
    need(len + 1);
    const type = view.getInt8(off);
    off += 1;
    const b = bytes.subarray(off, off + len);
    off += len;
    return { __ext: type, hex: toHex(b, 32) };
  }
  function readExtFixed(len) {
    return readExt(len);
  }
  function readArray(len) {
    const out = [];
    for (let i = 0; i < len; i += 1) out.push(read());
    return out;
  }
  function readMap(len) {
    const out = {};
    for (let i = 0; i < len; i += 1) {
      const k = read();
      out[typeof k === 'object' ? JSON.stringify(k) : String(k)] = read();
    }
    return out;
  }

  try {
    const value = read();
    // Tampon tam tüketilmediyse format tutmamış demektir.
    if (off !== bytes.length) {
      return { ok: false, error: `artık bayt var (${off}/${bytes.length})` };
    }
    return { ok: true, value, consumed: off };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/** Baytları hex dizgisine çevir (okunur döküm için). */
export function toHex(bytes, limit = Infinity) {
  const n = Math.min(bytes.length, limit);
  let out = '';
  for (let i = 0; i < n; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  if (bytes.length > n) out += `…(+${bytes.length - n} bayt)`;
  return out;
}

/** Hex dizgisini baytlara çevir (kancadan gelen döküm için). */
export function fromHex(hex) {
  const clean = String(hex).replace(/[^0-9a-f]/gi, '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}

/**
 * Baytlarda okunabilir metin parçaları. Format çözülemese bile alan
 * adları ("hexes", "tileType"...) genelde düz metin durur ve protokolü
 * tanımaya yeter.
 */
export function printableStrings(bytes, min = 4, limit = 60) {
  const out = [];
  let cur = '';
  for (const b of bytes) {
    if (b >= 0x20 && b <= 0x7e) {
      cur += String.fromCharCode(b);
    } else {
      if (cur.length >= min) out.push(cur);
      cur = '';
    }
    if (out.length >= limit) break;
  }
  if (cur.length >= min && out.length < limit) out.push(cur);
  return out;
}
