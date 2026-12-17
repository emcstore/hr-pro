import net from 'node:net';

/**
 * ZKTeco TCP Protocol constants & binary packet driver.
 * Supports connection handshake, CommKey auth (CMD_AUTH), test connection,
 * and reading chunked attendance records (CMD_DATA_WRRQ + CMD_DATA_RDY)
 * over LAN or Internet (Port 4370).
 */
const CMD_CONNECT = 1000;
const CMD_EXIT = 1001;
const CMD_AUTH = 1102;
const CMD_ACK_OK = 2000;
const CMD_ACK_UNAUTH = 2005;
const CMD_PREPARE_DATA = 1500;
const CMD_DATA = 1501;
const CMD_FREE_DATA = 1502;
const CMD_DATA_WRRQ = 1503;
const CMD_DATA_RDY = 1504;

function createChecksum(buf) {
  let chksum = 0;
  for (let i = 0; i < buf.length; i += 2) {
    chksum += i === buf.length - 1 ? buf[i] : buf.readUInt16LE(i);
    while (chksum > 0xffff) {
      chksum = (chksum & 0xffff) + (chksum >> 16);
    }
  }
  return (~chksum) & 0xffff;
}

function createTCPHeader(command, sessionId, replyId, data = Buffer.alloc(0)) {
  const buf = Buffer.alloc(8 + data.length);
  buf.writeUInt16LE(command, 0);
  buf.writeUInt16LE(0, 2);
  buf.writeUInt16LE(sessionId, 4);
  buf.writeUInt16LE(replyId, 6);
  if (data.length > 0) data.copy(buf, 8);

  buf.writeUInt16LE(createChecksum(buf), 2);

  // TCP Wrapper (0x50 0x50 0x82 0x7d + 4-byte length)
  const tcpPrefix = Buffer.alloc(8);
  tcpPrefix.writeUInt16LE(0x5050, 0);
  tcpPrefix.writeUInt16LE(0x7d82, 2);
  tcpPrefix.writeUInt32LE(buf.length, 4);
  return Buffer.concat([tcpPrefix, buf]);
}

function makeCommKey(key = 0, sessionId = 0, ticks = 50) {
  let k = 0;
  const numKey = Number(key) || 0;
  for (let i = 0; i < 32; i++) {
    if ((numKey & (1 << i)) !== 0) k = ((k << 1) | 1) >>> 0;
    else k = (k << 1) >>> 0;
  }
  k = (k + sessionId) >>> 0;
  const b = Buffer.alloc(4);
  b.writeUInt32LE(k, 0);
  const x = Buffer.from([b[0] ^ 0x5a, b[1] ^ 0x4b, b[2] ^ 0x53, b[3] ^ 0x4f]);
  const swapped = Buffer.from([x[2], x[3], x[0], x[1]]);
  const h = ticks & 0xff;
  return Buffer.from([swapped[0] ^ h, swapped[1] ^ h, h, swapped[3] ^ h]);
}

function decodeZKTime(timeVal) {
  const second = timeVal % 60;
  timeVal = Math.floor(timeVal / 60);
  const minute = timeVal % 60;
  timeVal = Math.floor(timeVal / 60);
  const hour = timeVal % 24;
  timeVal = Math.floor(timeVal / 24);
  const day = (timeVal % 31) + 1;
  timeVal = Math.floor(timeVal / 31);
  const month = (timeVal % 12) + 1;
  const year = Math.floor(timeVal / 12) + 2000;
  const pad = (n) => String(n).padStart(2, '0');
  return {
    date: `${year}-${pad(month)}-${pad(day)}`,
    time: `${pad(hour)}:${pad(minute)}`,
    timestamp: `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`,
  };
}

function extractTCPPackets(state, chunk) {
  state.tcpBuf = Buffer.concat([state.tcpBuf, chunk]);
  const packets = [];
  while (state.tcpBuf.length >= 8) {
    if (
      state.tcpBuf[0] !== 0x50 ||
      state.tcpBuf[1] !== 0x50 ||
      state.tcpBuf[2] !== 0x82 ||
      state.tcpBuf[3] !== 0x7d
    ) {
      break;
    }
    const pktLen = state.tcpBuf.readUInt32LE(4);
    if (state.tcpBuf.length < 8 + pktLen) break;
    const pkt = state.tcpBuf.subarray(8, 8 + pktLen);
    state.tcpBuf = state.tcpBuf.subarray(8 + pktLen);
    if (pkt.length >= 8) {
      packets.push({
        reply: pkt.readUInt16LE(0),
        checksum: pkt.readUInt16LE(2),
        sessionId: pkt.readUInt16LE(4),
        replyId: pkt.readUInt16LE(6),
        payload: pkt.subarray(8),
      });
    }
  }
  return packets;
}

export async function testDeviceConnection(device) {
  const start = Date.now();
  if (device.protocol === 'simulator') {
    return {
      ok: true,
      latency_ms: 8,
      message: 'Simulator device is online and ready',
    };
  }

  if (device.protocol === 'http_rest') {
    const scheme = device.use_https ? 'https' : 'http';
    const endpoint = device.api_endpoint?.startsWith('/') ? device.api_endpoint : `/${device.api_endpoint || ''}`;
    const url = `${scheme}://${device.ip_address}:${device.port}${endpoint}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(Number(device.timeout_ms || 0), 6000));
    try {
      const headers = { Accept: 'application/json' };
      if (device.api_token) headers.Authorization = `Bearer ${device.api_token}`;
      const res = await fetch(url, { method: 'GET', headers, signal: controller.signal });
      clearTimeout(timer);
      return {
        ok: res.ok,
        latency_ms: Date.now() - start,
        status_code: res.status,
        message: res.ok ? `HTTP ${res.status} OK (${url})` : `HTTP ${res.status} (${url})`,
      };
    } catch (err) {
      clearTimeout(timer);
      return {
        ok: false,
        latency_ms: Date.now() - start,
        message: `Connection failed to ${url}: ${err.name === 'AbortError' ? 'Timeout' : err.message}`,
      };
    }
  }

  // ZKTeco TCP handshake (+ optional CommKey auth)
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    let stage = 'connect';
    let sessionId = 0;
    let replyId = 0;
    const frameState = { tcpBuf: Buffer.alloc(0) };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch {}
      resolve({ ...result, latency_ms: Date.now() - start });
    };

    socket.setTimeout(Math.max(Number(device.timeout_ms || 0), 7000));
    socket.on('timeout', () => finish({ ok: false, message: `TCP timeout connecting to ${device.ip_address}:${device.port}` }));
    socket.on('error', (err) => finish({ ok: false, message: `TCP error (${device.ip_address}:${device.port}): ${err.message}` }));

    socket.connect(Number(device.port) || 4370, device.ip_address, () => {
      socket.write(createTCPHeader(CMD_CONNECT, 0, replyId));
    });

    socket.on('data', (chunk) => {
      const pkts = extractTCPPackets(frameState, chunk);
      for (const pkt of pkts) {
        if (stage === 'connect') {
          sessionId = pkt.sessionId;
          if (pkt.reply === CMD_ACK_OK) {
            socket.write(createTCPHeader(CMD_EXIT, sessionId, ++replyId));
            return finish({
              ok: true,
              message: `تم الاتصال بجهاز البصمة ZKTeco بنجاح (Session ${sessionId})`,
            });
          }
          if (pkt.reply === CMD_ACK_UNAUTH) {
            stage = 'auth';
            const commKey = makeCommKey(device.device_password || 0, sessionId);
            socket.write(createTCPHeader(CMD_AUTH, sessionId, ++replyId, commKey));
            return;
          }
          return finish({ ok: false, message: `ZKTeco rejected connection (code ${pkt.reply})` });
        }

        if (stage === 'auth') {
          socket.write(createTCPHeader(CMD_EXIT, sessionId, ++replyId));
          if (pkt.reply === CMD_ACK_OK) {
            return finish({
              ok: true,
              message: `تم الاتصال والمصادقة مع جهاز البصمة بنجاح (Session ${sessionId})`,
            });
          }
          return finish({
            ok: false,
            message: 'الجهاز متصل ولكن كلمة مرور الاتصال (CommKey) غير صحيحة',
          });
        }
      }
    });
  });
}

/**
 * Fetch raw punch records: [{ biometric_id, date, time }]
 */
export async function fetchAttendanceFromDevice(device, employees = []) {
  if (device.protocol === 'simulator') {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const records = [];
    for (const emp of employees) {
      if (emp.status !== 'active') continue;
      const seed = (emp.id * 7 + now.getDate()) % 10;
      if (seed === 0) continue;
      const inMin = seed <= 6 ? 50 + seed : 15 + seed * 3;
      const checkIn = seed <= 6 ? `08:${String(inMin).padStart(2, '0')}` : `09:${String(inMin % 60).padStart(2, '0')}`;
      const checkOut = seed >= 7 ? '18:05' : '17:08';
      records.push({ biometric_id: String(emp.biometric_id), date: today, time: checkIn });
      records.push({ biometric_id: String(emp.biometric_id), date: today, time: checkOut });
    }
    return { ok: true, records, message: `Simulator synced ${records.length} punches for ${today}` };
  }

  if (device.protocol === 'http_rest') {
    const scheme = device.use_https ? 'https' : 'http';
    const endpoint = device.api_endpoint?.startsWith('/') ? device.api_endpoint : `/${device.api_endpoint || ''}`;
    const url = `${scheme}://${device.ip_address}:${device.port}${endpoint}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(Number(device.timeout_ms || 0), 10000));
    try {
      const headers = { Accept: 'application/json' };
      if (device.api_token) headers.Authorization = `Bearer ${device.api_token}`;
      if (device.device_username && device.device_password) {
        headers['X-Device-Auth'] = Buffer.from(`${device.device_username}:${device.device_password}`).toString('base64');
      }
      const res = await fetch(url, { method: 'GET', headers, signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) {
        return { ok: false, records: [], message: `HTTP device returned status ${res.status}` };
      }
      const payload = await res.json();
      const rawList = Array.isArray(payload) ? payload : (payload.logs || payload.data || payload.records || []);
      const records = rawList
        .map((item) => {
          const bioId = String(item.biometric_id ?? item.user_id ?? item.emp_code ?? item.pin ?? '').trim();
          const dtRaw = String(item.timestamp || item.punch_time || item.datetime || '');
          let date = item.date || '';
          let time = item.time || '';
          if ((!date || !time) && dtRaw) {
            const cleaned = dtRaw.replace('T', ' ').trim();
            const parts = cleaned.split(' ');
            if (parts[0]) date = parts[0].slice(0, 10);
            if (parts[1]) time = parts[1].slice(0, 5);
          }
          if (!bioId || !date || !time) return null;
          return { biometric_id: bioId, date, time: time.slice(0, 5) };
        })
        .filter(Boolean);
      return { ok: true, records, message: `Fetched ${records.length} punch logs via HTTP REST API` };
    } catch (err) {
      clearTimeout(timer);
      return { ok: false, records: [], message: `HTTP sync failed: ${err.message}` };
    }
  }

  // ZKTeco TCP Attendance Log Read (CMD_CONNECT -> [CMD_AUTH] -> CMD_DATA_WRRQ -> chunked CMD_DATA_RDY)
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    let sessionId = 0;
    let replyId = 0;
    let stage = 'connect';
    let totalSize = 0;
    let readOffset = 0;
    let chunkSize = 32768;
    let currentChunkExpected = 0;
    let currentChunkBuf = Buffer.alloc(0);
    let dataBuffer = Buffer.alloc(0);
    const frameState = { tcpBuf: Buffer.alloc(0) };

    const finish = (res) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch {}
      resolve(res);
    };

    const socketTimeout = Math.max(Number(device.timeout_ms || 0), 15000);
    socket.setTimeout(socketTimeout);
    socket.on('timeout', () => finish({ ok: false, records: [], message: `ZKTeco TCP timeout (${device.ip_address}:${device.port})` }));
    socket.on('error', (err) => finish({ ok: false, records: [], message: `ZKTeco TCP error: ${err.message}` }));

    socket.connect(Number(device.port) || 4370, device.ip_address, () => {
      socket.write(createTCPHeader(CMD_CONNECT, 0, replyId));
    });

    function requestLogs() {
      stage = 'request_logs';
      const reqBuf = Buffer.from([1, 13, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      socket.write(createTCPHeader(CMD_DATA_WRRQ, sessionId, ++replyId, reqBuf));
    }

    function requestNextChunk() {
      const remaining = totalSize - readOffset;
      if (remaining <= 0) {
        return parseAndFinish();
      }
      const len = Math.min(chunkSize, remaining);
      currentChunkExpected = len;
      currentChunkBuf = Buffer.alloc(0);
      stage = 'read_chunk';
      const rdy = Buffer.alloc(8);
      rdy.writeUInt32LE(readOffset, 0);
      rdy.writeUInt32LE(len, 4);
      socket.write(createTCPHeader(CMD_DATA_RDY, sessionId, ++replyId, rdy));
    }

    socket.on('data', (chunk) => {
      socket.setTimeout(socketTimeout);
      const pkts = extractTCPPackets(frameState, chunk);
      for (const pkt of pkts) {
        if (stage === 'connect') {
          sessionId = pkt.sessionId;
          if (pkt.reply === CMD_ACK_OK) {
            requestLogs();
            continue;
          }
          if (pkt.reply === CMD_ACK_UNAUTH) {
            stage = 'auth';
            const commKey = makeCommKey(device.device_password || 0, sessionId);
            socket.write(createTCPHeader(CMD_AUTH, sessionId, ++replyId, commKey));
            continue;
          }
          return finish({ ok: false, records: [], message: `ZKTeco rejected connection (code ${pkt.reply})` });
        }

        if (stage === 'auth') {
          if (pkt.reply === CMD_ACK_OK) {
            requestLogs();
            continue;
          }
          return finish({ ok: false, records: [], message: 'ZKTeco authentication failed (check device CommKey password)' });
        }

        if (stage === 'request_logs') {
          if (pkt.reply === CMD_ACK_OK && pkt.payload.length >= 5) {
            totalSize = pkt.payload.readUInt32LE(1);
            if (totalSize === 0) {
              socket.write(createTCPHeader(CMD_EXIT, sessionId, ++replyId));
              return finish({ ok: true, records: [], message: 'متصل بالجهاز؛ لا توجد سجلات حضور مسجلة' });
            }
            readOffset = 0;
            requestNextChunk();
            continue;
          }
          if (pkt.reply === CMD_PREPARE_DATA) {
            totalSize = pkt.payload.length >= 4 ? pkt.payload.readUInt32LE(0) : 0;
            stage = 'direct_stream';
            continue;
          }
          if (pkt.reply === CMD_DATA) {
            dataBuffer = Buffer.concat([dataBuffer, pkt.payload]);
            return parseAndFinish();
          }
          if (pkt.reply === CMD_ACK_OK) {
            socket.write(createTCPHeader(CMD_EXIT, sessionId, ++replyId));
            return finish({ ok: true, records: [], message: 'Connected to ZKTeco device; 0 attendance records found' });
          }
        }

        if (stage === 'read_chunk') {
          if (pkt.reply === CMD_PREPARE_DATA) {
            continue;
          }
          if (pkt.reply === CMD_DATA) {
            currentChunkBuf = Buffer.concat([currentChunkBuf, pkt.payload]);
            continue;
          }
          if (pkt.reply === CMD_ACK_OK) {
            dataBuffer = Buffer.concat([dataBuffer, currentChunkBuf]);
            readOffset += currentChunkBuf.length || currentChunkExpected;
            requestNextChunk();
            continue;
          }
        }

        if (stage === 'direct_stream') {
          if (pkt.reply === CMD_DATA) {
            dataBuffer = Buffer.concat([dataBuffer, pkt.payload]);
            if (totalSize > 0 && dataBuffer.length >= totalSize) {
              return parseAndFinish();
            }
          }
        }
      }
    });

    function parseAndFinish() {
      const records = [];
      // Standard ZKTeco 40-byte attendance record format (with optional 4-byte total-size prefix)
      const recordSize = 40;
      const offsetStart = dataBuffer.length >= 4 && dataBuffer.length % recordSize === 4 ? 4 : 0;
      for (let off = offsetStart; off + recordSize <= dataBuffer.length; off += recordSize) {
        const uid = dataBuffer.subarray(off + 2, off + 26).toString('ascii').replace(/\0/g, '').trim();
        const timeVal = dataBuffer.readUInt32LE(off + 27);
        if (uid && timeVal > 0) {
          const dt = decodeZKTime(timeVal);
          records.push({ biometric_id: uid, date: dt.date, time: dt.time });
        }
      }
      try {
        socket.write(createTCPHeader(CMD_FREE_DATA, sessionId, ++replyId));
        socket.write(createTCPHeader(CMD_EXIT, sessionId, ++replyId));
      } catch {}
      finish({ ok: true, records, message: `ZKTeco synced ${records.length} raw punch records` });
    }
  });
}
