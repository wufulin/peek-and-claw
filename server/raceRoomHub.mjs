import { WebSocketServer } from 'ws';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TICK_INTERVAL_MS = 100; // 10Hz authoritative room clock ticks
const COUNTDOWN_TOTAL_SEC = 2.4;
const OVERTIME_MAX_SEC = 7.5;
const RECONNECT_GRACE_MS = 15000;

function generateRoomCode(existingRooms) {
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!existingRooms.has(code)) return code;
  }
  return `PK${Math.floor(10 + Math.random() * 89)}`;
}

function sanitizeName(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, 12);
  return trimmed || fallback;
}

function sanitizeDuration(sec) {
  return sec === 30 || sec === 60 || sec === 90 || sec === 120 ? sec : 90;
}

function createEmptyScore() {
  return {
    count: 0,
    rarityScore: 0,
    attempts: 0,
    caughtItems: [],
    lastScoreElapsedMs: 0,
  };
}

/**
 * Attaches the Peek & Claw 1v1 Online Race WebSocket Hub onto any HTTP server
 * at pathname `/ws-room` without interfering with Vite HMR or other upgrade routes.
 *
 * @param {import('node:http').Server} httpServer
 * @param {{ allowedOrigins?: string[] }} [options]
 */
export function attachRaceRoomHub(httpServer, options = {}) {
  const wss = new WebSocketServer({ noServer: true });
  const rooms = new Map();
  const socketMeta = new WeakMap();
  const allowedOrigins = Array.isArray(options.allowedOrigins)
    ? options.allowedOrigins.map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean)
    : [];

  function isOriginAllowed(originHeader) {
    if (allowedOrigins.length === 0 || allowedOrigins.includes('*')) return true;
    if (!originHeader) return true;
    const normalized = String(originHeader).trim().replace(/\/+$/, '');
    return allowedOrigins.includes(normalized);
  }

  function sendJson(ws, payload) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
    }
  }

  function summarizePeer(peer) {
    if (!peer) return null;
    return {
      nickname: peer.nickname,
      connected: Boolean(peer.ws && peer.ws.readyState === 1),
      rematchReady: peer.rematchReady,
    };
  }

  function broadcastRoomState(room) {
    for (const slot of ['p1', 'p2']) {
      const peer = room[slot];
      if (!peer || !peer.ws) continue;
      sendJson(peer.ws, {
        type: 'ROOM_STATE',
        roomCode: room.code,
        mySlot: slot,
        phase: room.phase,
        durationSec: room.durationSec,
        laserGuide: room.laserGuide,
        matchSeed: room.matchSeed,
        p1: summarizePeer(room.p1),
        p2: summarizePeer(room.p2),
      });
    }
  }

  function broadcastToBoth(room, payload) {
    if (room.p1?.ws) sendJson(room.p1.ws, payload);
    if (room.p2?.ws) sendJson(room.p2.ws, payload);
  }

  function finishRoomMatch(room) {
    room.phase = 'FINISHED';
    if (room.p1) {
      room.p1.clawBusy = false;
      room.p1.rematchReady = false;
    }
    if (room.p2) {
      room.p2.clawBusy = false;
      room.p2.rematchReady = false;
    }

    const s1 = room.p1 ? room.p1.score : createEmptyScore();
    const s2 = room.p2 ? room.p2.score : createEmptyScore();

    let winnerSlot = 'draw';
    let winReason = 'draw';

    if (s1.count > s2.count) {
      winnerSlot = 'p1';
      winReason = 'count';
    } else if (s2.count > s1.count) {
      winnerSlot = 'p2';
      winReason = 'count';
    } else if (s1.rarityScore > s2.rarityScore) {
      winnerSlot = 'p1';
      winReason = 'rarity-tiebreak';
    } else if (s2.rarityScore > s1.rarityScore) {
      winnerSlot = 'p2';
      winReason = 'rarity-tiebreak';
    } else if (s1.count > 0 && s1.lastScoreElapsedMs !== s2.lastScoreElapsedMs) {
      winnerSlot =
        s1.lastScoreElapsedMs < s2.lastScoreElapsedMs ? 'p1' : 'p2';
      winReason = 'speed-tiebreak';
    }

    broadcastToBoth(room, {
      type: 'MATCH_FINISHED',
      winnerSlot,
      winReason,
      p1Score: s1,
      p2Score: s2,
    });
  }

  function startRoomMatch(room, customSeed, authorLayout = null) {
    if (!room.p1 || !room.p2) return;
    room.matchSeed =
      typeof customSeed === 'number'
        ? customSeed >>> 0
        : Math.floor(100000 + Math.random() * 899999);
    room.currentLayout =
      authorLayout && typeof authorLayout === 'object' ? authorLayout : null;
    room.pendingRematchSeed = null;
    room.pendingRematchLayout = null;
    room.phase = 'COUNTDOWN';
    room.countdownSec = COUNTDOWN_TOTAL_SEC;
    room.remainingSec = room.durationSec;
    room.overtimeSec = 0;
    room.matchElapsedMs = 0;
    room.lastTickAtMs = Date.now();

    room.p1.score = createEmptyScore();
    room.p2.score = createEmptyScore();
    room.p1.clawBusy = false;
    room.p2.clawBusy = false;
    room.p1.rematchReady = false;
    room.p2.rematchReady = false;

    broadcastToBoth(room, {
      type: 'MATCH_START',
      roomCode: room.code,
      matchSeed: room.matchSeed,
      durationSec: room.durationSec,
      laserGuide: room.laserGuide,
      countdownSec: COUNTDOWN_TOTAL_SEC,
      catalogHash: room.catalogHash || null,
      layout: room.currentLayout,
    });
  }

  function detachSocketFromCurrentRoom(ws) {
    const meta = socketMeta.get(ws);
    if (!meta || !meta.roomCode) return;
    const room = rooms.get(meta.roomCode);
    meta.roomCode = null;
    meta.slot = null;
    if (!room) return;

    const slot = room.p1?.ws === ws ? 'p1' : room.p2?.ws === ws ? 'p2' : null;
    if (!slot) return;

    const leavingName = room[slot].nickname;
    if (slot === 'p1') {
      if (room.p2 && room.p2.ws) {
        // Promote P2 to P1 host if P1 leaves in lobby/post-match
        sendJson(room.p2.ws, { type: 'PEER_LEFT', nickname: leavingName });
        room.p1 = room.p2;
        room.p2 = null;
        const p2Meta = socketMeta.get(room.p1.ws);
        if (p2Meta) p2Meta.slot = 'p1';
        room.phase = 'LOBBY';
        broadcastRoomState(room);
      } else {
        rooms.delete(room.code);
      }
    } else {
      room.p2 = null;
      if (room.p1?.ws) {
        sendJson(room.p1.ws, { type: 'PEER_LEFT', nickname: leavingName });
        if (room.phase !== 'LOBBY') {
          room.phase = 'LOBBY';
        }
        broadcastRoomState(room);
      } else {
        rooms.delete(room.code);
      }
    }
  }

  // Global 10Hz room simulation loop for countdown, race clock & buzzer-beater overtime
  const intervalId = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      // Cleanup abandoned rooms
      const p1Alive =
        room.p1 &&
        (room.p1.ws?.readyState === 1 ||
          now - (room.p1.disconnectedAt || 0) < RECONNECT_GRACE_MS);
      const p2Alive =
        room.p2 &&
        (room.p2.ws?.readyState === 1 ||
          now - (room.p2.disconnectedAt || 0) < RECONNECT_GRACE_MS);

      if (!p1Alive && !p2Alive) {
        rooms.delete(code);
        continue;
      }

      if (
        room.phase !== 'COUNTDOWN' &&
        room.phase !== 'RACING' &&
        room.phase !== 'OVERTIME'
      ) {
        continue;
      }

      const dtSec = Math.min(0.25, Math.max(0.01, (now - room.lastTickAtMs) / 1000));
      room.lastTickAtMs = now;

      if (room.phase === 'COUNTDOWN') {
        room.countdownSec -= dtSec;
        if (room.countdownSec <= 0) {
          room.phase = 'RACING';
          room.countdownSec = 0;
        }
      } else if (room.phase === 'RACING') {
        room.matchElapsedMs += dtSec * 1000;
        room.remainingSec = Math.max(0, room.remainingSec - dtSec);
        if (room.remainingSec <= 0) {
          const anyBusy = Boolean(room.p1?.clawBusy || room.p2?.clawBusy);
          if (anyBusy) {
            room.phase = 'OVERTIME';
            room.overtimeSec = OVERTIME_MAX_SEC;
          } else {
            finishRoomMatch(room);
            continue;
          }
        }
      } else if (room.phase === 'OVERTIME') {
        room.matchElapsedMs += dtSec * 1000;
        room.overtimeSec = Math.max(0, room.overtimeSec - dtSec);
        const anyBusy = Boolean(room.p1?.clawBusy || room.p2?.clawBusy);
        if (!anyBusy || room.overtimeSec <= 0) {
          finishRoomMatch(room);
          continue;
        }
      }

      const cdNum =
        room.phase === 'COUNTDOWN'
          ? String(Math.max(1, Math.ceil((room.countdownSec / COUNTDOWN_TOTAL_SEC) * 3)))
          : '';

      broadcastToBoth(room, {
        type: 'CLOCK_TICK',
        phase: room.phase,
        countdownLabel: cdNum,
        remainingSec: Number(room.remainingSec.toFixed(2)),
        overtimeRemainingSec: Number(room.overtimeSec.toFixed(2)),
      });
    }
  }, TICK_INTERVAL_MS);

  wss.on('connection', (ws) => {
    socketMeta.set(ws, { clientId: '', roomCode: null, slot: null });

    ws.on('message', (rawBuf) => {
      let msg;
      try {
        msg = JSON.parse(String(rawBuf));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'PING') {
        sendJson(ws, {
          type: 'PONG',
          clientTs: Number(msg.clientTs) || 0,
          serverTs: Date.now(),
        });
        return;
      }

      const meta = socketMeta.get(ws);
      if (!meta) return;

      if (msg.type === 'CREATE_ROOM') {
        detachSocketFromCurrentRoom(ws);
        const clientId = String(msg.clientId || `c-${Date.now()}`);
        const code = generateRoomCode(rooms);
        const room = {
          code,
          phase: 'LOBBY',
          durationSec: sanitizeDuration(Number(msg.durationSec)),
          laserGuide: msg.laserGuide !== false,
          catalogHash:
            typeof msg.catalogHash === 'string' && msg.catalogHash.trim()
              ? msg.catalogHash.trim()
              : null,
          currentLayout: null,
          pendingRematchSeed: null,
          pendingRematchLayout: null,
          matchSeed: Math.floor(100000 + Math.random() * 899999),
          countdownSec: 0,
          remainingSec: sanitizeDuration(Number(msg.durationSec)),
          overtimeSec: 0,
          matchElapsedMs: 0,
          lastTickAtMs: Date.now(),
          p1: {
            clientId,
            nickname: sanitizeName(msg.nickname, 'Host P1'),
            ws,
            disconnectedAt: 0,
            clawBusy: false,
            rematchReady: false,
            score: createEmptyScore(),
          },
          p2: null,
        };
        rooms.set(code, room);
        meta.clientId = clientId;
        meta.roomCode = code;
        meta.slot = 'p1';
        broadcastRoomState(room);
        return;
      }

      if (msg.type === 'REGENERATE_CODE') {
        const room = meta.roomCode ? rooms.get(meta.roomCode) : null;
        if (!room || meta.slot !== 'p1' || room.phase !== 'LOBBY' || room.p2) {
          return;
        }
        rooms.delete(room.code);
        const newCode = generateRoomCode(rooms);
        room.code = newCode;
        rooms.set(newCode, room);
        meta.roomCode = newCode;
        broadcastRoomState(room);
        return;
      }

      if (msg.type === 'JOIN_ROOM') {
        const code = String(msg.roomCode || '')
          .trim()
          .toUpperCase();
        const clientId = String(msg.clientId || `c-${Date.now()}`);
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, {
            type: 'ROOM_ERROR',
            code: 'NOT_FOUND',
            roomCode: code,
            message: `Room ${code || ''} not found. Please double-check the 4-character code.`,
          });
          return;
        }

        // Strict physics catalog version check: reject mismatched clients before entering room
        const peerCatalogHash =
          typeof msg.catalogHash === 'string' && msg.catalogHash.trim()
            ? msg.catalogHash.trim()
            : null;
        if (room.catalogHash && peerCatalogHash !== room.catalogHash) {
          sendJson(ws, {
            type: 'ROOM_ERROR',
            code: 'CATALOG_MISMATCH',
            roomCode: code,
            message: `Version mismatch (catalog ${peerCatalogHash || 'missing'} != ${room.catalogHash}). Please refresh both browsers and retry.`,
          });
          return;
        }

        // Check reconnect to existing slot
        if (room.p1 && room.p1.clientId === clientId) {
          room.p1.ws = ws;
          room.p1.disconnectedAt = 0;
          room.p1.nickname = sanitizeName(msg.nickname, room.p1.nickname);
          meta.clientId = clientId;
          meta.roomCode = code;
          meta.slot = 'p1';
          broadcastRoomState(room);
          return;
        }
        if (room.p2 && room.p2.clientId === clientId) {
          room.p2.ws = ws;
          room.p2.disconnectedAt = 0;
          room.p2.nickname = sanitizeName(msg.nickname, room.p2.nickname);
          meta.clientId = clientId;
          meta.roomCode = code;
          meta.slot = 'p2';
          broadcastRoomState(room);
          return;
        }

        if (room.p2 && room.p2.ws?.readyState === 1) {
          sendJson(ws, {
            type: 'ROOM_ERROR',
            code: 'ROOM_FULL',
            roomCode: code,
            message: `Room ${code} is already full (2 / 2).`,
          });
          return;
        }
        if (room.phase !== 'LOBBY') {
          sendJson(ws, {
            type: 'ROOM_ERROR',
            code: 'IN_PROGRESS',
            roomCode: code,
            message: `Room ${code} already has a match in progress.`,
          });
          return;
        }

        detachSocketFromCurrentRoom(ws);
        room.p2 = {
          clientId,
          nickname: sanitizeName(msg.nickname, 'Guest P2'),
          ws,
          disconnectedAt: 0,
          clawBusy: false,
          rematchReady: false,
          score: createEmptyScore(),
        };
        meta.clientId = clientId;
        meta.roomCode = code;
        meta.slot = 'p2';
        broadcastRoomState(room);
        return;
      }

      if (msg.type === 'LEAVE_ROOM') {
        detachSocketFromCurrentRoom(ws);
        return;
      }

      const room = meta.roomCode ? rooms.get(meta.roomCode) : null;
      if (!room || !meta.slot) return;
      const me = room[meta.slot];
      const rivalSlot = meta.slot === 'p1' ? 'p2' : 'p1';
      const rival = room[rivalSlot];
      if (!me) return;

      if (msg.type === 'UPDATE_PROFILE') {
        me.nickname = sanitizeName(msg.nickname, me.nickname);
        broadcastRoomState(room);
        return;
      }

      if (msg.type === 'UPDATE_RULES') {
        if (meta.slot !== 'p1' || room.phase !== 'LOBBY') return;
        if (msg.durationSec !== undefined) {
          room.durationSec = sanitizeDuration(Number(msg.durationSec));
          room.remainingSec = room.durationSec;
        }
        if (typeof msg.laserGuide === 'boolean') {
          room.laserGuide = msg.laserGuide;
        }
        broadcastRoomState(room);
        return;
      }

      if (msg.type === 'START_MATCH') {
        if (meta.slot !== 'p1') return;
        if (!room.p1 || !room.p2) {
          sendJson(ws, {
            type: 'ROOM_ERROR',
            code: 'NEED_OPPONENT',
            roomCode: room.code,
            message: 'Waiting for a friend to join the room before starting.',
          });
          return;
        }
        if (
          room.catalogHash &&
          typeof msg.catalogHash === 'string' &&
          msg.catalogHash !== room.catalogHash
        ) {
          sendJson(ws, {
            type: 'ROOM_ERROR',
            code: 'CATALOG_MISMATCH',
            roomCode: room.code,
            message: 'Host catalog mismatch detected. Refresh and recreate the room.',
          });
          return;
        }
        startRoomMatch(room, msg.seed, msg.layout || null);
        return;
      }

      if (msg.type === 'STATE_TICK') {
        me.clawBusy = Boolean(msg.clawBusy);
        if (typeof msg.attempts === 'number') {
          me.score.attempts = msg.attempts;
        }
        if (rival?.ws) {
          const tickPayload = {
            type: 'RIVAL_STATE_TICK',
            statusLine: String(msg.statusLine || ''),
            attempts: me.score.attempts,
          };
          if (msg.qSnap) {
            tickPayload.qSnap = msg.qSnap;
          } else if (msg.snap) {
            tickPayload.snap = msg.snap;
          }
          sendJson(rival.ws, tickPayload);
        }
        return;
      }

      if (msg.type === 'CAPTURE_SCORED') {
        if (room.phase !== 'RACING' && room.phase !== 'OVERTIME') return;
        const points = Number(msg.points) || 100;
        const isBuzzer = room.phase === 'OVERTIME' || room.remainingSec <= 3.0;
        const elapsedMs = Math.round(room.matchElapsedMs);
        if (typeof msg.attempts === 'number') {
          me.score.attempts = msg.attempts;
        }
        const item = {
          id: String(msg.plushId || 'honey_bear'),
          nameCn: String(msg.nameCn || '毛绒玩偶'),
          rarity:
            msg.rarity === 'legendary' || msg.rarity === 'rare'
              ? msg.rarity
              : 'common',
          points,
          elapsedMs,
          isBuzzerBeater: isBuzzer,
        };
        me.score.count++;
        me.score.rarityScore += points;
        me.score.lastScoreElapsedMs = elapsedMs;
        me.score.caughtItems.push(item);

        broadcastToBoth(room, {
          type: 'SCORE_SYNC',
          scorerSlot: meta.slot,
          item,
          p1Score: room.p1 ? room.p1.score : createEmptyScore(),
          p2Score: room.p2 ? room.p2.score : createEmptyScore(),
        });
        return;
      }

      if (msg.type === 'REQUEST_REMATCH') {
        if (room.phase !== 'FINISHED') return;
        me.rematchReady = true;
        if (meta.slot === 'p1') {
          if (typeof msg.seed === 'number') {
            room.pendingRematchSeed = msg.seed >>> 0;
          }
          if (msg.layout && typeof msg.layout === 'object') {
            room.pendingRematchLayout = msg.layout;
          }
        }
        const p1Ready = Boolean(room.p1?.rematchReady);
        const p2Ready = Boolean(room.p2?.rematchReady);
        broadcastToBoth(room, {
          type: 'REMATCH_STATE',
          p1Ready,
          p2Ready,
        });
        if (p1Ready && p2Ready) {
          startRoomMatch(
            room,
            room.pendingRematchSeed ?? undefined,
            room.pendingRematchLayout || null
          );
        }
        return;
      }

      if (msg.type === 'DEBUG_SET_REMAINING') {
        if (room.phase === 'RACING') {
          room.remainingSec = Math.max(0, Number(msg.sec) || 0);
        }
      }
    });

    ws.on('close', () => {
      const meta = socketMeta.get(ws);
      if (!meta || !meta.roomCode) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;

      const peer = meta.slot ? room[meta.slot] : null;
      if (!peer || peer.ws !== ws) return;

      if (
        room.phase === 'COUNTDOWN' ||
        room.phase === 'RACING' ||
        room.phase === 'OVERTIME'
      ) {
        // Keep slot alive briefly for seamless tab/Wi-Fi reconnect during active match!
        peer.ws = null;
        peer.clawBusy = false;
        peer.disconnectedAt = Date.now();
        broadcastRoomState(room);
      } else {
        detachSocketFromCurrentRoom(ws);
      }
    });
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = req.url || '';
    const pathname = url.split('?')[0];
    if (pathname !== '/ws-room') {
      return; // Leave Vite HMR and other upgrade routes untouched!
    }
    if (!isOriginAllowed(req.headers.origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  httpServer.on('close', () => {
    clearInterval(intervalId);
    wss.close();
  });

  wss.getHubStats = () => ({
    activeRooms: rooms.size,
    activeConnections: wss.clients.size,
  });

  return wss;
}
