(() => {
  'use strict';

  const ICE_CONFIG = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  };

  // DOM Elements
  const lobbyScreen = document.getElementById('lobby-screen');
  const appScreen = document.getElementById('app-screen');
  const joinForm = document.getElementById('join-form');
  const usernameInput = document.getElementById('username-input');
  const joinMutedCheckbox = document.getElementById('join-muted-checkbox');
  const lobbyError = document.getElementById('lobby-error');

  const roomNameLabel = document.getElementById('room-name-label');
  const channelTitleName = document.getElementById('channel-title-name');
  const textRoomListEl = document.getElementById('text-room-list');
  const addTextRoomBtn = document.getElementById('add-text-room-btn');
  const addTextRoomForm = document.getElementById('add-text-room-form');
  const newTextRoomInput = document.getElementById('new-text-room-input');
  const voiceRoomListEl = document.getElementById('voice-room-list');
  const addVoiceRoomBtn = document.getElementById('add-voice-room-btn');
  const addVoiceRoomForm = document.getElementById('add-voice-room-form');
  const newVoiceRoomInput = document.getElementById('new-voice-room-input');
  const leaveVoiceBtn = document.getElementById('leave-voice-btn');
  const voiceStatusDot = document.getElementById('voice-status-dot');
  const selfAvatar = document.getElementById('self-avatar');
  const selfNameLabel = document.getElementById('self-name-label');
  const connectionStatusText = document.getElementById('connection-status-text');

  const muteBtn = document.getElementById('mute-btn');
  const micIconOn = document.getElementById('mic-icon-on');
  const micIconOff = document.getElementById('mic-icon-off');
  const deafenBtn = document.getElementById('deafen-btn');
  const screenBtn = document.getElementById('screen-btn');
  const topScreenBtn = document.getElementById('top-screen-btn');
  const screenQualitySelect = document.getElementById('screen-quality-select');
  const settingsBtn = document.getElementById('settings-btn');
  const settingsModal = document.getElementById('settings-modal');
  const closeSettingsBtn = document.getElementById('close-settings-btn');
  const micSelect = document.getElementById('mic-select');
  const micGainSlider = document.getElementById('mic-gain-slider');
  const micGainLabel = document.getElementById('mic-gain-label');
  const noiseSuppressionCb = document.getElementById('noise-suppression-cb');
  const echoCancellationCb = document.getElementById('echo-cancellation-cb');
  const noiseGateSlider = document.getElementById('noise-gate-slider');
  const noiseGateLabel = document.getElementById('noise-gate-label');
  const micMeterFill = document.getElementById('mic-meter-fill');
  const micGateMarker = document.getElementById('mic-gate-marker');
  const micShortcutBtn = document.getElementById('mic-shortcut-btn');
  const clearShortcutBtn = document.getElementById('clear-shortcut-btn');
  const leaveBtn = document.getElementById('leave-btn');
  const copyInviteBtn = document.getElementById('copy-invite-btn');

  const screenStage = document.getElementById('screen-stage');
  const screenGrid = document.getElementById('screen-grid');
  const chatMessages = document.getElementById('chat-messages');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');
  const audioContainer = document.getElementById('audio-container');
  const toastEl = document.getElementById('toast');

  // App State
  let ws = null;
  let selfId = null;
  let selfName = '';
  let currentTextRoom = 'genel';
  let currentVoiceRoom = null;
  let textRoomsData = ['genel'];
  let voiceRoomsData = [{ name: 'genel-sesli', peers: [] }];
  let rawMicStream = null;
  let localAudioStream = null;
  let localScreenStream = null;
  let muted = false;
  let deafened = false;
  let speaking = false;
  let screenSharing = false;

  // Audio Settings State
  let selectedMicId = localStorage.getItem('litecord_mic_id') || '';
  let micGainPct = Number(localStorage.getItem('litecord_mic_gain') ?? 100);
  let noiseSuppression = localStorage.getItem('litecord_ns') !== 'false';
  let echoCancellation = localStorage.getItem('litecord_ec') !== 'false';
  let noiseGateThreshold = Number(localStorage.getItem('litecord_noise_gate') ?? 16);

  function updateNoiseGateUI() {
    noiseGateSlider.value = String(noiseGateThreshold);
    const pct = (noiseGateThreshold / 60) * 100;
    micGateMarker.style.left = `${pct}%`;
    micGateMarker.style.display = noiseGateThreshold > 0 ? 'block' : 'none';
    if (noiseGateThreshold === 0) {
      noiseGateLabel.textContent = 'Kapalı';
    } else if (noiseGateThreshold <= 12) {
      noiseGateLabel.textContent = `Düşük (${noiseGateThreshold})`;
    } else if (noiseGateThreshold <= 24) {
      noiseGateLabel.textContent = `Orta (${noiseGateThreshold})`;
    } else {
      noiseGateLabel.textContent = `Güçlü (${noiseGateThreshold})`;
    }
  }
  updateNoiseGateUI();

  const DEFAULT_SHORTCUT = { code: 'KeyM', alt: true, ctrl: false, shift: false, label: 'Alt + M' };
  let micShortcut = DEFAULT_SHORTCUT;
  try {
    const savedSc = localStorage.getItem('litecord_mic_shortcut');
    if (savedSc !== null) {
      micShortcut = JSON.parse(savedSc);
    }
  } catch {}
  let recordingShortcut = false;

  function updateShortcutUI() {
    if (recordingShortcut) {
      micShortcutBtn.textContent = 'Tuşa basın... (İptal: Esc)';
      micShortcutBtn.classList.add('recording');
    } else {
      micShortcutBtn.classList.remove('recording');
      micShortcutBtn.textContent = micShortcut ? micShortcut.label : 'Atanmadı';
    }
    muteBtn.title = micShortcut
      ? `Mikrofonu Kapat / Aç (${micShortcut.label})`
      : 'Mikrofonu Kapat / Aç';
  }
  updateShortcutUI();

  micGainSlider.value = String(micGainPct);
  micGainLabel.textContent = `%${micGainPct}`;
  noiseSuppressionCb.checked = noiseSuppression;
  echoCancellationCb.checked = echoCancellation;

  // peerId -> { info, pc, makingOffer, ignoreOffer, audioEl, gainNode, volume, screenTrackSenders }
  const peers = new Map();
  let vadInterval = null;
  let audioContext = null;
  let micGainNode = null;
  let noiseGateNode = null;
  let highPassNode = null;
  let lowPassNode = null;
  let compressorNode = null;
  let micAnalyserNode = null;
  let micDestNode = null;
  let micSourceNode = null;
  let gateOpen = false;
  let gateHoldUntil = 0;
  let toastTimer = null;

  function getAudioContext() {
    if (!audioContext) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioContext = new AudioCtx();
    }
    if (audioContext.state === 'suspended') {
      audioContext.resume().catch(() => {});
    }
    return audioContext;
  }

  function getSavedUserVolume(name) {
    const raw = localStorage.getItem(`litecord_vol_${name}`);
    const n = raw === null ? 100 : Number(raw);
    return Number.isFinite(n) ? Math.max(0, Math.min(200, n)) : 100;
  }

  function setSavedUserVolume(name, vol) {
    localStorage.setItem(`litecord_vol_${name}`, String(vol));
  }

  // Init from localStorage & URL
  usernameInput.value = localStorage.getItem('litecord_name') || '';
  const urlParams = new URLSearchParams(window.location.search);
  const initialVoiceRoom = urlParams.get('oda') || 'genel-sesli';

  function renderTextRoomList() {
    textRoomListEl.innerHTML = '';
    for (const rName of textRoomsData) {
      const li = document.createElement('li');
      li.className = 'room-item' + (rName === currentTextRoom ? ' active' : '');

      const left = document.createElement('div');
      left.className = 'room-item-name';

      const hash = document.createElement('span');
      hash.className = 'room-item-hash';
      hash.textContent = '#';

      const nameSpan = document.createElement('span');
      nameSpan.textContent = rName;

      left.appendChild(hash);
      left.appendChild(nameSpan);
      li.appendChild(left);

      li.addEventListener('click', () => {
        if (rName !== currentTextRoom) {
          sendWs({ type: 'switch-text-room', room: rName });
        }
      });

      textRoomListEl.appendChild(li);
    }
  }

  function renderVoiceRoomList() {
    voiceRoomListEl.innerHTML = '';
    for (const vr of voiceRoomsData) {
      const block = document.createElement('li');
      block.className = 'voice-room-block';

      const row = document.createElement('div');
      row.className = 'room-item' + (vr.name === currentVoiceRoom ? ' active' : '');

      const left = document.createElement('div');
      left.className = 'room-item-name';

      const icon = document.createElement('span');
      icon.className = 'room-item-hash';
      icon.textContent = '🔊';

      const nameSpan = document.createElement('span');
      nameSpan.textContent = vr.name;

      left.appendChild(icon);
      left.appendChild(nameSpan);

      const badge = document.createElement('span');
      badge.className = 'count-badge';
      badge.textContent = String(vr.peers.length);

      row.appendChild(left);
      row.appendChild(badge);

      row.addEventListener('click', () => {
        if (vr.name !== currentVoiceRoom) {
          switchVoiceRoom(vr.name);
        }
      });

      block.appendChild(row);

      if (vr.peers.length > 0) {
        const ul = document.createElement('ul');
        ul.className = 'voice-room-members';
        for (const p of vr.peers) {
          const isSelf = p.id === selfId;
          const m = isSelf
            ? { id: selfId, name: `${selfName} (Sen)`, muted, deafened, speaking, screenSharing }
            : p;

          const wrap = document.createElement('li');
          wrap.className = 'member-item-wrap';
          wrap.dataset.peerId = m.id;

          const mRow = document.createElement('div');
          mRow.className = 'member-item';

          const mLeft = document.createElement('div');
          mLeft.className = 'member-left';

          const av = document.createElement('div');
          av.className = 'avatar' + (m.speaking && !m.muted ? ' speaking' : '');
          av.textContent = getInitial(m.name);

          const mName = document.createElement('span');
          mName.className = 'member-name';
          mName.textContent = m.name;

          mLeft.appendChild(av);
          mLeft.appendChild(mName);

          const badges = document.createElement('div');
          badges.className = 'member-badges';
          renderMemberBadges(badges, m);

          mRow.appendChild(mLeft);
          mRow.appendChild(badges);
          wrap.appendChild(mRow);

          if (!isSelf && vr.name === currentVoiceRoom) {
            const peerObj = peers.get(m.id);
            const currentVol = peerObj ? peerObj.volume : getSavedUserVolume(m.name);

            const volRow = document.createElement('div');
            volRow.className = 'member-vol-row';

            const volSlider = document.createElement('input');
            volSlider.type = 'range';
            volSlider.min = '0';
            volSlider.max = '200';
            volSlider.value = String(currentVol);
            volSlider.className = 'member-vol-slider';
            volSlider.title = `${m.name} ses seviyesi`;

            const volLabel = document.createElement('span');
            volLabel.className = 'member-vol-label';
            volLabel.textContent = `%${currentVol}`;

            volSlider.addEventListener('input', () => {
              const val = Number(volSlider.value);
              volLabel.textContent = `%${val}`;
              setSavedUserVolume(m.name, val);
              const po = peers.get(m.id);
              if (po) {
                po.volume = val;
                if (po.gainNode) {
                  po.gainNode.gain.value = deafened ? 0 : val / 100;
                } else if (po.audioEl) {
                  po.audioEl.volume = Math.min(1, val / 100);
                }
              }
            });

            volRow.appendChild(volSlider);
            volRow.appendChild(volLabel);
            wrap.appendChild(volRow);
          }

          ul.appendChild(wrap);
        }
        block.appendChild(ul);
      }

      voiceRoomListEl.appendChild(block);
    }
  }

  function switchVoiceRoom(targetVoiceRoom) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    stopScreenShare();
    for (const id of Array.from(peers.keys())) {
      removePeer(id);
    }
    sendWs({
      type: 'join-voice',
      room: targetVoiceRoom,
      muted,
      deafened,
    });
  }

  leaveVoiceBtn.addEventListener('click', () => {
    if (!currentVoiceRoom) return;
    stopScreenShare();
    for (const id of Array.from(peers.keys())) {
      removePeer(id);
    }
    sendWs({ type: 'leave-voice' });
  });

  addTextRoomBtn.addEventListener('click', () => {
    const willShow = addTextRoomForm.classList.contains('hidden');
    addTextRoomForm.classList.toggle('hidden');
    if (willShow) {
      newTextRoomInput.value = '';
      newTextRoomInput.focus();
    }
  });

  addTextRoomForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = newTextRoomInput.value
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-_çğıöşü]/g, '');
    if (!raw) return;
    addTextRoomForm.classList.add('hidden');
    newTextRoomInput.value = '';
    sendWs({ type: 'create-text-room', room: raw });
    sendWs({ type: 'switch-text-room', room: raw });
  });

  addVoiceRoomBtn.addEventListener('click', () => {
    const willShow = addVoiceRoomForm.classList.contains('hidden');
    addVoiceRoomForm.classList.toggle('hidden');
    if (willShow) {
      newVoiceRoomInput.value = '';
      newVoiceRoomInput.focus();
    }
  });

  addVoiceRoomForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = newVoiceRoomInput.value
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-_çğıöşü]/g, '');
    if (!raw) return;
    addVoiceRoomForm.classList.add('hidden');
    newVoiceRoomInput.value = '';
    sendWs({ type: 'create-voice-room', room: raw });
    switchVoiceRoom(raw);
  });

  function showToast(text) {
    toastEl.textContent = text;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
  }

  function showLobbyError(text) {
    lobbyError.textContent = text;
    lobbyError.classList.remove('hidden');
  }

  function getInitial(name) {
    return (name || '?').trim().charAt(0).toUpperCase();
  }

  function formatTime(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  }

  function renderTextWithLinks(container, text) {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const parts = text.split(urlRegex);
    for (const part of parts) {
      if (urlRegex.test(part)) {
        const a = document.createElement('a');
        a.href = part;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = part;
        container.appendChild(a);
      } else {
        container.appendChild(document.createTextNode(part));
      }
      urlRegex.lastIndex = 0;
    }
  }

  function appendSystemMessage(text) {
    const div = document.createElement('div');
    div.className = 'chat-msg system';
    div.textContent = `• ${text}`;
    chatMessages.appendChild(div);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  function appendChatMessage(msg) {
    const row = document.createElement('div');
    row.className = 'chat-msg';

    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = getInitial(msg.senderName);

    const body = document.createElement('div');
    body.className = 'chat-msg-body';

    const header = document.createElement('div');
    header.className = 'chat-msg-header';

    const sender = document.createElement('span');
    sender.className = 'chat-sender';
    sender.textContent = msg.senderName;

    const time = document.createElement('span');
    time.className = 'chat-time';
    time.textContent = formatTime(msg.timestamp);

    header.appendChild(sender);
    header.appendChild(time);

    const textEl = document.createElement('div');
    textEl.className = 'chat-text';
    renderTextWithLinks(textEl, msg.text);

    body.appendChild(header);
    body.appendChild(textEl);

    row.appendChild(avatar);
    row.appendChild(body);
    chatMessages.appendChild(row);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  function renderMemberBadges(badgesEl, m) {
    badgesEl.innerHTML = '';
    if (m.screenSharing) {
      const s = document.createElement('span');
      s.className = 'badge-screen';
      s.textContent = 'EKRAN';
      badgesEl.appendChild(s);
    }
    if (m.deafened) {
      const d = document.createElement('span');
      d.className = 'badge-muted';
      d.textContent = '🔇';
      d.title = 'Sağırlaştırılmış';
      badgesEl.appendChild(d);
    } else if (m.muted) {
      const mu = document.createElement('span');
      mu.className = 'badge-muted';
      mu.textContent = '🎙️×';
      mu.title = 'Mikrofon Kapalı';
      badgesEl.appendChild(mu);
    }
  }

  function updateVoiceStatusUI() {
    if (currentVoiceRoom) {
      connectionStatusText.textContent = `Ses Bağlı: ${currentVoiceRoom}`;
      voiceStatusDot.classList.add('connected');
      leaveVoiceBtn.classList.remove('hidden');
    } else {
      connectionStatusText.textContent = 'Sesli odada değilsin';
      voiceStatusDot.classList.remove('connected');
      leaveVoiceBtn.classList.add('hidden');
    }
  }

  function renderMemberList() {
    selfAvatar.className = 'avatar' + (speaking && !muted ? ' speaking' : '');

    // Update active voice room members in-place (keeps volume slider drag smooth)
    const selfState = {
      id: selfId,
      muted,
      deafened,
      speaking,
      screenSharing,
    };

    const wraps = voiceRoomListEl.querySelectorAll('.member-item-wrap');
    for (const wrap of wraps) {
      const pid = wrap.dataset.peerId;
      let m = null;
      if (pid === selfId) {
        m = selfState;
      } else {
        const p = peers.get(pid);
        if (p) m = p.info;
      }
      if (!m) continue;
      const av = wrap.querySelector('.avatar');
      const badges = wrap.querySelector('.member-badges');
      if (av) av.className = 'avatar' + (m.speaking && !m.muted ? ' speaking' : '');
      if (badges) renderMemberBadges(badges, m);
    }
  }

  function updateControlButtons() {
    muteBtn.classList.toggle('active-red', muted);
    micIconOn.classList.toggle('hidden', muted);
    micIconOff.classList.toggle('hidden', !muted);

    deafenBtn.classList.toggle('active-red', deafened);

    screenBtn.classList.toggle('active-green', screenSharing);
    topScreenBtn.classList.toggle('sharing', screenSharing);
    topScreenBtn.textContent = screenSharing ? 'Paylaşımı Durdur' : 'Ekran Paylaş';
  }

  function sendWs(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function broadcastState() {
    sendWs({
      type: 'state',
      muted,
      deafened,
      speaking,
      screenSharing,
    });
    renderMemberList();
  }

  // Voice Activity Detection, Noise Gate & Live Meter (lightweight)
  function startVAD(analyser) {
    stopVAD();
    try {
      const ctx = getAudioContext();
      const timeData = new Uint8Array(analyser.fftSize);
      vadInterval = setInterval(() => {
        if (muted || deafened) {
          if (gateOpen && noiseGateNode) {
            gateOpen = false;
            noiseGateNode.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
          }
          if (speaking) {
            speaking = false;
            broadcastState();
          }
          if (!settingsModal.classList.contains('hidden')) {
            micMeterFill.style.width = '0%';
            micMeterFill.classList.remove('open');
          }
          return;
        }

        analyser.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const v = (timeData[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        // Scale RMS (0..1) into 0..60 range for intuitive threshold matching
        const level = Math.min(60, Math.round(rms * 220));
        const now = performance.now();

        if (noiseGateThreshold === 0) {
          gateOpen = true;
          if (noiseGateNode) {
            noiseGateNode.gain.setTargetAtTime(1, ctx.currentTime, 0.015);
          }
        } else {
          if (level >= noiseGateThreshold) {
            gateOpen = true;
            gateHoldUntil = now + 260;
          } else if (gateOpen && now > gateHoldUntil && level < noiseGateThreshold * 0.75) {
            gateOpen = false;
          }
          if (noiseGateNode) {
            noiseGateNode.gain.setTargetAtTime(
              gateOpen ? 1 : 0,
              ctx.currentTime,
              gateOpen ? 0.012 : 0.06
            );
          }
        }

        if (!settingsModal.classList.contains('hidden')) {
          micMeterFill.style.width = `${Math.min(100, (level / 60) * 100)}%`;
          micMeterFill.classList.toggle('open', gateOpen);
        }

        const nowSpeaking = noiseGateThreshold > 0 ? gateOpen : level > 10;
        if (nowSpeaking !== speaking) {
          speaking = nowSpeaking;
          broadcastState();
        }
      }, 40);
    } catch {
      // Ignore if AudioContext unavailable
    }
  }

  function stopVAD() {
    if (vadInterval) {
      clearInterval(vadInterval);
      vadInterval = null;
    }
  }

  async function populateMicDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput');
      micSelect.innerHTML = '';
      if (mics.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Mikrofon bulunamadı';
        micSelect.appendChild(opt);
        return;
      }
      mics.forEach((d, idx) => {
        const opt = document.createElement('option');
        opt.value = d.deviceId;
        opt.textContent = d.label || `Mikrofon ${idx + 1}`;
        if (d.deviceId === selectedMicId) opt.selected = true;
        micSelect.appendChild(opt);
      });
    } catch {
      // Ignore
    }
  }

  async function acquireLocalMic(replaceInPeers = false) {
    if (rawMicStream) {
      for (const t of rawMicStream.getTracks()) t.stop();
      rawMicStream = null;
    }
    if (micSourceNode) {
      try { micSourceNode.disconnect(); } catch {}
      micSourceNode = null;
    }

    const audioConstraints = {
      echoCancellation,
      noiseSuppression,
      // Disable AGC when noise suppression is active so browser doesn't boost fan/room hiss in silence
      autoGainControl: !noiseSuppression,
    };
    if (selectedMicId) {
      audioConstraints.deviceId = { exact: selectedMicId };
    }

    try {
      rawMicStream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: false,
      });
    } catch {
      if (selectedMicId) {
        // Fallback to default device if saved device is unavailable
        selectedMicId = '';
        localStorage.removeItem('litecord_mic_id');
        delete audioConstraints.deviceId;
        rawMicStream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: false,
        });
      } else {
        throw new Error('Mikrofon izni alınamadı');
      }
    }

    const ctx = getAudioContext();
    micSourceNode = ctx.createMediaStreamSource(rawMicStream);

    if (!highPassNode) {
      highPassNode = ctx.createBiquadFilter();
      highPassNode.type = 'highpass';
      highPassNode.Q.value = 0.7;
    }
    highPassNode.frequency.value = noiseSuppression ? 90 : 20;

    if (!lowPassNode) {
      lowPassNode = ctx.createBiquadFilter();
      lowPassNode.type = 'lowpass';
      lowPassNode.Q.value = 0.7;
    }
    lowPassNode.frequency.value = noiseSuppression ? 7500 : 20000;

    if (!micGainNode) {
      micGainNode = ctx.createGain();
    }
    micGainNode.gain.value = micGainPct / 100;

    if (!micAnalyserNode) {
      micAnalyserNode = ctx.createAnalyser();
      micAnalyserNode.fftSize = 512;
    }

    if (!noiseGateNode) {
      noiseGateNode = ctx.createGain();
      noiseGateNode.gain.value = noiseGateThreshold === 0 ? 1 : 0;
    }

    if (!compressorNode) {
      compressorNode = ctx.createDynamicsCompressor();
      compressorNode.threshold.value = -18;
      compressorNode.knee.value = 18;
      compressorNode.ratio.value = 4;
      compressorNode.attack.value = 0.005;
      compressorNode.release.value = 0.15;
    }

    if (!micDestNode) {
      micDestNode = ctx.createMediaStreamDestination();
    }

    // Chain: micSource -> highPass -> lowPass -> micGain -> analyser + noiseGate -> compressor -> micDest
    micSourceNode.connect(highPassNode);
    highPassNode.connect(lowPassNode);
    lowPassNode.connect(micGainNode);
    micGainNode.connect(micAnalyserNode);
    micGainNode.connect(noiseGateNode);
    noiseGateNode.connect(compressorNode);
    compressorNode.connect(micDestNode);

    localAudioStream = micDestNode.stream;
    const newTrack = localAudioStream.getAudioTracks()[0];
    if (newTrack) {
      newTrack.enabled = !muted && !deafened;
    }

    startVAD(micAnalyserNode);
    await populateMicDevices();

    if (replaceInPeers && newTrack) {
      for (const peerObj of peers.values()) {
        const sender = peerObj.pc
          .getSenders()
          .find((s) => s.track && s.track.kind === 'audio' && !peerObj.screenTrackSenders.includes(s));
        if (sender) {
          await sender.replaceTrack(newTrack).catch(() => {});
        } else {
          peerObj.pc.addTrack(newTrack, localAudioStream);
        }
      }
    }
  }

  // Screen Share Stage Management
  function updateScreenStageVisibility() {
    const hasCards = screenGrid.children.length > 0;
    screenStage.classList.toggle('hidden', !hasCards);
  }

  function addOrUpdateScreenCard(id, label, stream, isLocal) {
    let card = document.getElementById(`screen-card-${id}`);
    if (!card) {
      card = document.createElement('div');
      card.className = 'screen-card';
      card.id = `screen-card-${id}`;

      const video = document.createElement('video');
      video.autoplay = true;
      video.playsInline = true;
      if (isLocal) video.muted = true;

      const overlay = document.createElement('div');
      overlay.className = 'screen-overlay';

      const nameEl = document.createElement('span');
      nameEl.textContent = `${label} — Ekran Paylaşımı`;

      const btns = document.createElement('div');
      btns.className = 'screen-overlay-btns';

      const fsBtn = document.createElement('button');
      fsBtn.type = 'button';
      fsBtn.className = 'screen-mini-btn';
      fsBtn.textContent = 'Tam Ekran';
      fsBtn.addEventListener('click', () => {
        if (card.requestFullscreen) {
          if (document.fullscreenElement) {
            document.exitFullscreen();
          } else {
            card.requestFullscreen().catch(() => {});
          }
        }
      });

      btns.appendChild(fsBtn);
      overlay.appendChild(nameEl);
      overlay.appendChild(btns);

      card.appendChild(video);
      card.appendChild(overlay);
      screenGrid.appendChild(card);
    }

    const videoEl = card.querySelector('video');
    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }
    if (!isLocal) {
      videoEl.muted = deafened;
    }

    updateScreenStageVisibility();
    return card;
  }

  function removeScreenCard(id) {
    const card = document.getElementById(`screen-card-${id}`);
    if (card) {
      const video = card.querySelector('video');
      if (video) video.srcObject = null;
      card.remove();
    }
    updateScreenStageVisibility();
  }

  // WebRTC Peer Connection (Perfect Negotiation)
  function createPeerConnection(peerInfo) {
    const polite = selfId < peerInfo.id;
    const pc = new RTCPeerConnection(ICE_CONFIG);

    const peerObj = {
      info: peerInfo,
      pc,
      polite,
      makingOffer: false,
      ignoreOffer: false,
      audioEl: null,
      gainNode: null,
      audioSource: null,
      volume: getSavedUserVolume(peerInfo.name),
      screenTrackSenders: [],
    };
    peers.set(peerInfo.id, peerObj);

    // Attach local mic tracks
    if (localAudioStream) {
      for (const track of localAudioStream.getAudioTracks()) {
        pc.addTrack(track, localAudioStream);
      }
    }

    // Attach local screen share tracks if already sharing
    if (localScreenStream) {
      for (const track of localScreenStream.getTracks()) {
        const sender = pc.addTrack(track, localScreenStream);
        peerObj.screenTrackSenders.push(sender);
      }
    }

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) {
        sendWs({
          type: 'signal',
          targetId: peerInfo.id,
          data: { candidate },
        });
      }
    };

    pc.onnegotiationneeded = async () => {
      try {
        peerObj.makingOffer = true;
        await pc.setLocalDescription();
        sendWs({
          type: 'signal',
          targetId: peerInfo.id,
          data: { description: pc.localDescription },
        });
      } catch (err) {
        console.error('Negotiation error:', err);
      } finally {
        peerObj.makingOffer = false;
      }
    };

    pc.ontrack = ({ track, streams }) => {
      const stream = streams[0] || new MediaStream([track]);

      if (track.kind === 'video') {
        addOrUpdateScreenCard(peerInfo.id, peerInfo.name, stream, false);
        track.onended = () => removeScreenCard(peerInfo.id);
      } else if (track.kind === 'audio') {
        // Screen audio comes inside a stream that also has a video track;
        // let the <video> element play screen audio to avoid duplicate audio.
        if (stream.getVideoTracks().length > 0) return;

        if (!peerObj.audioEl) {
          const audio = document.createElement('audio');
          audio.autoplay = true;
          audioContainer.appendChild(audio);
          peerObj.audioEl = audio;
        }
        peerObj.audioEl.srcObject = stream;

        // Use GainNode for 0-200% per-user volume control
        try {
          const ctx = getAudioContext();
          if (peerObj.audioSource) {
            peerObj.audioSource.disconnect();
          }
          peerObj.audioSource = ctx.createMediaStreamSource(stream);
          if (!peerObj.gainNode) {
            peerObj.gainNode = ctx.createGain();
            peerObj.gainNode.connect(ctx.destination);
          }
          peerObj.audioSource.connect(peerObj.gainNode);
          peerObj.gainNode.gain.value = deafened ? 0 : peerObj.volume / 100;
          peerObj.audioEl.muted = true;
        } catch {
          peerObj.audioEl.muted = deafened;
          peerObj.audioEl.volume = Math.min(1, peerObj.volume / 100);
        }
      }
    };

    return peerObj;
  }

  async function handleSignal(fromId, data) {
    const peerObj = peers.get(fromId);
    if (!peerObj) return;
    const { pc, polite } = peerObj;

    try {
      if (data.description) {
        const offerCollision =
          data.description.type === 'offer' &&
          (peerObj.makingOffer || pc.signalingState !== 'stable');

        peerObj.ignoreOffer = !polite && offerCollision;
        if (peerObj.ignoreOffer) return;

        await pc.setRemoteDescription(data.description);
        if (data.description.type === 'offer') {
          await pc.setLocalDescription();
          sendWs({
            type: 'signal',
            targetId: fromId,
            data: { description: pc.localDescription },
          });
        }
      } else if (data.candidate) {
        try {
          await pc.addIceCandidate(data.candidate);
        } catch (err) {
          if (!peerObj.ignoreOffer) throw err;
        }
      }
    } catch (err) {
      console.error('Signal handling error:', err);
    }
  }

  function removePeer(peerId) {
    const peerObj = peers.get(peerId);
    if (!peerObj) return;
    peerObj.pc.close();
    if (peerObj.audioSource) {
      try { peerObj.audioSource.disconnect(); } catch {}
    }
    if (peerObj.gainNode) {
      try { peerObj.gainNode.disconnect(); } catch {}
    }
    if (peerObj.audioEl) {
      peerObj.audioEl.srcObject = null;
      peerObj.audioEl.remove();
    }
    removeScreenCard(peerId);
    peers.delete(peerId);
    renderMemberList();
  }

  // Screen Share Toggle
  function getScreenConstraints() {
    const val = screenQualitySelect.value;
    if (val === '1080p60') {
      return { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60, max: 60 } };
    }
    if (val === '1080p30') {
      return { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } };
    }
    return { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
  }

  async function startScreenShare() {
    try {
      localScreenStream = await navigator.mediaDevices.getDisplayMedia({
        video: getScreenConstraints(),
        audio: true,
      });
    } catch {
      showToast('Ekran paylaşımı iptal edildi.');
      return;
    }

    screenSharing = true;
    updateControlButtons();
    addOrUpdateScreenCard('self', selfName, localScreenStream, true);

    const videoTrack = localScreenStream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.onended = () => stopScreenShare();
    }

    for (const peerObj of peers.values()) {
      for (const track of localScreenStream.getTracks()) {
        const sender = peerObj.pc.addTrack(track, localScreenStream);
        peerObj.screenTrackSenders.push(sender);
      }
    }

    broadcastState();
    appendSystemMessage('Ekran paylaşımı başlattın.');
  }

  function stopScreenShare() {
    if (!localScreenStream) return;

    for (const peerObj of peers.values()) {
      for (const sender of peerObj.screenTrackSenders) {
        try {
          peerObj.pc.removeTrack(sender);
        } catch {}
      }
      peerObj.screenTrackSenders = [];
    }

    for (const track of localScreenStream.getTracks()) {
      track.stop();
    }
    localScreenStream = null;
    screenSharing = false;
    removeScreenCard('self');
    updateControlButtons();
    broadcastState();
    appendSystemMessage('Ekran paylaşımı durduruldu.');
  }

  // Join Room Flow
  joinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    lobbyError.classList.add('hidden');

    const name = usernameInput.value.trim();
    if (!name) {
      showLobbyError('Lütfen geçerli bir kullanıcı adı gir.');
      return;
    }

    localStorage.setItem('litecord_name', name);

    selfName = name;
    currentTextRoom = 'genel';
    currentVoiceRoom = initialVoiceRoom;
    muted = joinMutedCheckbox.checked;
    deafened = false;
    speaking = false;
    screenSharing = false;

    try {
      await acquireLocalMic(false);
    } catch {
      showToast('Mikrofon izni alınamadı — sadece dinleme ve yazı modundasın.');
      muted = true;
    }

    connectWebSocket();
  });

  function connectWebSocket() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}`);

    ws.onopen = () => {
      sendWs({
        type: 'join-server',
        name: selfName,
        textRoom: currentTextRoom,
        voiceRoom: currentVoiceRoom,
        muted,
        deafened,
      });
    };

    ws.onmessage = async (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'server-joined') {
        selfId = msg.selfId;
        currentTextRoom = msg.textRoom;
        textRoomsData = msg.textRooms || ['genel'];
        voiceRoomsData = msg.voiceRooms || [];

        lobbyScreen.classList.add('hidden');
        appScreen.classList.remove('hidden');

        roomNameLabel.textContent = 'LiteCord Sunucusu';
        channelTitleName.textContent = currentTextRoom;
        chatInput.placeholder = `#${currentTextRoom} odasına mesaj gönder...`;
        selfNameLabel.textContent = selfName;
        selfAvatar.textContent = getInitial(selfName);
        chatMessages.innerHTML = '';
        updateControlButtons();

        renderTextRoomList();
        renderVoiceRoomList();

        for (const histMsg of msg.history || []) {
          appendChatMessage(histMsg);
        }
        appendSystemMessage(`Sunucuya katıldın. (#${currentTextRoom})`);
        return;
      }

      if (msg.type === 'text-room-joined') {
        currentTextRoom = msg.room;
        channelTitleName.textContent = currentTextRoom;
        chatInput.placeholder = `#${currentTextRoom} odasına mesaj gönder...`;
        chatMessages.innerHTML = '';
        renderTextRoomList();
        for (const histMsg of msg.history || []) {
          appendChatMessage(histMsg);
        }
        appendSystemMessage(`#${currentTextRoom} metin odasına geçtin.`);
        return;
      }

      if (msg.type === 'voice-joined') {
        currentVoiceRoom = msg.room;
        updateVoiceStatusUI();
        for (const peerInfo of msg.peers || []) {
          createPeerConnection(peerInfo);
        }
        renderVoiceRoomList();
        appendSystemMessage(`"${currentVoiceRoom}" sesli odasına bağlandın.`);
        return;
      }

      if (msg.type === 'voice-left') {
        currentVoiceRoom = null;
        updateVoiceStatusUI();
        renderVoiceRoomList();
        appendSystemMessage('Sesli odadan ayrıldın.');
        return;
      }

      if (msg.type === 'channels-update') {
        textRoomsData = msg.textRooms || textRoomsData;
        voiceRoomsData = msg.voiceRooms || voiceRoomsData;
        renderTextRoomList();
        renderVoiceRoomList();
        return;
      }

      if (msg.type === 'peer-joined') {
        createPeerConnection(msg.peer);
        renderVoiceRoomList();
        appendSystemMessage(`${msg.peer.name} sesli odaya katıldı.`);
        return;
      }

      if (msg.type === 'peer-left') {
        const p = peers.get(msg.peerId);
        const leftName = p ? p.info.name : 'Bir kullanıcı';
        removePeer(msg.peerId);
        renderVoiceRoomList();
        appendSystemMessage(`${leftName} sesli odadan ayrıldı.`);
        return;
      }

      if (msg.type === 'peer-state') {
        const p = peers.get(msg.peer.id);
        if (p) {
          p.info = msg.peer;
          if (!msg.peer.screenSharing) {
            removeScreenCard(msg.peer.id);
          }
          renderMemberList();
        }
        return;
      }

      if (msg.type === 'signal') {
        await handleSignal(msg.fromId, msg.data);
        return;
      }

      if (msg.type === 'chat') {
        if (!msg.message.room || msg.message.room === currentTextRoom) {
          appendChatMessage(msg.message);
        }
      }
    };

    ws.onclose = () => {
      connectionStatusText.textContent = 'Bağlantı kesildi';
    };

    ws.onerror = () => {
      showLobbyError('Sunucuya bağlanılamadı.');
    };
  }

  // Controls
  muteBtn.addEventListener('click', () => {
    muted = !muted;
    if (localAudioStream) {
      for (const track of localAudioStream.getAudioTracks()) {
        track.enabled = !muted && !deafened;
      }
    }
    if (muted) speaking = false;
    updateControlButtons();
    broadcastState();
  });

  deafenBtn.addEventListener('click', () => {
    deafened = !deafened;
    if (deafened) {
      muted = true;
      speaking = false;
    }
    if (localAudioStream) {
      for (const track of localAudioStream.getAudioTracks()) {
        track.enabled = !muted && !deafened;
      }
    }
    for (const p of peers.values()) {
      if (p.gainNode) {
        p.gainNode.gain.value = deafened ? 0 : p.volume / 100;
      } else if (p.audioEl) {
        p.audioEl.muted = deafened;
      }
      const card = document.getElementById(`screen-card-${p.info.id}`);
      if (card) {
        const v = card.querySelector('video');
        if (v) v.muted = deafened;
      }
    }
    updateControlButtons();
    broadcastState();
  });

  function toggleScreenShare() {
    if (screenSharing) {
      stopScreenShare();
    } else {
      startScreenShare();
    }
  }

  screenBtn.addEventListener('click', toggleScreenShare);
  topScreenBtn.addEventListener('click', toggleScreenShare);

  copyInviteBtn.addEventListener('click', async () => {
    const inviteUrl = currentVoiceRoom
      ? `${location.origin}/?oda=${encodeURIComponent(currentVoiceRoom)}`
      : location.origin;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      showToast('Davet linki kopyalandı!');
    } catch {
      showToast(inviteUrl);
    }
  });

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (!text) return;
    sendWs({ type: 'chat', text });
    chatInput.value = '';
  });

  function leaveRoom() {
    stopScreenShare();
    stopVAD();
    if (rawMicStream) {
      for (const t of rawMicStream.getTracks()) t.stop();
      rawMicStream = null;
    }
    if (localAudioStream) {
      for (const t of localAudioStream.getTracks()) t.stop();
      localAudioStream = null;
    }
    for (const id of Array.from(peers.keys())) {
      removePeer(id);
    }
    if (ws) {
      ws.close();
      ws = null;
    }
    settingsModal.classList.add('hidden');
    appScreen.classList.add('hidden');
    lobbyScreen.classList.remove('hidden');
  }

  leaveBtn.addEventListener('click', leaveRoom);

  // Settings Modal Events
  settingsBtn.addEventListener('click', async () => {
    await populateMicDevices();
    settingsModal.classList.remove('hidden');
  });

  closeSettingsBtn.addEventListener('click', () => {
    recordingShortcut = false;
    updateShortcutUI();
    settingsModal.classList.add('hidden');
  });

  settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) {
      recordingShortcut = false;
      updateShortcutUI();
      settingsModal.classList.add('hidden');
    }
  });

  micShortcutBtn.addEventListener('click', () => {
    recordingShortcut = !recordingShortcut;
    updateShortcutUI();
  });

  clearShortcutBtn.addEventListener('click', () => {
    recordingShortcut = false;
    micShortcut = null;
    localStorage.setItem('litecord_mic_shortcut', JSON.stringify(null));
    updateShortcutUI();
    showToast('Mikrofon kısayolu temizlendi.');
  });

  function formatKeyCode(code) {
    if (code.startsWith('Key')) return code.slice(3);
    if (code.startsWith('Digit')) return code.slice(5);
    if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
    if (code === 'Space') return 'Space';
    if (code === 'Backquote') return '"';
    return code;
  }

  window.addEventListener('keydown', (e) => {
    if (recordingShortcut) {
      e.preventDefault();
      e.stopPropagation();

      if (e.code === 'Escape') {
        recordingShortcut = false;
        updateShortcutUI();
        return;
      }

      const modCodes = new Set([
        'ControlLeft', 'ControlRight',
        'ShiftLeft', 'ShiftRight',
        'AltLeft', 'AltRight',
        'MetaLeft', 'MetaRight',
      ]);
      if (modCodes.has(e.code)) return;

      const parts = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');
      parts.push(formatKeyCode(e.code));

      micShortcut = {
        code: e.code,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        shift: e.shiftKey,
        label: parts.join(' + '),
      };
      localStorage.setItem('litecord_mic_shortcut', JSON.stringify(micShortcut));
      recordingShortcut = false;
      updateShortcutUI();
      showToast(`Kısayol ayarlandı: ${micShortcut.label}`);
      return;
    }

    if (!micShortcut) return;
    if (appScreen.classList.contains('hidden')) return;
    if (!settingsModal.classList.contains('hidden')) return;

    const tag = document.activeElement ? document.activeElement.tagName : '';
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (isTyping && !micShortcut.ctrl && !micShortcut.alt) return;

    if (
      e.code === micShortcut.code &&
      e.ctrlKey === micShortcut.ctrl &&
      e.altKey === micShortcut.alt &&
      e.shiftKey === micShortcut.shift
    ) {
      e.preventDefault();
      muteBtn.click();
      showToast(muted ? 'Mikrofon kapatıldı' : 'Mikrofon açıldı');
    }
  });

  micSelect.addEventListener('change', async () => {
    selectedMicId = micSelect.value;
    localStorage.setItem('litecord_mic_id', selectedMicId);
    try {
      await acquireLocalMic(true);
      showToast('Mikrofon değiştirildi.');
    } catch {
      showToast('Seçilen mikrofon açılamadı.');
    }
  });

  micGainSlider.addEventListener('input', () => {
    micGainPct = Number(micGainSlider.value);
    micGainLabel.textContent = `%${micGainPct}`;
    localStorage.setItem('litecord_mic_gain', String(micGainPct));
    if (micGainNode) {
      micGainNode.gain.value = micGainPct / 100;
    }
  });

  noiseSuppressionCb.addEventListener('change', async () => {
    noiseSuppression = noiseSuppressionCb.checked;
    localStorage.setItem('litecord_ns', String(noiseSuppression));
    try {
      await acquireLocalMic(true);
    } catch {}
  });

  noiseGateSlider.addEventListener('input', () => {
    noiseGateThreshold = Number(noiseGateSlider.value);
    localStorage.setItem('litecord_noise_gate', String(noiseGateThreshold));
    updateNoiseGateUI();
  });

  echoCancellationCb.addEventListener('change', async () => {
    echoCancellation = echoCancellationCb.checked;
    localStorage.setItem('litecord_ec', String(echoCancellation));
    try {
      await acquireLocalMic(true);
    } catch {}
  });

  // Register Service Worker for PWA installability
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
})();
