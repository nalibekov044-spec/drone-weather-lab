// 0.9.7: binary flight logs. ArduPilot DataFlash (.bin) and PX4 ULog (.ulg) are read in the browser; Betaflight
// logs are read as CSV exported from Blackbox Explorer through the existing CSV reader. Every reader returns the same
// rows: time in s from the start, battery voltage in V and current in A, plus motor RPM, ground speed and altitude
// where the log has them.
//
// The readers follow the published formats (ArduPilot "DataFlash log" message layout with FMT messages; PX4 "ULog file
// format"). They are checked on files built to those layouts and on the public sample logs of pymavlink and pyulog,
// against those two libraries. Logs from other firmware versions can have other message names, so the reader looks
// for the usual ones and says which it found.

const DATAFLASH_SIZES = {
  b: 1,
  B: 1,
  h: 2,
  H: 2,
  i: 4,
  I: 4,
  f: 4,
  d: 8,
  n: 4,
  N: 16,
  Z: 64,
  c: 2,
  C: 2,
  e: 4,
  E: 4,
  L: 4,
  M: 1,
  q: 8,
  Q: 8,
  a: 64,
  g: 2
};

// Half-precision float ('g', newer ArduPilot logs).
function half(bits) {
  const exponent = (bits >> 10) & 0x1f,
    fraction = bits & 0x3ff,
    sign = bits & 0x8000 ? -1 : 1;
  if (exponent === 0) return sign * fraction * 2 ** -24;
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

function readDataflashValue(view, offset, type) {
  switch (type) {
    case 'b':
      return view.getInt8(offset);
    case 'B':
    case 'M':
      return view.getUint8(offset);
    case 'h':
      return view.getInt16(offset, true);
    case 'H':
      return view.getUint16(offset, true);
    case 'i':
      return view.getInt32(offset, true);
    case 'I':
      return view.getUint32(offset, true);
    case 'f':
      return view.getFloat32(offset, true);
    case 'd':
      return view.getFloat64(offset, true);
    case 'c':
      return view.getInt16(offset, true) / 100;
    case 'C':
      return view.getUint16(offset, true) / 100;
    case 'e':
      return view.getInt32(offset, true) / 100;
    case 'E':
      return view.getUint32(offset, true) / 100;
    case 'L':
      return view.getInt32(offset, true) * 1e-7;
    case 'q':
      return Number(view.getBigInt64(offset, true));
    case 'Q':
      return Number(view.getBigUint64(offset, true));
    case 'g':
      return half(view.getUint16(offset, true));
    default:
      return null; // strings and arrays are not needed here
  }
}

const text = (bytes, start, length) => {
  let out = '';
  for (let i = 0; i < length; i++) {
    const c = bytes[start + i];
    if (!c) break;
    out += String.fromCharCode(c);
  }
  return out;
};

export function isDataflash(bytes) {
  return bytes.length > 3 && bytes[0] === 0xa3 && bytes[1] === 0x95;
}

export function isULog(bytes) {
  return bytes.length >= 7 && text(bytes, 0, 4) === 'ULog' && bytes[4] === 0x01 && bytes[5] === 0x12 && bytes[6] ===
    0x35;
}

// ArduPilot DataFlash: every message is 0xA3 0x95, a type byte and the fields of that type; FMT (type 128) messages
// describe the types. Messages of unknown types are skipped by searching for the next header.
export function parseDataflash(buffer) {
  const bytes = new Uint8Array(buffer),
    view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const formats = new Map();
  const wanted = {
    CURR: [],
    BAT: [],
    BATT: [],
    ESC: [],
    GPS: [],
    CTUN: []
  };
  let i = 0,
    skipped = 0;
  while (i + 3 <= bytes.length) {
    if (bytes[i] !== 0xa3 || bytes[i + 1] !== 0x95) {
      i++;
      skipped++;
      continue;
    }
    const type = bytes[i + 2];
    if (type === 0x80) {
      if (i + 89 > bytes.length) break;
      const own = bytes[i + 3],
        length = bytes[i + 4];
      const name = text(bytes, i + 5, 4),
        format = text(bytes, i + 9, 16),
        labels = text(bytes, i + 25, 64).split(',');
      formats.set(own, {
        name,
        length,
        format,
        labels
      });
      i += 89;
      continue;
    }
    const f = formats.get(type);
    if (!f || f.length < 3 || i + f.length > bytes.length) {
      i++;
      skipped++;
      continue;
    }
    // Own keys only: a message named like an Object method must not reach Object.prototype.
    const list = Object.prototype.hasOwnProperty.call(wanted, f.name) ? wanted[f.name] : null;
    if (list) {
      const record = {};
      let offset = i + 3;
      for (let k = 0; k < f.format.length; k++) {
        const c = f.format[k];
        const size = DATAFLASH_SIZES[c];
        if (!size) break;
        const label = f.labels[k];
        if (label) record[label] = readDataflashValue(view, offset, c);
        offset += size;
      }
      list.push(record);
    }
    i += f.length;
  }
  if (!formats.size) throw Error('log-format');
  // 0.9.7.5: very old logs (ArduCopter 3.2 and earlier) keep the battery in CURR, often in hundredths of a volt
  // and of an ampere; a pack above 100 V is not a drone pack, so such values are divided by 100.
  if (!wanted.BAT.length && !wanted.BATT.length && wanted.CURR.length) {
    const volts = wanted.CURR.map(r => r.Volt).filter(Number.isFinite).sort((a, b) => a - b);
    const centi = volts.length && volts[Math.floor(volts.length / 2)] > 100;
    wanted.BATT = wanted.CURR.map(r => ({
      ...r,
      Volt: centi ? r.Volt / 100 : r.Volt,
      Curr: centi ? r.Curr / 100 : r.Curr
    }));
    wanted.legacy = true;
  }
  const battery = wanted.BAT.length ? wanted.BAT.filter(r => !r.Inst) : wanted.BATT;
  if (battery.length < 3) throw Error('log-battery');
  // Older logs count time in milliseconds (TimeMS).
  const stamp = r => r.TimeUS ?? (r.TimeMS === undefined ? NaN : r.TimeMS * 1000);
  const t0 = stamp(battery[0]);
  const toSeconds = r => (stamp(r) - t0) / 1e6;
  const rows = battery.map(r => ({
    time: toSeconds(r),
    voltage: r.Volt,
    current: r.Curr
  })).filter(r => Number.isFinite(r.time) && Number.isFinite(r.voltage) && r.voltage > 0 && Number.isFinite(r.current));
  // A monitor that measures only the voltage writes 0 A all the time.
  if (rows.length >= 3 && rows.every(r => r.current === 0)) throw Error('log-current');
  const used = [wanted.legacy ? 'CURR' : battery === wanted.BATT ? 'BATT' : 'BAT'];
  if (attach(rows, wanted.ESC.map(r => ({
      time: toSeconds(r),
      instance: r.Instance,
      value: r.RPM
    })), 'rpm', true)) used.push('ESC');
  if (attach(rows, wanted.GPS.filter(r => !r.I).map(r => ({
      time: toSeconds(r),
      value: r.Spd
    })), 'speed')) used.push('GPS');
  if (attach(rows, wanted.CTUN.map(r => ({
      time: toSeconds(r),
      value: r.Alt
    })), 'altitude')) used.push('CTUN');
  return finish(rows, 'ArduPilot', used, skipped);
}

// PX4 ULog: a header, format definitions ('F'), subscriptions ('A') and data ('D'). Formats can nest other formats
// and arrays (esc_status holds esc_report[8]).
const ULOG_TYPES = {
  int8_t: 1,
  uint8_t: 1,
  int16_t: 2,
  uint16_t: 2,
  int32_t: 4,
  uint32_t: 4,
  int64_t: 8,
  uint64_t: 8,
  float: 4,
  double: 8,
  bool: 1,
  char: 1
};

function readULogValue(view, offset, type) {
  switch (type) {
    case 'int8_t':
      return view.getInt8(offset);
    case 'uint8_t':
    case 'bool':
    case 'char':
      return view.getUint8(offset);
    case 'int16_t':
      return view.getInt16(offset, true);
    case 'uint16_t':
      return view.getUint16(offset, true);
    case 'int32_t':
      return view.getInt32(offset, true);
    case 'uint32_t':
      return view.getUint32(offset, true);
    case 'int64_t':
      return Number(view.getBigInt64(offset, true));
    case 'uint64_t':
      return Number(view.getBigUint64(offset, true));
    case 'float':
      return view.getFloat32(offset, true);
    case 'double':
      return view.getFloat64(offset, true);
    default:
      return null;
  }
}

export function parseULog(buffer) {
  const bytes = new Uint8Array(buffer),
    view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!isULog(bytes) || bytes.length < 16) throw Error('log-format');
  const definitions = new Map(),
    layouts = new Map(),
    subscriptions = new Map();
  const wanted = {
    battery_status: [],
    esc_status: [],
    vehicle_local_position: []
  };
  // Field list of a format, with offsets; nested formats are laid out inline.
  const layout = (name, depth = 0) => {
    if (layouts.has(name)) return layouts.get(name);
    if (depth > 8 || !definitions.has(name)) throw Error('log-format');
    const fields = [];
    let size = 0;
    for (const part of definitions.get(name)) {
      const m = part.match(/^([\w]+)(?:\[(\d+)\])?\s+([\w]+)$/);
      if (!m) continue;
      const [, type, count, field] = m;
      const n = count ? Number(count) : 1;
      if (ULOG_TYPES[type]) {
        fields.push({
          field,
          type,
          count: n,
          offset: size
        });
        size += ULOG_TYPES[type] * n;
      } else {
        const inner = layout(type, depth + 1);
        fields.push({
          field,
          type,
          count: n,
          offset: size,
          inner
        });
        size += inner.size * n;
      }
    }
    // PX4 does not write the padding at the very end of a message, so a record may be shorter than the format. The
    // shortest valid record ends with the last real field (looking inside the last nested format too).
    const dataEnd = list => {
      for (let k = list.length - 1; k >= 0; k--) {
        const f = list[k];
        if (f.field.startsWith('_padding')) continue;
        return f.inner ? f.offset + (f.count - 1) * f.inner.size + f.inner.dataSize : f.offset + ULOG_TYPES[f.type] *
          f.count;
      }
      return 0;
    };
    const result = {
      fields,
      size,
      dataSize: dataEnd(fields)
    };
    layouts.set(name, result);
    return result;
  };
  const decode = (lay, base) => {
    const out = {};
    for (const f of lay.fields) {
      if (f.field.startsWith('_padding')) continue;
      if (f.inner) {
        out[f.field] = Array.from({
          length: f.count
        }, (_, k) => decode(f.inner, base + f.offset + k * f.inner.size));
      } else if (f.count === 1) out[f.field] = readULogValue(view, base + f.offset, f.type);
      else if (f.type !== 'char') out[f.field] = Array.from({
        length: f.count
      }, (_, k) => readULogValue(view, base + f.offset + k * ULOG_TYPES[f.type], f.type));
    }
    return out;
  };
  let i = 16;
  while (i + 3 <= bytes.length) {
    const size = view.getUint16(i, true),
      type = String.fromCharCode(bytes[i + 2]);
    const start = i + 3;
    if (start + size > bytes.length) break;
    if (type === 'F') {
      const definition = text(bytes, start, size);
      const colon = definition.indexOf(':');
      if (colon > 0) definitions.set(definition.slice(0, colon), definition.slice(colon + 1).split(';').map(s => s
        .trim()).filter(Boolean));
    } else if (type === 'A') {
      subscriptions.set(view.getUint16(start + 1, true), {
        multi: bytes[start],
        name: text(bytes, start + 3, size - 3)
      });
    } else if (type === 'D') {
      const sub = subscriptions.get(view.getUint16(start, true));
      const list = sub && !sub.multi && Object.prototype.hasOwnProperty.call(wanted, sub.name) ? wanted[sub.name] :
        null;
      if (list) {
        const lay = layout(sub.name);
        if (size - 2 >= lay.dataSize && size - 2 <= lay.size) list.push(decode(lay, start + 2));
      }
    }
    i = start + size;
  }
  const battery = wanted.battery_status;
  if (battery.length < 3) throw Error('log-battery');
  const t0 = battery[0].timestamp;
  const toSeconds = us => (us - t0) / 1e6;
  const all = battery.map(r => ({
    time: toSeconds(r.timestamp),
    voltage: r.voltage_v ?? r.voltage_filtered_v,
    current: r.current_a ?? r.current_filtered_a
  })).filter(r => Number.isFinite(r.time) && Number.isFinite(r.voltage) && r.voltage > 0 && Number.isFinite(r.current));
  // PX4 writes -1 A when the current is not measured (no sensor, or the simulator).
  const rows = all.filter(r => r.current >= 0);
  if (all.length >= 3 && rows.length < 3) throw Error('log-current');
  const used = ['battery_status'];
  if (attach(rows, wanted.esc_status.map(r => {
    const count = Math.max(1, Math.min(r.esc_count || r.esc?.length || 1, r.esc?.length || 0));
    const rpms = (r.esc || []).slice(0, count).map(e => Math.abs(e.esc_rpm)).filter(Number.isFinite);
    return {
      time: toSeconds(r.timestamp),
      value: rpms.length ? rpms.reduce((a, b) => a + b, 0) / rpms.length : NaN
    };
  }), 'rpm')) used.push('esc_status');
  const position = wanted.vehicle_local_position;
  const speed = attach(rows, position.map(r => ({
    time: toSeconds(r.timestamp),
    value: Math.hypot(r.vx, r.vy)
  })), 'speed');
  const height = attach(rows, position.map(r => ({
    time: toSeconds(r.timestamp),
    value: -r.z
  })), 'altitude');
  if (speed || height) used.push('vehicle_local_position');
  return finish(rows, 'PX4', used, 0);
}

// The nearest sample of another message within half a second goes into each battery row. ESC rows of several
// motors (instances) are averaged first.
function attach(rows, samples, key, perInstance = false) {
  let list = samples.filter(s => Number.isFinite(s.time) && Number.isFinite(s.value)).sort((a, b) => a.time - b.time);
  if (perInstance && list.length) {
    const merged = [];
    for (const s of list) {
      const last = merged.at(-1);
      if (last && s.time - last.time < 0.05) {
        last.sum += s.value;
        last.n++;
      } else merged.push({
        time: s.time,
        sum: s.value,
        n: 1
      });
    }
    list = merged.map(m => ({
      time: m.time,
      value: m.sum / m.n
    }));
  }
  // Each battery row takes the nearest sample within half a second. Returns how many rows got a value.
  if (!list.length) return 0;
  let j = 0,
    count = 0;
  for (const row of [...rows].sort((a, b) => a.time - b.time)) {
    while (j + 1 < list.length && Math.abs(list[j + 1].time - row.time) <= Math.abs(list[j].time - row.time)) j++;
    if (Math.abs(list[j].time - row.time) <= 0.5) {
      row[key] = list[j].value;
      count++;
    }
  }
  return count;
}

function finish(rows, source, messages, skipped) {
  rows.sort((a, b) => a.time - b.time);
  if (rows.length < 5) throw Error('log-battery');
  return {
    kind: 'log',
    source,
    messages,
    skippedBytes: skipped,
    rows
  };
}

export function parseBinaryLog(buffer) {
  const bytes = new Uint8Array(buffer);
  if (isULog(bytes)) return parseULog(buffer);
  if (isDataflash(bytes)) return parseDataflash(buffer);
  throw Error('log-format');
}
