const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_HISTORY = 50;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }

  let filePath = path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      // SPA fallback for room links like /oda/abc
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    fs.readFile(filePath, (readErr, data) => {
      if (readErr) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(data);
    });
  });
});

// roomCode -> { peers: Map<id, PeerInfo>, history: Array<ChatMessage>, permanent?: boolean }
const rooms = new Map();
const MAX_ROOMS = 30;

function sanitizeRoomName(raw) {
  return (
    String(raw || 'genel')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-_çğıöşü]/g, '')
      .slice(0, 24) || 'genel'
  );
}

function getOrCreateRoom(roomCode, permanent = false) {
  let room = rooms.get(roomCode);
  if (!room) {
    if (rooms.size >= MAX_ROOMS) {
      // Remove oldest empty non-permanent room if limit reached
      for (const [key, r] of rooms.entries()) {
        if (!r.permanent && r.peers.size === 0) {
          rooms.delete(key);
          break;
        }
      }
    }
    room = { peers: new Map(), history: [], permanent };
    rooms.set(roomCode, room);
  }
  return room;
}

// Default permanent room on the single server
getOrCreateRoom('genel', true);

function getRoomSummaries() {
  const list = [];
  for (const [name, room] of rooms.entries()) {
    list.push({ name, count: room.peers.size });
  }
  list.sort((a, b) => {
    if (a.name === 'genel') return -1;
    if (b.name === 'genel') return 1;
    return a.name.localeCompare(b.name, 'tr');
  });
  return list;
}

function broadcastRoomsUpdate() {
  const raw = JSON.stringify({ type: 'rooms-update', rooms: getRoomSummaries() });
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) {
      client.send(raw);
    }
  }
}

function sendJson(ws, payload) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(room, payload, excludeId = null) {
  const raw = JSON.stringify(payload);
  for (const [id, peer] of room.peers.entries()) {
    if (id !== excludeId && peer.ws.readyState === peer.ws.OPEN) {
      peer.ws.send(raw);
    }
  }
}

function serializePeer(peer) {
  return {
    id: peer.id,
    name: peer.name,
    muted: peer.muted,
    deafened: peer.deafened,
    speaking: peer.speaking,
    screenSharing: peer.screenSharing,
  };
}

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  const clientId = crypto.randomUUID();
  let currentRoomCode = null;
  let isAlive = true;

  ws.on('pong', () => {
    isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'create-room') {
      const roomCode = sanitizeRoomName(msg.room);
      getOrCreateRoom(roomCode, false);
      broadcastRoomsUpdate();
      return;
    }

    if (msg.type === 'join') {
      const roomCode = sanitizeRoomName(msg.room);
      const name = String(msg.name || 'Misafir').trim().slice(0, 24) || 'Misafir';

      if (currentRoomCode) {
        leaveCurrentRoom(false);
      }

      currentRoomCode = roomCode;
      const room = getOrCreateRoom(roomCode);

      const peer = {
        id: clientId,
        name,
        ws,
        muted: Boolean(msg.muted),
        deafened: Boolean(msg.deafened),
        speaking: false,
        screenSharing: false,
      };

      const existingPeers = Array.from(room.peers.values()).map(serializePeer);
      room.peers.set(clientId, peer);

      sendJson(ws, {
        type: 'joined',
        selfId: clientId,
        room: roomCode,
        peers: existingPeers,
        history: room.history,
        rooms: getRoomSummaries(),
      });

      broadcast(
        room,
        {
          type: 'peer-joined',
          peer: serializePeer(peer),
        },
        clientId
      );
      broadcastRoomsUpdate();
      return;
    }

    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room) return;
    const selfPeer = room.peers.get(clientId);
    if (!selfPeer) return;

    if (msg.type === 'signal') {
      const target = room.peers.get(msg.targetId);
      if (target) {
        sendJson(target.ws, {
          type: 'signal',
          fromId: clientId,
          data: msg.data,
        });
      }
      return;
    }

    if (msg.type === 'state') {
      if (typeof msg.muted === 'boolean') selfPeer.muted = msg.muted;
      if (typeof msg.deafened === 'boolean') selfPeer.deafened = msg.deafened;
      if (typeof msg.speaking === 'boolean') selfPeer.speaking = msg.speaking;
      if (typeof msg.screenSharing === 'boolean') selfPeer.screenSharing = msg.screenSharing;

      broadcast(
        room,
        {
          type: 'peer-state',
          peer: serializePeer(selfPeer),
        },
        clientId
      );
      return;
    }

    if (msg.type === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 2000);
      if (!text) return;

      const chatMsg = {
        id: crypto.randomUUID(),
        senderId: clientId,
        senderName: selfPeer.name,
        text,
        timestamp: Date.now(),
      };

      room.history.push(chatMsg);
      if (room.history.length > MAX_HISTORY) {
        room.history.shift();
      }

      broadcast(room, { type: 'chat', message: chatMsg });
    }
  });

  function leaveCurrentRoom(notifyRooms = true) {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (room) {
      room.peers.delete(clientId);
      broadcast(room, { type: 'peer-left', peerId: clientId });
    }
    currentRoomCode = null;
    if (notifyRooms) {
      broadcastRoomsUpdate();
    }
  }

  ws.on('close', leaveCurrentRoom);
  ws.on('error', leaveCurrentRoom);

  ws._heartbeatCheck = () => {
    if (!isAlive) {
      ws.terminate();
      return;
    }
    isAlive = false;
    ws.ping();
  };
});

const heartbeatInterval = setInterval(() => {
  for (const client of wss.clients) {
    if (typeof client._heartbeatCheck === 'function') {
      client._heartbeatCheck();
    }
  }
}, 30000);

wss.on('close', () => clearInterval(heartbeatInterval));

server.listen(PORT, () => {
  console.log(`LiteCord sunucusu calisiyor: http://localhost:${PORT}`);
});
