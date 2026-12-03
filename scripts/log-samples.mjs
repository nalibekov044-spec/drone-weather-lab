// 0.9.7: small synthetic flight logs in the ArduPilot DataFlash and PX4 ULog layouts, for the checks and for trying
// the log reader. They follow the published formats; they are not recordings of a real flight.
export function flightProfile(seconds = 120, cells = 6) {
  const rows = [];
  for (let t = 0; t <= seconds; t += 0.5) {
    const current = t < 5 ? 0.4 : 18 + 4 * Math.sin(t / 7) + (t > 60 && t < 70 ? 12 : 0);
    const voltage = cells * (4.15 - 0.0022 * t) - current * 0.03;
    rows.push({ time: t, voltage, current, rpm: t < 5 ? 0 : 4200 + 30 * current, speed: t < 5 ? 0 : 6 + Math.sin(t / 9), altitude: t < 5 ? 0 : Math.min(30, (t - 5) * 2) });
  }
  return rows;
}

const ascii = (s, length) => { const out = new Uint8Array(length); for (let i = 0; i < Math.min(length, s.length); i++) out[i] = s.charCodeAt(i); return out; };

// Half-precision float bits for the 'g' field type (normal numbers are enough here).
const toHalf = v => {
  if (v === 0) return 0;
  const sign = v < 0 ? 0x8000 : 0, a = Math.abs(v);
  let e = Math.floor(Math.log2(a)), f = Math.round((a / 2 ** e - 1) * 1024);
  if (f === 1024) { e++; f = 0; }
  return sign | ((e + 15) << 10) | f;
};

// old: the layout of older firmware (time in milliseconds, no battery instance) plus a half-precision speed.
export function dataflashLog(rows, { old = false, legacy = false } = {}) {
  const parts = [];
  const fmt = (type, name, format, labels) => {
    const sizes = { Q: 8, B: 1, f: 4, i: 4, I: 4, g: 2, h: 2 };
    const length = 3 + [...format].reduce((s, c) => s + sizes[c], 0);
    const m = new Uint8Array(89);
    m.set([0xa3, 0x95, 0x80, type, length]);
    m.set(ascii(name, 4), 5); m.set(ascii(format, 16), 9); m.set(ascii(labels, 64), 25);
    parts.push(m);
  };
  const msg = (type, format, values) => {
    const sizes = { Q: 8, B: 1, f: 4, i: 4, I: 4, g: 2, h: 2 };
    const payload = [...format].reduce((s, c) => s + sizes[c], 0);
    const buf = new ArrayBuffer(3 + payload), view = new DataView(buf);
    view.setUint8(0, 0xa3); view.setUint8(1, 0x95); view.setUint8(2, type);
    let o = 3;
    [...format].forEach((c, k) => {
      const v = values[k];
      if (c === 'Q') view.setBigUint64(o, BigInt(Math.round(v)), true);
      else if (c === 'B') view.setUint8(o, v);
      else if (c === 'f') view.setFloat32(o, v, true);
      else if (c === 'i') view.setInt32(o, Math.round(v), true);
      else if (c === 'I') view.setUint32(o, Math.round(v), true);
      else if (c === 'g') view.setUint16(o, toHalf(v), true);
      else if (c === 'h') view.setInt16(o, Math.round(v), true);
      o += sizes[c];
    });
    parts.push(new Uint8Array(buf));
  };
  if (legacy) fmt(15, 'CURR', 'Ihh', 'TimeMS,Volt,Curr');
  else fmt(10, 'BAT', old ? 'Iff' : 'QBff', old ? 'TimeMS,Volt,Curr' : 'TimeUS,Inst,Volt,Curr');
  fmt(11, 'ESC', 'QBi', 'TimeUS,Instance,RPM');
  fmt(12, 'GPS', old ? 'QBg' : 'QBf', 'TimeUS,I,Spd');
  fmt(13, 'CTUN', 'Qf', 'TimeUS,Alt');
  fmt(14, 'MSG', 'Qf', 'TimeUS,Junk');
  const start = 7_000_000;
  for (const r of rows) {
    const us = start + r.time * 1e6;
    if (legacy) msg(15, 'Ihh', [us / 1000, r.voltage * 100, r.current * 100]);
    else if (old) msg(10, 'Iff', [us / 1000, r.voltage, r.current]);
    else {
      msg(10, 'QBff', [us, 0, r.voltage, r.current]);
      msg(10, 'QBff', [us, 1, 99, 99]); // a second battery monitor, ignored
    }
    for (let e = 0; e < 4; e++) msg(11, 'QBi', [us + 1000, e, r.rpm + (e - 1.5) * 10]);
    msg(12, old ? 'QBg' : 'QBf', [us + 2000, 0, r.speed]);
    msg(13, 'Qf', [us + 3000, r.altitude]);
    msg(14, 'Qf', [us, 1]);
  }
  parts.splice(8, 0, new Uint8Array([0x00, 0x11, 0xa3])); // a few bytes of garbage between messages
  return concat(parts);
}

export function ulogFile(rows) {
  const parts = [];
  const header = new Uint8Array(16);
  header.set([0x55, 0x4c, 0x6f, 0x67, 0x01, 0x12, 0x35, 0x01]);
  parts.push(header);
  const message = (type, payload) => {
    const m = new Uint8Array(3 + payload.length);
    new DataView(m.buffer).setUint16(0, payload.length, true);
    m[2] = type.charCodeAt(0);
    m.set(payload, 3);
    parts.push(m);
  };
  const str = s => Uint8Array.from([...s].map(c => c.charCodeAt(0)));
  message('I', Uint8Array.from([...str('\x0bchar[3] ver'), ...str('1.0')]));
  message('F', str('battery_status:uint64_t timestamp;float voltage_v;float current_a;uint8_t connected;uint8_t[3] _padding0'));
  message('F', str('esc_report:int32_t esc_rpm;float esc_voltage'));
  message('F', str('esc_status:uint64_t timestamp;uint8_t esc_count;uint8_t[7] _padding0;esc_report[4] esc'));
  message('F', str('vehicle_local_position:uint64_t timestamp;float z;float vx;float vy'));
  const add = (id, name) => { const p = new Uint8Array(3 + name.length); p[0] = 0; new DataView(p.buffer).setUint16(1, id, true); p.set(str(name), 3); message('A', p); };
  add(0, 'battery_status'); add(1, 'esc_status'); add(2, 'vehicle_local_position');
  const data = (id, size, fill) => { const p = new Uint8Array(2 + size), v = new DataView(p.buffer); v.setUint16(0, id, true); fill(v, 2); message('D', p); };
  for (const r of rows) {
    const us = BigInt(Math.round(1_000_000 + r.time * 1e6));
    // 17 bytes, not 20: PX4 leaves out the padding at the end of a record.
    data(0, 17, (v, o) => { v.setBigUint64(o, us, true); v.setFloat32(o + 8, r.voltage, true); v.setFloat32(o + 12, r.current, true); v.setUint8(o + 16, 1); });
    data(1, 16 + 4 * 8, (v, o) => { v.setBigUint64(o, us, true); v.setUint8(o + 8, 4); for (let e = 0; e < 4; e++) { v.setInt32(o + 16 + e * 8, r.rpm, true); v.setFloat32(o + 20 + e * 8, r.voltage, true); } });
    data(2, 20, (v, o) => { v.setBigUint64(o, us, true); v.setFloat32(o + 8, -r.altitude, true); v.setFloat32(o + 12, r.speed * 0.6, true); v.setFloat32(o + 16, r.speed * 0.8, true); });
  }
  message('S', Uint8Array.from([0x2f, 0x73, 0x13, 0x20, 0x25, 0x0c, 0xbb, 0x12]));
  return concat(parts);
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
