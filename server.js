const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_HISTORY = 50;
const MAX_ROOMS = 30;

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
    res.end(JSON.stringify({ ok: true, textRooms: textRooms.size, voiceRooms: voiceRooms.size }));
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

// Text rooms: name -> { history: Array<ChatMessage>, permanent: boolean }
const textRooms = new Map();
// Voice rooms: name -> { peers: Map<id, PeerInfo>, permanent: boolean }
const voiceRooms = new Map();

function sanitizeRoomName(raw, fallback = 'genel') {
  return (
    String(raw || fallback)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-_çğıöşü]/g, '')
      .slice(0, 24) || fallback
  );
}

function getOrCreateTextRoom(name, permanent = false) {
  let room = textRooms.get(name);
  if (!room) {
    if (textRooms.size >= MAX_ROOMS) {
      for (const [k, r] of textRooms.entries()) {
        if (!r.permanent) {
          textRooms.delete(k);
          break;
        }
      }
    }
    room = { history: [], permanent };
    textRooms.set(name, room);
  }
  return room;
}

function getOrCreateVoiceRoom(name, permanent = false) {
  let room = voiceRooms.get(name);
  if (!room) {
    if (voiceRooms.size >= MAX_ROOMS) {
      for (const [k, r] of voiceRooms.entries()) {
        if (!r.permanent && r.peers.size === 0) {
          voiceRooms.delete(k);
          break;
        }
      }
    }
    room = { peers: new Map(), permanent };
    voiceRooms.set(name, room);
  }
  return room;
}

// Default permanent rooms on the single server
getOrCreateTextRoom('genel', true);
getOrCreateVoiceRoom('genel-sesli', true);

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

function getChannelsSummary() {
  const texts = Array.from(textRooms.keys()).sort((a, b) => {
    if (a === 'genel') return -1;
    if (b === 'genel') return 1;
    return a.localeCompare(b, 'tr');
  });

  const voices = Array.from(voiceRooms.entries())
    .map(([name, r]) => ({
      name,
      peers: Array.from(r.peers.values()).map(serializePeer),
    }))
    .sort((a, b) => {
      if (a.name === 'genel-sesli') return -1;
      if (b.name === 'genel-sesli') return 1;
      return a.name.localeCompare(b.name, 'tr');
    });

  return { textRooms: texts, voiceRooms: voices };
}

function sendJson(ws, payload) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToVoiceRoom(room, payload, excludeId = null) {
  const raw = JSON.stringify(payload);
  for (const [id, peer] of room.peers.entries()) {
    if (id !== excludeId && peer.ws.readyState === peer.ws.OPEN) {
      peer.ws.send(raw);
    }
  }
}

function broadcastToAll(payload) {
  const raw = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) {
      client.send(raw);
    }
  }
}

function broadcastChannelsUpdate() {
  broadcastToAll({ type: 'channels-update', ...getChannelsSummary() });
}

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  const clientId = crypto.randomUUID();
  let clientName = 'Misafir';
  let currentTextRoom = null;
  let currentVoiceRoom = null;
  let isAlive = true;

  ws.on('pong', () => {
    isAlive = true;
  });

  function leaveVoiceRoom(notifyChannels = true) {
    if (!currentVoiceRoom) return;
    const vRoom = voiceRooms.get(currentVoiceRoom);
    if (vRoom) {
      vRoom.peers.delete(clientId);
      broadcastToVoiceRoom(vRoom, { type: 'peer-left', peerId: clientId });
    }
    currentVoiceRoom = null;
    if (notifyChannels) {
      broadcastChannelsUpdate();
    }
  }

  function joinVoiceRoom(roomName, muted, deafened) {
    const targetName = sanitizeRoomName(roomName, 'genel-sesli');
    if (currentVoiceRoom) {
      leaveVoiceRoom(false);
    }

    currentVoiceRoom = targetName;
    const vRoom = getOrCreateVoiceRoom(targetName);
    const peer = {
      id: clientId,
      name: clientName,
      ws,
      muted: Boolean(muted),
      deafened: Boolean(deafened),
      speaking: false,
      screenSharing: false,
    };

    const existingPeers = Array.from(vRoom.peers.values()).map(serializePeer);
    vRoom.peers.set(clientId, peer);

    sendJson(ws, {
      type: 'voice-joined',
      room: targetName,
      peers: existingPeers,
    });

    broadcastToVoiceRoom(
      vRoom,
      {
        type: 'peer-joined',
        peer: serializePeer(peer),
      },
      clientId
    );
    broadcastChannelsUpdate();
  }

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'join-server') {
      clientName = String(msg.name || 'Misafir').trim().slice(0, 24) || 'Misafir';
      const tName = sanitizeRoomName(msg.textRoom, 'genel');
      currentTextRoom = tName;
      const tRoom = getOrCreateTextRoom(tName);

      sendJson(ws, {
        type: 'server-joined',
        selfId: clientId,
        textRoom: tName,
        history: tRoom.history,
        ...getChannelsSummary(),
      });

      const vName = sanitizeRoomName(msg.voiceRoom, 'genel-sesli');
      joinVoiceRoom(vName, msg.muted, msg.deafened);
      return;
    }

    if (msg.type === 'create-text-room') {
      const name = sanitizeRoomName(msg.room, 'yeni-oda');
      getOrCreateTextRoom(name, false);
      broadcastChannelsUpdate();
      return;
    }

    if (msg.type === 'create-voice-room') {
      const name = sanitizeRoomName(msg.room, 'sesli-oda');
      getOrCreateVoiceRoom(name, false);
      broadcastChannelsUpdate();
      return;
    }

    if (msg.type === 'switch-text-room') {
      const tName = sanitizeRoomName(msg.room, 'genel');
      currentTextRoom = tName;
      const tRoom = getOrCreateTextRoom(tName);
      sendJson(ws, {
        type: 'text-room-joined',
        room: tName,
        history: tRoom.history,
      });
      return;
    }

    if (msg.type === 'join-voice') {
      joinVoiceRoom(msg.room, msg.muted, msg.deafened);
      return;
    }

    if (msg.type === 'leave-voice') {
      leaveVoiceRoom(true);
      sendJson(ws, { type: 'voice-left' });
      return;
    }

    if (msg.type === 'chat') {
      if (!currentTextRoom) return;
      const tRoom = textRooms.get(currentTextRoom);
      if (!tRoom) return;
      const text = String(msg.text || '').trim().slice(0, 2000);
      if (!text) return;

      const chatMsg = {
        id: crypto.randomUUID(),
        room: currentTextRoom,
        senderId: clientId,
        senderName: clientName,
        text,
        timestamp: Date.now(),
      };

      tRoom.history.push(chatMsg);
      if (tRoom.history.length > MAX_HISTORY) {
        tRoom.history.shift();
      }

      broadcastToAll({ type: 'chat', message: chatMsg });
      return;
    }

    if (!currentVoiceRoom) return;
    const vRoom = voiceRooms.get(currentVoiceRoom);
    if (!vRoom) return;
    const selfPeer = vRoom.peers.get(clientId);
    if (!selfPeer) return;

    if (msg.type === 'signal') {
      const target = vRoom.peers.get(msg.targetId);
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

      broadcastToVoiceRoom(
        vRoom,
        {
          type: 'peer-state',
          peer: serializePeer(selfPeer),
        },
        clientId
      );
      return;
    }
  });

  function cleanupClient() {
    leaveVoiceRoom(true);
    currentTextRoom = null;
  }

  ws.on('close', cleanupClient);
  ws.on('error', cleanupClient);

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
