/* ============================================================
   Kweha — Modo online com PeerJS (host + até 3 convidados)
   ============================================================ */

document.addEventListener('DOMContentLoaded', function () {
  if ((localStorage.getItem('gameMode') || 'computer') !== 'online') return;

  const PEER_PREFIX = 'stopgame-';
  const PEER_JS = '/assets/vendor/peerjs.min.js';
  const PEER_JS_CDN = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
  const ROUND_TIME = 120;
  const ROUND_OPTIONS = [3, 5, 10, 15];
  let maxRounds = readMaxRounds();
  const MAX_PLAYERS = 4;
  const LETTERS = 'ABCDEFGHIJLMNOPQRSTUVXZ';
  const ALLOWED_CATEGORIES = [
    'name',
    'country',
    'animal',
    'fruit',
    'color',
    'object',
    'city',
    'food',
    'movie',
    'anime',
    'football',
    'novela',
    'series',
    'sport',
    'brand',
    'profession',
    'videogame',
    'singer',
    'musicstyle'
  ];

  const role = localStorage.getItem('onlineRole') === 'host' ? 'host' : 'guest';
  let isHost = role === 'host';
  const myName = getMyName();
  const savedRoomCode = normalizeCode(localStorage.getItem('onlineRoomCode') || '');
  const words = window.STOP_WORDS || { categories: {}, names: [] };

  const ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    }
  ];

  const MAX_GUEST_ATTEMPTS = 5;
  const RELAY_PATH = '/ws/relay';
  const RECONNECT_GRACE_MS = 30000;
  const RECONNECT_INTERVAL_MS = 1600;
  let peerOptions = { debug: 1, config: { iceServers: ICE_SERVERS } };
  let peerFallbackTried = false;
  let transportMode = 'peer';

  function tr(key, params) {
    return window.I18N ? window.I18N.t(key, params) : key;
  }

  const currentLetterDisplay = document.getElementById('current-letter');
  const timerDisplay = document.getElementById('timer');
  const timerBox = document.getElementById('timer-box');
  const timerFill = document.getElementById('timer-fill');
  const roundPill = document.getElementById('round-pill');
  const turnHint = document.getElementById('turn-hint');
  const categoriesHeader = document.getElementById('categories-header');
  const categoryInputs = document.getElementById('category-inputs');
  const scoresContainer = document.getElementById('scores-container');
  const surrenderBtn = document.getElementById('surrender-btn');
  const submitBtn = document.getElementById('submit-answers');
  const liveProgress = document.getElementById('live-progress');
  const liveProgressText = document.getElementById('live-progress-text');
  const surrenderModal = document.getElementById('surrender-modal');
  const surrenderMessage = document.getElementById('surrender-message');
  const surrenderConfirmBtn = document.getElementById('surrender-confirm');
  const surrenderCancelBtn = document.getElementById('surrender-cancel');

  const overlay = document.getElementById('online-overlay');
  const overlayTitle = document.getElementById('online-title');
  const overlaySubtitle = document.getElementById('online-subtitle');
  const hostPanel = document.getElementById('online-host-panel');
  const guestPanel = document.getElementById('online-guest-panel');
  const codeDisplay = document.getElementById('online-code-display');
  const copyBtn = document.getElementById('copy-code-btn');
  const codeInput = document.getElementById('online-code-input');
  const statusEl = document.getElementById('online-status');
  const cancelBtn = document.getElementById('cancel-online-btn');
  const onlineLobby = document.getElementById('online-lobby');
  const onlinePlayerList = document.getElementById('online-player-list');
  const onlinePlayersLabel = document.getElementById('online-players-label');
  const startOnlineBtn = document.getElementById('start-online-btn');
  const matchCodeEl = document.getElementById('match-code');
  const matchCodeValue = document.getElementById('match-code-value');
  const connectionBanner = document.getElementById('connection-banner');
  const connectionBannerTitle = document.getElementById('connection-banner-title');
  const connectionBannerMessage = document.getElementById('connection-banner-message');
  const connectionBannerCount = document.getElementById('connection-banner-count');
  const connectionContinueBtn = document.getElementById('connection-continue-btn');
  const connectionLeaveBtn = document.getElementById('connection-leave-btn');

  let categories = loadCategories();
  let peer = null;
  let conn = null;
  const hostConns = new Map();
  let roomCode = savedRoomCode;
  let hostReady = false;
  let guestConnected = false;
  let leaving = false;
  let gameOver = false;
  let gameRecorded = false;
  let lobbyStarted = false;
  let round = 0;
  let letter = '';
  let usedLetters = [];
  let timer = ROUND_TIME;
  let timerInterval = null;
  let finishTimer = null;
  let roundActive = false;
  let myId = isHost ? 'host' : '';
  let players = isHost
    ? [{ id: 'host', name: myName, score: 0, isHost: true, connected: true }]
    : [];
  let answersByPlayer = {};
  let penalties = {};
  let submitted = new Set();
  let progressByPlayer = {};
  let readyPlayers = new Set();
  let roundModal = null;
  let typingTimer = null;
  let lastRoundPayload = null;
  let connectionPaused = false;
  let bannerTimer = null;
  let bannerDeadline = 0;
  let noticeTimer = null;
  const autoPlayers = new Set();
  const disconnectTimers = new Map();

  setupOverlay();

  resolveTransport()
    .then(function () {
      if (transportMode !== 'relay') return loadPeerJs();
      return null;
    })
    .then(function () {
      if (isHost) {
        createHostPeer();
        return;
      }

      if (savedRoomCode.length === 5) {
        connectToHost(savedRoomCode);
      }
    })
    .catch(function () {
      showLobbyError(tr('online.loadServiceFailed'));
    });

  window.addEventListener('beforeunload', closeConnection);

  function getMyName() {
    const onlineName = localStorage.getItem('onlinePlayerName');
    if (onlineName && onlineName.trim()) {
      return onlineName.trim().slice(0, 18);
    }

    try {
      const user = JSON.parse(localStorage.getItem('stopUser') || 'null');
      if (user && user.name) {
        return String(user.name).trim().slice(0, 18);
      }
    } catch (error) {
      /* usar o nome local abaixo */
    }

    const stored = localStorage.getItem('userName');
    return String(stored && stored !== 'CONVIDADO' ? stored : tr('common.player'))
      .trim()
      .slice(0, 18);
  }

  function readMaxRounds() {
    const stored = Number(localStorage.getItem('totalRounds'));
    return ROUND_OPTIONS.includes(stored) ? stored : 10;
  }

  function sanitizeMaxRounds(value, fallback) {
    const number = Number(value);
    if (ROUND_OPTIONS.includes(number)) return number;
    return ROUND_OPTIONS.includes(Number(fallback)) ? Number(fallback) : 10;
  }

  function normalizeCode(value) {
    return String(value || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 5);
  }

  function generateRoomCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';

    for (let index = 0; index < 5; index += 1) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }

    return code;
  }

  function getClientToken(isHost) {
    const key = isHost ? 'onlineHostToken' : 'onlineGuestToken';

    try {
      let token = localStorage.getItem(key);

      if (!token) {
        token =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem(key, token);
      }

      return token;
    } catch (error) {
      return 'token-' + Math.random().toString(36).slice(2);
    }
  }

  function updateMatchCode() {
    if (!matchCodeEl || !matchCodeValue) return;

    if (roomCode && roomCode.length === 5) {
      matchCodeValue.textContent = roomCode;
      matchCodeEl.classList.remove('hidden');
      return;
    }

    matchCodeEl.classList.add('hidden');
  }

  function stopBannerCountdown() {
    if (bannerTimer) {
      clearInterval(bannerTimer);
      bannerTimer = null;
    }
    bannerDeadline = 0;
  }

  function startBannerCountdown(seconds) {
    stopBannerCountdown();
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    bannerDeadline = Date.now() + total * 1000;

    const tick = function () {
      const remaining = Math.max(0, Math.ceil((bannerDeadline - Date.now()) / 1000));
      if (connectionBannerCount) connectionBannerCount.textContent = remaining + 's';
      if (remaining <= 0) stopBannerCountdown();
    };

    if (connectionBannerCount) {
      connectionBannerCount.classList.remove('hidden');
      connectionBannerCount.textContent = total + 's';
    }
    tick();
    if (total > 0) bannerTimer = window.setInterval(tick, 1000);
  }

  function showConnectionNotice(title, message, options) {
    if (!connectionBanner) return;
    const config = options || {};

    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }

    connectionBanner.classList.remove('hidden', 'is-ok', 'is-warning');
    if (config.tone === 'ok') connectionBanner.classList.add('is-ok');
    if (config.tone === 'warning') connectionBanner.classList.add('is-warning');

    if (connectionBannerTitle) connectionBannerTitle.textContent = title;
    if (connectionBannerMessage) connectionBannerMessage.textContent = message;

    if (connectionContinueBtn) {
      connectionContinueBtn.classList.toggle('hidden', Boolean(config.hideContinue));
    }
    if (connectionLeaveBtn) {
      connectionLeaveBtn.classList.toggle('hidden', Boolean(config.hideLeave));
    }

    if (config.countdown) {
      startBannerCountdown(config.countdown);
    } else {
      stopBannerCountdown();
      if (connectionBannerCount) connectionBannerCount.classList.add('hidden');
    }

    if (config.autoHide) {
      noticeTimer = window.setTimeout(function () {
        hideConnectionNotice();
      }, config.autoHide);
    }
  }

  function hideConnectionNotice() {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    stopBannerCountdown();
    if (connectionBanner) connectionBanner.classList.add('hidden');
  }

  function setConnectionPaused(paused) {
    connectionPaused = Boolean(paused);
    if (turnHint && connectionPaused) {
      turnHint.textContent = tr('online.reconnectingMessage');
    }
  }

  function hostSnapshotKey() {
    return 'kwehaHostGame_' + roomCode;
  }

  function saveHostSnapshot() {
    if (!isHost || !roomCode || roomCode.length !== 5 || gameOver) return;

    try {
      localStorage.setItem(
        hostSnapshotKey(),
        JSON.stringify({
          roomCode: roomCode,
          lobbyStarted: lobbyStarted,
          round: round,
          letter: letter,
          usedLetters: usedLetters,
          maxRounds: maxRounds,
          categories: categories,
          players: publicPlayers(),
          myId: myId,
          roundActive: roundActive,
          timer: timer,
          savedAt: Date.now()
        })
      );
      localStorage.setItem('onlineRoomCode', roomCode);
    } catch (error) {
      /* armazenamento indisponível */
    }
  }

  function readHostSnapshot() {
    if (!roomCode || roomCode.length !== 5) return null;

    try {
      const raw = localStorage.getItem(hostSnapshotKey());
      if (!raw) return null;
      const snapshot = JSON.parse(raw);
      if (!snapshot || snapshot.roomCode !== roomCode) return null;
      return snapshot;
    } catch (error) {
      return null;
    }
  }

  function clearHostSnapshot() {
    try {
      if (roomCode) localStorage.removeItem(hostSnapshotKey());
      localStorage.removeItem('onlineRoomCode');
    } catch (error) {
      /* armazenamento indisponível */
    }
  }

  function restoreHostSnapshot(snapshot) {
    if (!snapshot) return false;

    categories = sanitizeCategories(snapshot.categories || categories);
    maxRounds = sanitizeMaxRounds(snapshot.maxRounds, maxRounds);
    lobbyStarted = Boolean(snapshot.lobbyStarted);
    round = Math.max(0, Number(snapshot.round) || 0);
    letter = String(snapshot.letter || '').toUpperCase().slice(0, 1);
    usedLetters = Array.isArray(snapshot.usedLetters)
      ? snapshot.usedLetters.filter(function (item) {
          return LETTERS.includes(String(item || '').toUpperCase().slice(0, 1));
        })
      : [];
    players = sanitizePlayers(snapshot.players);
    const snapshotId = String(snapshot.myId || 'host');
    myId = players.some(function (player) {
      return player.id === snapshotId;
    })
      ? snapshotId
      : 'host';

    if (!players.some(function (player) { return player.id === myId; })) {
      players.unshift({ id: myId, name: myName, score: 0, isHost: true, connected: true });
    }

    players.forEach(function (player) {
      player.isHost = player.id === myId;
      if (player.id === myId) player.connected = true;
    });

    roundActive = Boolean(snapshot.roundActive);
    timer = Math.max(1, Math.min(ROUND_TIME, Number(snapshot.timer) || ROUND_TIME));
    return true;
  }

  function updateMatchCodeFromRoom() {
    updateMatchCode();
  }

  function setupOverlay() {
    overlay.classList.remove('hidden');
    cancelBtn.addEventListener('click', leaveOnline);
    copyBtn.addEventListener('click', copyCode);
    startOnlineBtn.addEventListener('click', function () {
      startGame();
    });

    guestPanel.addEventListener('submit', function (event) {
      event.preventDefault();
      connectToHost(codeInput.value);
    });

    codeInput.addEventListener('input', function () {
      codeInput.value = normalizeCode(codeInput.value);
    });

    submitBtn.addEventListener('click', function () {
      submitMyAnswers(false);
    });

    surrenderBtn.addEventListener('click', surrender);

    if (connectionContinueBtn) {
      connectionContinueBtn.addEventListener('click', continueConnection);
    }
    if (connectionLeaveBtn) {
      connectionLeaveBtn.addEventListener('click', leaveMatchFromBanner);
    }

    cancelBtn.textContent = tr('common.cancel');
    updateMatchCode();

    if (isHost) {
      overlayTitle.textContent = tr('online.createRoomTitle');
      overlaySubtitle.textContent = tr('online.shareCode');
      hostPanel.classList.remove('hidden');
      guestPanel.classList.add('hidden');
      onlineLobby.classList.remove('hidden');
      statusEl.textContent = tr('online.creatingRoom');
      updateLobbyUI();
      return;
    }

    overlayTitle.textContent = tr('online.joinRoomTitle');
    overlaySubtitle.textContent = tr('online.enterCode');
    hostPanel.classList.add('hidden');
    guestPanel.classList.remove('hidden');
    onlineLobby.classList.add('hidden');
    codeInput.value = savedRoomCode;
    statusEl.textContent = savedRoomCode
      ? tr('online.connectingToRoom', { code: savedRoomCode })
      : tr('online.enterCodePrompt');
  }

  function loadPeerJs() {
    if (typeof window.Peer === 'function') return Promise.resolve();

    return loadPeerScript(PEER_JS).catch(function () {
      return loadPeerScript(PEER_JS_CDN);
    });
  }

  function loadPeerScript(src) {
    return new Promise(function (resolve, reject) {
      let settled = false;
      const existing = document.querySelector('script[data-peerjs="' + src + '"]');
      const script = existing || document.createElement('script');
      const timeout = window.setTimeout(function () {
        if (settled) return;
        settled = true;
        reject(new Error('PeerJS indisponível.'));
      }, 15000);

      const finish = function () {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        resolve();
      };

      const fail = function () {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        reject(new Error('PeerJS indisponível.'));
      };

      script.addEventListener('load', finish);
      script.addEventListener('error', fail);

      if (existing) {
        if (window.Peer) finish();
        return;
      }

      script.src = src;
      script.async = true;
      script.dataset.peerjs = src;
      document.head.appendChild(script);
    });
  }

  function usePublicPeerServer() {
    peerOptions = { debug: 1, config: { iceServers: ICE_SERVERS } };
  }

  // O servidor Kweha expõe um relay WebSocket. É a via principal porque
  // funciona atrás de proxies e não depende de WebRTC/TURN. Se a página for
  // aberta como ficheiro estático, cai para o PeerJS público.
  function resolveTransport() {
    if (window.location.protocol === 'file:') {
      transportMode = 'peer';
      usePublicPeerServer();
      return Promise.resolve(transportMode);
    }

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = controller
      ? window.setTimeout(function () {
          controller.abort();
        }, 4000)
      : null;

    return fetch('/api/health', {
      cache: 'no-store',
      signal: controller ? controller.signal : undefined
    })
      .then(function (response) {
        return response.ok ? response.json() : null;
      })
      .then(function (data) {
        if (data && data.relay) {
          transportMode = 'relay';
          return transportMode;
        }

        transportMode = 'peer';
        usePublicPeerServer();
        return transportMode;
      })
      .catch(function () {
        transportMode = 'peer';
        usePublicPeerServer();
        return transportMode;
      })
      .then(function (mode) {
        if (timeout) window.clearTimeout(timeout);
        return mode;
      });
  }

  function createPeer(peerId) {
    if (transportMode === 'relay') return new RelayPeer(peerId);
    return new window.Peer(peerId, peerOptions);
  }

  function RelayConnection(relayPeer, id, hostSide) {
    this.peer = id || '';
    this.open = false;
    this._relay = relayPeer;
    this._hostSide = Boolean(hostSide);
    this._handlers = {};
    this._queue = [];
    this._closed = false;
  }

  RelayConnection.prototype.on = function (event, handler) {
    if (!this._handlers[event]) this._handlers[event] = [];
    this._handlers[event].push(handler);
    return this;
  };

  RelayConnection.prototype._emit = function (event, value) {
    const handlers = this._handlers[event];
    if (!handlers) return;
    handlers.slice().forEach(function (handler) {
      try {
        handler(value);
      } catch (error) {
        console.error(error);
      }
    });
  };

  RelayConnection.prototype._setId = function (id) {
    this.peer = id;
  };

  RelayConnection.prototype._markOpen = function () {
    if (this.open || this._closed) return;
    this.open = true;
    this._emit('open');
    const queue = this._queue;
    this._queue = [];
    queue.forEach((data) => this.send(data));
  };

  RelayConnection.prototype._markClosed = function () {
    if (this._closed) return;
    this._closed = true;
    this.open = false;
    this._emit('close');
  };

  RelayConnection.prototype.send = function (data) {
    if (this._closed) return;
    if (!this.open) {
      this._queue.push(data);
      return;
    }
    this._relay._send({
      t: 'msg',
      to: this._hostSide ? this.peer : undefined,
      data: data
    });
  };

  RelayConnection.prototype.close = function () {
    if (this._closed) return;
    if (!this._hostSide) this._relay._send({ t: 'leave' });
    this._markClosed();
  };

  function RelayPeer(peerId) {
    this.id = peerId || null;
    this._handlers = {};
    this._connections = new Map();
    this._connection = null;
    this._queue = [];
    this._closed = false;
    this._isHost = Boolean(
      peerId && String(peerId).indexOf(PEER_PREFIX) === 0
    );
    this._room = this._isHost ? String(peerId).slice(PEER_PREFIX.length) : '';
    this._socket = null;
    this._token = getClientToken(this._isHost);
    this._everJoined = false;
    this._everOpened = false;
    this._offline = false;
    this._reconnectDeadline = 0;
    this._reconnectTimer = null;
    this._finalTimer = null;
    this._openSocket();
  }

  RelayPeer.prototype._clearReconnectTimers = function () {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._finalTimer) {
      clearTimeout(this._finalTimer);
      this._finalTimer = null;
    }
  };

  RelayPeer.prototype._resetReconnect = function () {
    this._clearReconnectTimers();
    this._offline = false;
    this._reconnectDeadline = 0;
  };

  RelayPeer.prototype._finalClose = function () {
    if (this._closed) return;
    this._closed = true;
    this._clearReconnectTimers();
    if (this._connection) this._connection._markClosed();
    this._connections.forEach(function (connection) {
      connection._markClosed();
    });
    this._connections.clear();
    this._emit('close');
  };

  RelayPeer.prototype._scheduleReconnect = function () {
    if (this._closed || this._reconnectTimer) return;

    const now = Date.now();
    const remaining = this._reconnectDeadline - now;

    if (remaining <= 0) {
      this._finalClose();
      return;
    }

    this._reconnectTimer = window.setTimeout(() => {
      this._reconnectTimer = null;
      if (this._closed) return;
      if (Date.now() >= this._reconnectDeadline) {
        this._finalClose();
        return;
      }
      this._openSocket();
    }, Math.min(RECONNECT_INTERVAL_MS, remaining));
  };

  RelayPeer.prototype._handleDisconnect = function () {
    if (this._closed) return;
    this._socket = null;

    if (!this._reconnectDeadline) {
      this._reconnectDeadline = Date.now() + RECONNECT_GRACE_MS;
      this._offline = true;
      this._emit('reconnecting', {
        grace: RECONNECT_GRACE_MS,
        deadline: this._reconnectDeadline
      });
      this._finalTimer = window.setTimeout(() => {
        this._finalTimer = null;
        if (!this._closed && Date.now() >= this._reconnectDeadline) {
          this._finalClose();
        }
      }, RECONNECT_GRACE_MS + 250);
    }

    this._scheduleReconnect();
  };

  RelayPeer.prototype._openSocket = function () {
    if (this._closed) return;

    if (this._socket) {
      if (this._socket.readyState === 0) return;
      if (this._socket.readyState === 1) return;
      try {
        this._socket.close();
      } catch (error) {
        /* ignorar */
      }
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = protocol + '//' + window.location.host + RELAY_PATH;
    let socket;

    try {
      socket = new WebSocket(url);
    } catch (error) {
      this._handleDisconnect();
      return;
    }

    this._socket = socket;

    socket.addEventListener('open', () => {
      if (this._closed || this._socket !== socket) return;

      const queue = this._queue;
      this._queue = [];

      if (this._isHost) {
        this._send({
          t: 'host',
          room: this._room,
          name: myName,
          token: this._token
        });
      } else if (this._everJoined && this._room) {
        this._send({
          t: 'join',
          room: this._room,
          name: myName,
          token: this._token
        });
      }

      queue.forEach((payload) => this._send(payload));

      if (!this._isHost && !this._everJoined) this._emit('open');
    });

    socket.addEventListener('message', (event) => {
      if (this._socket === socket) this._onMessage(event);
    });

    socket.addEventListener('error', () => {
      if (!this._closed && this._socket === socket) {
        this._emit('error', { type: 'network' });
      }
    });

    socket.addEventListener('close', () => {
      if (this._closed || this._socket !== socket) return;
      this._handleDisconnect();
    });
  };

  RelayPeer.prototype._send = function (payload) {
    if (this._closed) return;

    if (this._socket && this._socket.readyState === 1) {
      try {
        this._socket.send(JSON.stringify(payload));
      } catch (error) {
        /* a ligação caiu entretanto */
      }
      return;
    }

    this._queue.push(payload);
  };

  RelayPeer.prototype._mapError = function (code) {
    if (code === 'room-exists') return 'unavailable-id';
    if (code === 'not-found') return 'peer-unavailable';
    if (code === 'full') return 'full';
    return 'network';
  };

  RelayPeer.prototype._syncHostConnections = function (guests) {
    const list = Array.isArray(guests) ? guests : [];
    const ids = new Set();

    list.forEach((guest) => {
      const id = String(guest && guest.id ? guest.id : '');
      if (!id) return;
      ids.add(id);

      let connection = this._connections.get(id);

      if (!connection) {
        connection = new RelayConnection(this, id, true);
        this._connections.set(id, connection);
        this._emit('connection', connection);
      }

      connection._markOpen();
    });

    Array.from(this._connections.keys()).forEach((id) => {
      if (ids.has(id)) return;
      const connection = this._connections.get(id);
      this._connections.delete(id);
      if (connection) connection._markClosed();
    });
  };

  RelayPeer.prototype._onMessage = function (event) {
    let message;

    try {
      message = JSON.parse(event.data);
    } catch (error) {
      return;
    }

    if (!message || typeof message.t !== 'string') return;

    switch (message.t) {
      case 'hosted': {
        const resumed = Boolean(message.resumed);
        this._resetReconnect();
        this._everJoined = true;

        if (resumed) {
          this._syncHostConnections(message.guests || []);
          this._everOpened = true;
          this._emit('resume', {
            room: message.room || this._room,
            guests: Array.isArray(message.guests) ? message.guests : []
          });
          break;
        }

        if (this._everOpened) {
          this._emit('resumeFailed');
          break;
        }

        this._everOpened = true;
        this._emit('open');
        break;
      }

      case 'joined': {
        const resumed = Boolean(message.resumed);
        this._resetReconnect();
        this._everJoined = true;

        if (!this._connection) {
          this._connection = new RelayConnection(this, message.id, false);
        }
        this._connection._setId(message.id);
        this._connection._markOpen();

        if (resumed) {
          this._emit('reconnected', {
            id: message.id,
            hostOnline: message.hostOnline !== false
          });
        }
        break;
      }

      case 'peerJoin': {
        const connection = new RelayConnection(this, message.id, true);
        this._connections.set(message.id, connection);
        this._emit('connection', connection);
        connection._markOpen();
        break;
      }

      case 'peerLeave': {
        const connection = this._connections.get(message.id);
        if (connection) {
          this._connections.delete(message.id);
          connection._markClosed();
        }
        break;
      }

      case 'peerOffline': {
        const connection = this._connections.get(message.id);
        if (connection) connection._emit('offline', message);
        this._emit('peerOffline', message);
        break;
      }

      case 'peerOnline': {
        const connection = this._connections.get(message.id);
        if (connection) connection._emit('online', message);
        this._emit('peerOnline', message);
        break;
      }

      case 'hostOffline':
        this._emit('hostOffline', {
          grace: Number(message.grace) || RECONNECT_GRACE_MS
        });
        break;

      case 'hostOnline':
        this._emit('hostOnline');
        break;

      case 'hostChanged':
        this._emit('hostChanged', { name: String(message.name || '') });
        break;

      case 'promoted': {
        this._isHost = true;
        this._room = String(message.room || this._room);
        this._resetReconnect();
        this._everOpened = true;

        if (this._connection) {
          this._connection._markClosed();
          this._connection = null;
        }

        this._syncHostConnections(message.guests || []);
        this._emit('promoted', {
          room: this._room,
          hostName: String(message.hostName || myName),
          guests: Array.isArray(message.guests) ? message.guests : []
        });
        break;
      }

      case 'hostLeft':
        this._emit('hostOffline', { grace: RECONNECT_GRACE_MS });
        break;

      case 'msg':
        if (this._isHost) {
          const connection = this._connections.get(message.from);
          if (connection) connection._emit('data', message.data);
        } else if (this._connection) {
          this._connection._emit('data', message.data);
        }
        break;

      case 'error':
        this._emit('error', {
          type: this._mapError(message.code),
          code: message.code
        });
        break;

      default:
        break;
    }
  };

  RelayPeer.prototype.on = function (event, handler) {
    if (!this._handlers[event]) this._handlers[event] = [];
    this._handlers[event].push(handler);
    return this;
  };

  RelayPeer.prototype._emit = function (event, value) {
    const handlers = this._handlers[event];
    if (!handlers) return;
    handlers.slice().forEach(function (handler) {
      try {
        handler(value);
      } catch (error) {
        console.error(error);
      }
    });
  };

  RelayPeer.prototype.connect = function (peerId) {
    if (this._isHost) return null;

    this._room = String(peerId || '').replace(PEER_PREFIX, '').slice(0, 5);
    if (!this._connection) {
      this._connection = new RelayConnection(this, '', false);
    }
    this._send({
      t: 'join',
      room: this._room,
      name: myName,
      token: this._token
    });
    return this._connection;
  };

  RelayPeer.prototype.isConnected = function () {
    return Boolean(
      this._socket &&
      this._socket.readyState === 1 &&
      (this._isHost ? this._everOpened : this._everJoined)
    );
  };

  RelayPeer.prototype.reconnectNow = function () {
    if (this._closed) return;

    if (this._socket && this._socket.readyState === 1) {
      if (this._everOpened || this._everJoined) return;
      if (this._isHost) {
        this._send({
          t: 'host',
          room: this._room,
          name: myName,
          token: this._token
        });
      } else {
        this._send({
          t: 'join',
          room: this._room,
          name: myName,
          token: this._token
        });
      }
      return;
    }

    if (this._socket && this._socket.readyState === 0) return;

    this._clearReconnectTimers();
    if (!this._reconnectDeadline) {
      this._reconnectDeadline = Date.now() + RECONNECT_GRACE_MS;
    }
    this._offline = true;
    this._openSocket();
  };

  RelayPeer.prototype.destroy = function () {
    this._closed = true;
    this._clearReconnectTimers();
    if (this._socket) {
      try {
        this._socket.close();
      } catch (error) {
        /* ignorar */
      }
    }
  };

  function createHostPeer(attempt) {
    const tryNumber = attempt || 0;

    if (!roomCode || roomCode.length !== 5) {
      roomCode = generateRoomCode();
    }

    const code = roomCode;
    const hostPeer = createPeer(PEER_PREFIX + code);
    peer = hostPeer;

    hostPeer.on('open', function () {
      hostReady = true;
      roomCode = code;
      codeDisplay.textContent = code;
      try {
        localStorage.setItem('onlineRoomCode', code);
      } catch (error) {
        /* armazenamento indisponível */
      }
      updateMatchCode();
      statusEl.classList.remove('is-error');
      overlayTitle.textContent = tr('online.createRoomTitle');
      overlaySubtitle.textContent = tr('online.shareCode');
      hostPanel.classList.remove('hidden');
      guestPanel.classList.add('hidden');
      onlineLobby.classList.remove('hidden');
      players = [{ id: 'host', name: myName, score: 0, isHost: true, connected: true }];
      updateLobbyUI();
      saveHostSnapshot();
    });

    hostPeer.on('resume', function (info) {
      hostReady = true;
      roomCode = String(info.room || roomCode);
      codeDisplay.textContent = roomCode;
      updateMatchCode();

      const snapshot = readHostSnapshot();
      const restored = restoreHostSnapshot(snapshot);

      if (!restored) {
        players = [{ id: 'host', name: myName, score: 0, isHost: true, connected: true }];
      }

      reconcileHostGuests(info.guests || []);
      setConnectionPaused(false);
      updateScoreboard();
      updateLobbyUI();
      updateRoundPill();

      if (!lobbyStarted) {
        overlay.classList.remove('hidden');
        hostPanel.classList.remove('hidden');
        guestPanel.classList.add('hidden');
        onlineLobby.classList.remove('hidden');
        statusEl.classList.remove('is-error');
        broadcastLobby();
        hideConnectionNotice();
        return;
      }

      hideOverlay();
      resumeHostMatch();
      showConnectionNotice(
        tr('online.reconnectedTitle'),
        tr('online.reconnectedMessage'),
        { tone: 'ok', autoHide: 2600, hideContinue: true, hideLeave: true }
      );
    });

    hostPeer.on('reconnecting', function () {
      hostReady = false;
      saveHostSnapshot();
      setConnectionPaused(true);
      showConnectionNotice(
        tr('online.reconnectingTitle'),
        tr('online.reconnectingMessage'),
        { tone: 'warning', countdown: RECONNECT_GRACE_MS / 1000 }
      );
      updateLobbyUI();
    });

    hostPeer.on('resumeFailed', function () {
      setConnectionPaused(true);
      showConnectionNotice(
        tr('online.resumeFailedTitle'),
        tr('online.resumeFailedMessage'),
        { tone: 'warning', hideContinue: false }
      );
    });

    hostPeer.on('close', function () {
      if (leaving || gameOver) return;
      setConnectionPaused(true);
      showConnectionNotice(
        tr('online.resumeFailedTitle'),
        tr('online.resumeFailedMessage'),
        { tone: 'warning' }
      );
    });

    hostPeer.on('connection', function (connection) {
      wireConnection(connection, true);
    });

    hostPeer.on('error', function (error) {
      if (leaving || gameOver) return;

      if (error && error.type === 'unavailable-id') {
        if (hostReady || lobbyStarted) {
          setConnectionPaused(true);
          showConnectionNotice(
            tr('online.resumeFailedTitle'),
            tr('online.resumeFailedMessage'),
            { tone: 'warning' }
          );
          return;
        }

        if (tryNumber < 8) {
          try {
            hostPeer.destroy();
          } catch (destroyError) {
            /* ignorar */
          }

          roomCode = generateRoomCode();
          createHostPeer(tryNumber + 1);
        }
        return;
      }

      if (
        error &&
        (error.type === 'network' ||
          error.type === 'server-error' ||
          error.type === 'socket-error') &&
        peerOptions.host &&
        !peerFallbackTried
      ) {
        peerFallbackTried = true;
        usePublicPeerServer();
        try {
          hostPeer.destroy();
        } catch (destroyError) {
          /* ignorar */
        }
        createHostPeer(tryNumber);
        return;
      }

      if (lobbyStarted) {
        setConnectionPaused(true);
        showConnectionNotice(
          tr('online.reconnectingTitle'),
          tr('online.reconnectingMessage'),
          { tone: 'warning', countdown: RECONNECT_GRACE_MS / 1000 }
        );
        return;
      }

      showLobbyError(tr('online.createFailed'));
    });
  }

  function reconcileHostGuests(guests) {
    const list = Array.isArray(guests) ? guests : [];
    const ids = new Set();

    list.forEach(function (guest) {
      const id = String(guest && guest.id ? guest.id : '');
      if (!id) return;
      ids.add(id);

      let player = players.find(function (item) { return item.id === id; });
      if (!player) {
        player = {
          id: id,
          name: String(guest.name || tr('online.guestName')).slice(0, 18),
          score: 0,
          isHost: false,
          connected: guest.online !== false
        };
        players.push(player);
      }

      player.name = String(guest.name || player.name).slice(0, 18);
      player.connected = guest.online !== false;

      if (player.connected) {
        autoPlayers.delete(id);
        clearDisconnectTimer(id);
      } else if (lobbyStarted) {
        scheduleAutoPlay(id, player.name);
      }
    });

    players = players.filter(function (player) {
      return player.id === myId || ids.has(player.id);
    });

    if (!players.some(function (player) { return player.id === myId; })) {
      players.unshift({ id: myId, name: myName, score: 0, isHost: true, connected: true });
    }

    players.forEach(function (player) {
      player.isHost = player.id === myId;
    });
  }

  function resumeHostMatch() {
    setConnectionPaused(false);

    if (!lobbyStarted || gameOver) return;

    if (roundActive) {
      const remaining = Math.max(1, Math.min(ROUND_TIME, timer));
      prepareRound(round, letter, remaining);
      sendAll({
        type: 'roundStart',
        round: round,
        letter: letter,
        categories: categories,
        maxRounds: maxRounds,
        timeLeft: remaining
      });
    } else {
      sendAll({
        type: 'hostResume',
        round: round,
        letter: letter,
        categories: categories,
        maxRounds: maxRounds,
        players: publicPlayers(),
        roundActive: false
      });
      broadcastLobby();
    }

    saveHostSnapshot();
  }

  function connectToHost(value) {
    const code = normalizeCode(value);

    if (code.length !== 5) {
      statusEl.textContent = tr('online.code5');
      statusEl.classList.add('is-error');
      return;
    }

    if (transportMode !== 'relay' && typeof window.Peer !== 'function') {
      statusEl.textContent = tr('online.loadingService');
      loadPeerJs()
        .then(resolveTransport)
        .then(function () {
          connectToHost(code);
        })
        .catch(function () {
          showLobbyError(tr('online.loadServiceFailed'));
        });
      return;
    }

    isHost = false;
    roomCode = code;
    try {
      localStorage.setItem('onlineRoomCode', code);
    } catch (error) {
      /* armazenamento indisponível */
    }
    updateMatchCode();
    statusEl.classList.remove('is-error');
    statusEl.textContent = tr('online.connectingToRoom', { code: code });
    codeInput.value = code;

    closeConnection();
    startGuestPeer(code, 0);
  }

  function startGuestPeer(code, attempt) {
    if (leaving || guestConnected) return;

    const guestPeer = createPeer(null);
    peer = guestPeer;
    let handled = false;

    function destroyGuest() {
      try {
        guestPeer.destroy();
      } catch (error) {
        /* ignorar */
      }
    }

    function handleFailure(error) {
      if (handled || leaving || gameOver) return;

      if (guestConnected || guestPeer._offline) {
        return;
      }

      handled = true;
      window.clearTimeout(connectTimeout);

      if (
        error &&
        (error.type === 'network' ||
          error.type === 'server-error' ||
          error.type === 'socket-error') &&
        peerOptions.host &&
        !peerFallbackTried
      ) {
        peerFallbackTried = true;
        usePublicPeerServer();
        destroyGuest();
        retryGuest(code, attempt);
        return;
      }

      if (error && error.type === 'full') {
        destroyGuest();
        showLobbyError(tr('online.roomFull'));
        return;
      }

      if (error && error.type === 'peer-unavailable') {
        destroyGuest();
        retryGuest(code, attempt);
        return;
      }

      if (lobbyStarted) {
        setConnectionPaused(true);
        showConnectionNotice(
          tr('online.reconnectingTitle'),
          tr('online.reconnectingMessage'),
          { tone: 'warning', countdown: RECONNECT_GRACE_MS / 1000 }
        );
        return;
      }

      showLobbyError(tr('online.joinFailed'));
    }

    const connectTimeout = window.setTimeout(function () {
      if (handled || guestConnected) return;
      handled = true;
      destroyGuest();
      retryGuest(code, attempt);
    }, 12000);

    guestPeer.on('open', function () {
      if (handled) return;
      window.clearTimeout(connectTimeout);
      conn = guestPeer.connect(PEER_PREFIX + code, { reliable: true });
      wireConnection(conn, false);
    });

    guestPeer.on('connection', function (connection) {
      wireConnection(connection, true);
    });

    guestPeer.on('reconnecting', function () {
      setConnectionPaused(true);
      showConnectionNotice(
        tr('online.reconnectingTitle'),
        tr('online.reconnectingMessage'),
        { tone: 'warning', countdown: RECONNECT_GRACE_MS / 1000 }
      );
    });

    guestPeer.on('reconnected', function (info) {
      guestConnected = true;
      setConnectionPaused(false);
      hideOverlay();
      showConnectionNotice(
        tr('online.reconnectedTitle'),
        tr('online.reconnectedMessage'),
        { tone: 'ok', autoHide: 2600, hideContinue: true, hideLeave: true }
      );
      if (info && info.hostOnline === false) {
        setConnectionPaused(true);
        showConnectionNotice(
          tr('online.hostOfflineTitle'),
          tr('online.hostOfflineMessage'),
          { tone: 'warning', countdown: RECONNECT_GRACE_MS / 1000 }
        );
      } else if (conn && conn.open) {
        safeSend(conn, { type: 'syncRequest' });
      }
    });

    guestPeer.on('hostOffline', function (info) {
      setConnectionPaused(true);
      showConnectionNotice(
        tr('online.hostOfflineTitle'),
        tr('online.hostOfflineMessage'),
        {
          tone: 'warning',
          countdown: Math.max(1, Math.round((info.grace || RECONNECT_GRACE_MS) / 1000))
        }
      );
    });

    guestPeer.on('hostOnline', function () {
      setConnectionPaused(false);
      showConnectionNotice(
        tr('online.hostOnlineTitle'),
        tr('online.hostOnlineMessage'),
        { tone: 'ok', autoHide: 2600, hideContinue: true, hideLeave: true }
      );
      if (conn && conn.open) safeSend(conn, { type: 'syncRequest' });
    });

    guestPeer.on('hostChanged', function (info) {
      setConnectionPaused(true);
      showConnectionNotice(
        tr('online.hostChangedTitle'),
        tr('online.hostChangedMessage', { name: info.name || tr('online.hostName') }),
        { tone: 'warning', hideContinue: true, hideLeave: true }
      );
    });

    guestPeer.on('promoted', function (info) {
      becomeHost(info);
    });

    guestPeer.on('resumeFailed', function () {
      setConnectionPaused(true);
      showConnectionNotice(
        tr('online.resumeFailedTitle'),
        tr('online.resumeFailedMessage'),
        { tone: 'warning' }
      );
    });

    guestPeer.on('close', function () {
      if (leaving || gameOver) return;
      guestConnected = false;
      conn = null;
      setConnectionPaused(true);
      showConnectionNotice(
        tr('online.reconnectingTitle'),
        tr('online.reconnectExpired'),
        { tone: 'warning', hideContinue: false }
      );
    });

    guestPeer.on('error', handleFailure);

    statusEl.classList.remove('is-error');
    statusEl.textContent = tr('online.connectingToRoom', { code: code });
  }

  function retryGuest(code, attempt) {
    if (leaving || guestConnected) return;

    const nextAttempt = attempt + 1;

    if (nextAttempt >= MAX_GUEST_ATTEMPTS) {
      showLobbyError(tr('online.roomNotFound'));
      return;
    }

    statusEl.classList.remove('is-error');
    statusEl.textContent = tr('online.connectingToRoom', { code: code });
    window.setTimeout(function () {
      startGuestPeer(code, nextAttempt);
    }, 900 + attempt * 700);
  }

  function wireConnection(connection, hostSide) {
    if (hostSide) {
      hostConns.set(connection.peer, connection);
    }

    connection.on('open', function () {
      if (hostSide) return;

      guestConnected = true;
      connection.send({ type: 'join', name: myName });
      statusEl.textContent = tr('online.connectedWaitingHost');
      statusEl.classList.remove('is-error');
    });

    connection.on('data', function (message) {
      handleMessage(message, connection);
    });

    if (hostSide) {
      connection.on('offline', function (message) {
        if (gameOver || leaving) return;
        markPlayerOffline(connection.peer, message && message.name, message && message.grace);
      });

      connection.on('online', function (message) {
        if (gameOver || leaving) return;
        markPlayerOnline(connection.peer, message && message.name);
      });

      connection.on('leave', function (message) {
        if (gameOver || leaving) return;
        handlePeerLeave(connection.peer, message && message.reason);
      });
    }

    connection.on('close', function () {
      if (hostSide) {
        if (hostConns.get(connection.peer) === connection) {
          hostConns.delete(connection.peer);
        }
        if (!gameOver && !leaving && lobbyStarted) {
          markPlayerOffline(connection.peer);
        }
        return;
      }

      if (conn === connection) {
        conn = null;
        guestConnected = false;

        if (!gameOver && !leaving) {
          setConnectionPaused(true);
          showConnectionNotice(
            tr('online.reconnectingTitle'),
            tr('online.reconnectExpired'),
            { tone: 'warning', hideContinue: false }
          );
        }
      }
    });

    connection.on('error', function () {
      if (!hostSide && conn === connection && !gameOver && !leaving) {
        setConnectionPaused(true);
        showConnectionNotice(
          tr('online.reconnectingTitle'),
          tr('online.reconnectingMessage'),
          { tone: 'warning', countdown: RECONNECT_GRACE_MS / 1000 }
        );
      }
    });
  }

  function handleMessage(message, connection) {
    if (!message || typeof message.type !== 'string') return;

    if (isHost) {
      handleHostMessage(message, connection);
      return;
    }

    handleGuestMessage(message);
  }

  function handleHostMessage(message, connection) {
    switch (message.type) {
      case 'join':
        handleJoin(message, connection);
        break;

      case 'syncRequest':
        sendStateTo(connection);
        break;

      case 'draft':
        if (!roundActive || submitted.has(connection.peer)) return;
        answersByPlayer[connection.peer] = sanitizeAnswers(message.answers);
        break;

      case 'answers':
        if (!roundActive) return;
        answersByPlayer[connection.peer] = sanitizeAnswers(message.answers);
        penalties[connection.peer] = clampPenalty(message.penalty);
        submitted.add(connection.peer);
        autoPlayers.delete(connection.peer);
        if (message.manual) {
          playSound('stop');
          sendAllExcept(connection.peer, { type: 'stopSound' });
          finishRound();
          break;
        }
        updateRoundHint();
        maybeFinishRound();
        break;

      case 'stopSound':
        playSound('stop');
        break;

      case 'ready':
        readyPlayers.add(connection.peer);
        break;

      case 'progress':
        progressByPlayer[connection.peer] = clampProgress(message.filled);
        broadcastProgress();
        break;

      case 'surrender':
        markPlayerOffline(connection.peer);
        break;
    }
  }

  function sendStateTo(connection) {
    if (!connection || !connection.open) return;

    safeSend(connection, {
      type: 'state',
      players: publicPlayers(),
      categories: categories,
      maxRounds: maxRounds,
      round: round,
      letter: letter,
      roundActive: roundActive,
      lobbyStarted: lobbyStarted
    });

    if (!lobbyStarted || gameOver) return;

    if (roundActive) {
      safeSend(connection, {
        type: 'roundStart',
        round: round,
        letter: letter,
        categories: categories,
        maxRounds: maxRounds,
        timeLeft: Math.max(1, timer)
      });
    } else {
      safeSend(connection, {
        type: 'hostResume',
        round: round,
        letter: letter,
        categories: categories,
        maxRounds: maxRounds,
        players: publicPlayers(),
        roundActive: false
      });
      if (lastRoundPayload) safeSend(connection, lastRoundPayload);
    }
  }

  function handleGuestMessage(message) {
    switch (message.type) {
      case 'welcome':
        myId = String(message.you || 'guest');
        players = sanitizePlayers(message.players);
        categories = sanitizeCategories(message.categories);
        maxRounds = sanitizeMaxRounds(message.maxRounds, maxRounds);
        setupBoard();
        updateScoreboard();
        updateRoundPill();
        hostPanel.classList.add('hidden');
        guestPanel.classList.add('hidden');
        onlineLobby.classList.remove('hidden');
        updateLobbyUI();
        if (message.lobbyStarted) {
          lobbyStarted = true;
          hideOverlay();
          if (liveProgress) liveProgress.classList.remove('hidden');
        }
        break;

      case 'lobby':
        if (lobbyStarted) return;
        setConnectionPaused(false);
        hideConnectionNotice();
        players = sanitizePlayers(message.players);
        categories = sanitizeCategories(message.categories);
        maxRounds = sanitizeMaxRounds(message.maxRounds, maxRounds);
        updateRoundPill();
        updateLobbyUI();
        break;

      case 'state':
        players = sanitizePlayers(message.players);
        categories = sanitizeCategories(message.categories);
        maxRounds = sanitizeMaxRounds(message.maxRounds, maxRounds);
        round = Math.max(0, Number(message.round) || round);
        letter = String(message.letter || letter).toUpperCase().slice(0, 1);
        lobbyStarted = Boolean(message.lobbyStarted);
        updateScoreboard();
        updateRoundPill();
        updateLobbyUI();
        if (lobbyStarted) hideOverlay();
        break;

      case 'hostResume':
        lobbyStarted = true;
        round = Math.max(0, Number(message.round) || round);
        letter = String(message.letter || letter).toUpperCase().slice(0, 1);
        categories = sanitizeCategories(message.categories || categories);
        maxRounds = sanitizeMaxRounds(message.maxRounds, maxRounds);
        if (Array.isArray(message.players)) {
          players = sanitizePlayers(message.players);
        }
        roundActive = false;
        setConnectionPaused(false);
        hideConnectionNotice();
        hideOverlay();
        updateScoreboard();
        updateRoundPill();
        updateRoundHint();
        break;

      case 'roundStart':
        beginRound(message);
        break;

      case 'playerOffline': {
        const offline = players.find(function (player) {
          return player.id === message.id;
        });
        if (offline) offline.connected = false;
        updateScoreboard();
        updateLobbyUI();
        showConnectionNotice(
          tr('online.playerOfflineTitle', { name: message.name || tr('online.opponentName') }),
          tr('online.playerOfflineMessage', { name: message.name || tr('online.opponentName') }),
          {
            tone: 'warning',
            countdown: Math.max(1, Math.round((Number(message.grace) || RECONNECT_GRACE_MS) / 1000))
          }
        );
        break;
      }

      case 'playerOnline': {
        const online = players.find(function (player) {
          return player.id === message.id;
        });
        if (online) {
          online.connected = true;
          online.auto = false;
        }
        updateScoreboard();
        updateLobbyUI();
        showConnectionNotice(
          tr('online.playerOnlineTitle', { name: message.name || tr('online.opponentName') }),
          tr('online.playerOnlineMessage', { name: message.name || tr('online.opponentName') }),
          { tone: 'ok', autoHide: 2600, hideContinue: true, hideLeave: true }
        );
        break;
      }

      case 'playerAuto': {
        const auto = players.find(function (player) {
          return player.id === message.id;
        });
        if (auto) auto.auto = true;
        updateScoreboard();
        showConnectionNotice(
          tr('online.playerAutoTitle', { name: message.name || tr('online.opponentName') }),
          tr('online.playerAutoMessage', { name: message.name || tr('online.opponentName') }),
          { tone: 'warning', autoHide: 4200, hideContinue: true, hideLeave: true }
        );
        break;
      }

      case 'roundEnd':
        finishRoundFromHost(message);
        break;

      case 'progress':
        progressByPlayer = sanitizeProgress(message.values);
        updateProgressDisplay();
        break;

      case 'timeUp':
        if (roundActive && !submitted.has(myId)) {
          submitMyAnswers(true);
        }
        break;

      case 'stopSound':
        playSound('stop');
        break;

      case 'playerLeft':
        players = players.filter(function (player) {
          return player.id !== message.id;
        });
        updateScoreboard();
        updateLobbyUI();
        break;

      case 'gameOver':
        goToResults(Array.isArray(message.results) ? message.results : []);
        break;

      case 'full':
        showLobbyError(tr('online.roomFull'));
        break;

      case 'started':
        showLobbyError(tr('online.gameStarted'));
        break;
    }
  }

  function handleJoin(message, connection) {
    const name = String(message.name || tr('online.guestName')).trim().slice(0, 18) ||
      tr('online.guestName');
    const existing = players.find(function (player) {
      return player.id === connection.peer;
    });

    if (existing) {
      hostConns.set(connection.peer, connection);
      markPlayerOnline(connection.peer, name);
      safeSend(connection, {
        type: 'welcome',
        you: connection.peer,
        players: publicPlayers(),
        categories: categories,
        maxRounds: maxRounds,
        lobbyStarted: lobbyStarted,
        resumed: true
      });
      sendStateTo(connection);
      broadcastLobby();
      updateLobbyUI();
      return;
    }

    if (lobbyStarted || gameOver) {
      hostConns.delete(connection.peer);
      safeSend(connection, { type: 'started' });
      window.setTimeout(function () {
        try {
          connection.close();
        } catch (error) {
          /* ignorar */
        }
      }, 200);
      return;
    }

    if (players.length >= MAX_PLAYERS) {
      hostConns.delete(connection.peer);
      safeSend(connection, { type: 'full' });
      window.setTimeout(function () {
        try {
          connection.close();
        } catch (error) {
          /* ignorar */
        }
      }, 200);
      return;
    }

    players.push({
      id: connection.peer,
      name: name,
      score: 0,
      isHost: false,
      connected: true
    });

    hostConns.set(connection.peer, connection);
    safeSend(connection, {
      type: 'welcome',
      you: connection.peer,
      players: publicPlayers(),
      categories: categories,
      maxRounds: maxRounds,
      lobbyStarted: lobbyStarted
    });
    broadcastLobby();
    updateLobbyUI();
    saveHostSnapshot();
  }

  function startGame() {
    if (!isHost || !hostReady || players.length < 2 || lobbyStarted) return;

    lobbyStarted = true;
    gameOver = false;
    maxRounds = readMaxRounds();
    round = 0;
    usedLetters = [];
    players.forEach(function (player) {
      player.score = 0;
      if (player.id !== myId && !player.connected) {
        player.auto = true;
        autoPlayers.add(player.id);
      }
    });

    setupBoard();
    updateScoreboard();
    hideOverlay();
    if (liveProgress) liveProgress.classList.remove('hidden');
    broadcastLobby();
    saveHostSnapshot();
    startNextRound();
  }

  function startNextRound() {
    if (!isHost || gameOver || !lobbyStarted) return;
    clearTimeout(finishTimer);

    if (players.length < 2) {
      broadcastGameOver(buildResults());
      return;
    }

    if (round >= maxRounds) {
      broadcastGameOver(buildResults());
      return;
    }

    round += 1;
    letter = pickLetter();
    hideOverlay();
    prepareRound(round, letter, ROUND_TIME);
    sendAll({
      type: 'roundStart',
      round: round,
      letter: letter,
      categories: categories,
      maxRounds: maxRounds,
      timeLeft: ROUND_TIME
    });
    saveHostSnapshot();
  }

  function beginRound(message) {
    if (gameOver) return;

    closeRoundModal();
    lobbyStarted = true;
    setConnectionPaused(false);
    hideConnectionNotice();
    const nextRound = Number(message.round);
    const nextLetter = String(message.letter || '').toUpperCase().slice(0, 1);

    maxRounds = sanitizeMaxRounds(message.maxRounds, maxRounds);
    round =
      Number.isFinite(nextRound) && nextRound > 0 && nextRound <= maxRounds
        ? nextRound
        : round + 1;
    letter = LETTERS.includes(nextLetter) ? nextLetter : pickLetter();
    categories = sanitizeCategories(message.categories || categories);
    setupBoard();
    hideOverlay();
    if (liveProgress) liveProgress.classList.remove('hidden');
    prepareRound(round, letter, message.timeLeft);
  }

  function prepareRound(roundValue, letterValue, timeLeft) {
    round = roundValue;
    letter = letterValue;
    answersByPlayer = {};
    penalties = {};
    submitted = new Set();
    progressByPlayer = {};
    readyPlayers = new Set();
    roundActive = true;
    lastRoundPayload = null;
    clearInterval(timerInterval);
    clearTimeout(finishTimer);
    players.forEach(function (player) {
      progressByPlayer[player.id] = 0;
    });

    if (isHost) {
      autoPlayers.forEach(function (id) {
        if (id === myId) return;
        if (!players.some(function (player) { return player.id === id; })) return;
        answersByPlayer[id] = sanitizeAnswers({});
        penalties[id] = 0;
        submitted.add(id);
      });
    }

    updateRoundPill();
    updateScoreboard();
    updateLetter();
    resetInputs();
    updateRoundHint();
    updateProgressDisplay();
    startTimer(timeLeft);
    enableInputs(true);
    sendMyProgress();

    const firstInput = categoryInputs.querySelector('input');
    if (firstInput) {
      window.setTimeout(function () {
        firstInput.focus();
      }, 140);
    }
  }

  function pickLetter() {
    if (usedLetters.length >= LETTERS.length) {
      usedLetters = [];
    }

    let candidate;

    do {
      candidate = LETTERS[Math.floor(Math.random() * LETTERS.length)];
    } while (usedLetters.includes(candidate));

    usedLetters.push(candidate);
    return candidate;
  }

  function startTimer(timeLeft) {
    const seconds = Number(timeLeft);
    timer = Number.isFinite(seconds) && seconds > 0
      ? Math.min(ROUND_TIME, Math.max(1, Math.floor(seconds)))
      : ROUND_TIME;
    clearInterval(timerInterval);
    updateTimerUI();
    timerInterval = window.setInterval(function () {
      if (connectionPaused) return;
      timer -= 1;
      updateTimerUI();

      if (timer <= 0) {
        clearInterval(timerInterval);
        handleTimeUp();
      }
    }, 1000);
  }

  function handleTimeUp() {
    if (!roundActive) return;

    if (!submitted.has(myId)) {
      submitMyAnswers(true);
    }

    if (isHost) {
      sendAll({ type: 'timeUp' });
      clearTimeout(finishTimer);
      finishTimer = window.setTimeout(function () {
        finishRound();
      }, 1400);
    }
  }

  function updateTimerUI() {
    const safeTimer = Math.max(0, timer);
    timerDisplay.textContent = formatTime(safeTimer);

    if (timerFill) {
      timerFill.style.width =
        Math.max(0, Math.min(100, (safeTimer / ROUND_TIME) * 100)) + '%';
    }

    if (timerBox) {
      timerBox.classList.toggle('low', safeTimer <= 20);
    }
  }

  function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return mins + ':' + (secs < 10 ? '0' : '') + secs;
  }

  function setupBoard() {
    categories = sanitizeCategories(categories);
    categoriesHeader.innerHTML = '';
    categoryInputs.innerHTML = '';

    categories.forEach(function (category) {
      const label = document.createElement('div');
      label.textContent = getCategoryName(category);
      categoriesHeader.appendChild(label);

      const input = document.createElement('input');
      input.type = 'text';
      input.name = 'answer-' + category;
      input.dataset.category = category;
      input.maxLength = 40;
      input.autocomplete = 'off';
      input.autocorrect = 'off';
      input.autocapitalize = 'none';
      input.spellcheck = false;
      input.setAttribute('aria-autocomplete', 'none');
      input.setAttribute('data-lpignore', 'true');
      input.setAttribute('data-1p-ignore', 'true');
      input.setAttribute('aria-label', getCategoryName(category));
      input.setAttribute('inputmode', 'text');
      input.setAttribute('enterkeyhint', 'done');
      input.disabled = true;

      input.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') {
          event.preventDefault();
          submitMyAnswers(false);
        }
      });

      input.addEventListener('input', function () {
        input.classList.remove('valid', 'invalid');
        updateProgressForMe();
        sendDraftAnswers();

        if (roundActive && !submitted.has(myId)) {
          pingTypingSound();
        }
      });

      input.addEventListener('blur', stopTypingSound);

      categoryInputs.appendChild(input);
    });
  }

  function getCategoryName(category) {
    return window.I18N ? window.I18N.categoryName(category) : category;
  }

  function resetInputs() {
    stopTypingSound();
    categoryInputs.querySelectorAll('input').forEach(function (input) {
      input.value = '';
      input.disabled = true;
      input.classList.remove('valid', 'invalid');
    });
  }

  function enableInputs(enabled) {
    categoryInputs.querySelectorAll('input').forEach(function (input) {
      input.disabled = !enabled;
    });
    submitBtn.disabled = !enabled;
  }

  function updateRoundPill() {
    if (roundPill) {
      roundPill.textContent = tr('game.round', { round: Math.max(1, round), max: maxRounds });
    }
  }

  function updateLetter() {
    currentLetterDisplay.textContent = letter;
    currentLetterDisplay.classList.remove('is-dealing');
    void currentLetterDisplay.offsetWidth;
    currentLetterDisplay.classList.add('is-dealing');
  }

  function updateRoundHint() {
    if (!turnHint) return;

    if (!roundActive) {
      turnHint.textContent = tr('online.roundEnded');
      return;
    }

    const activePlayers = players.filter(function (player) {
      return player.connected;
    });

    if (submitted.has(myId) && activePlayers.every(function (player) {
      return submitted.has(player.id);
    })) {
      turnHint.textContent = tr('online.answersComplete');
      return;
    }

    if (submitted.has(myId)) {
      turnHint.textContent = tr('online.answersSent');
      return;
    }

    if (activePlayers.some(function (player) {
      return player.id !== myId && submitted.has(player.id);
    })) {
      turnHint.textContent = tr('online.opponentSent');
      return;
    }

    turnHint.textContent = tr('online.letterHint', { letter: letter });
  }

  function updateScoreboard() {
    scoresContainer.innerHTML = '';

    players.forEach(function (player) {
      const row = document.createElement('div');
      row.className = 'player-score';

      if (player.id === myId) {
        row.classList.add('current');
      }

      const name = document.createElement('span');
      const isAuto = player.auto || autoPlayers.has(player.id);
      name.textContent =
        player.name +
        (player.id === myId ? tr('common.youSuffix') : '') +
        (isAuto ? tr('online.autoSuffix') : '');
      if (!player.connected) row.classList.add('is-offline');

      const score = document.createElement('span');
      score.textContent = player.score;

      row.appendChild(name);
      row.appendChild(score);
      scoresContainer.appendChild(row);
    });
  }

  function updateProgressForMe() {
    const filled = countMyFilled();

    if (isHost) {
      progressByPlayer[myId] = filled;
      broadcastProgress();
      return;
    }

    progressByPlayer[myId] = filled;
    updateProgressDisplay();
    send({ type: 'progress', filled: filled });
  }

  function countMyFilled() {
    let filled = 0;

    categoryInputs.querySelectorAll('input').forEach(function (input) {
      if (input.value.trim().length > 0) filled += 1;
    });

    return filled;
  }

  function sendMyProgress() {
    const filled = countMyFilled();

    if (isHost) {
      progressByPlayer[myId] = filled;
      broadcastProgress();
      return;
    }

    send({ type: 'progress', filled: filled });
    updateProgressDisplay();
  }

  function broadcastProgress() {
    if (!isHost) return;

    sendAll({
      type: 'progress',
      values: progressByPlayer,
      total: categories.length
    });
    updateProgressDisplay();
  }

  function updateProgressDisplay() {
    if (!liveProgressText) return;

    let roomFilled = 0;
    let roomTotal = 0;

    players.forEach(function (player) {
      roomFilled += Number(progressByPlayer[player.id]) || 0;
      roomTotal += categories.length;
    });

    const mine = Number(progressByPlayer[myId]) || 0;
    liveProgressText.textContent =
      tr('game.progressYou', { filled: mine, total: categories.length }) +
      ' · ' +
      tr('game.progressRoom', { filled: roomFilled, total: roomTotal });
  }

  function readAnswersFromInputs() {
    const answers = {};

    categoryInputs.querySelectorAll('input').forEach(function (input) {
      answers[input.dataset.category] = input.value.trim();
    });

    return answers;
  }

  function captureMyAnswers() {
    if (!roundActive || submitted.has(myId)) return;

    answersByPlayer[myId] = sanitizeAnswers(readAnswersFromInputs());
    submitted.add(myId);
  }

  function sendDraftAnswers() {
    if (isHost || !roundActive || submitted.has(myId)) return;
    send({ type: 'draft', answers: readAnswersFromInputs() });
  }

  function submitMyAnswers(autoSubmit) {
    if (!roundActive || submitted.has(myId)) return;

    const inputs = categoryInputs.querySelectorAll('input');
    const answers = readAnswersFromInputs();

    let penalty = 0;

    if (!autoSubmit) {
      const requiredValid = ['name', 'country'].every(function (category) {
        return isAnswerValid(category, answers[category] || '');
      });

      if (!requiredValid) {
        const proceed = confirm(tr('online.requiredMissing'));

        if (!proceed) return;

        penalty = 5;
      }
    }

    submitted.add(myId);
    answersByPlayer[myId] = answers;
    penalties[myId] = penalty;
    clearInterval(timerInterval);
    stopTypingSound();

    const valid = validateAnswers(answers);

    inputs.forEach(function (input) {
      const category = input.dataset.category;
      input.disabled = true;
      input.classList.toggle('valid', Boolean(valid[category]));
      input.classList.toggle('invalid', !valid[category] && input.value.trim().length > 0);
    });

    submitBtn.disabled = true;

    if (!autoSubmit) {
      playSound('stop');
      if (isHost) {
        sendAll({ type: 'stopSound' });
      }
    }

    updateRoundHint();
    updateProgressForMe();

    if (!isHost) {
      send({ type: 'answers', answers: answers, penalty: penalty, manual: !autoSubmit });
      return;
    }

    if (autoSubmit) {
      maybeFinishRound();
      return;
    }

    finishRound();
  }

  function maybeFinishRound() {
    if (!isHost || !roundActive) return;

    const activePlayers = players.filter(function (player) {
      return player.connected;
    });

    if (activePlayers.every(function (player) {
      return submitted.has(player.id);
    })) {
      finishRound();
    }
  }

  function finishRound() {
    if (!isHost || !roundActive) return;

    captureMyAnswers();
    roundActive = false;
    stopTypingSound();
    clearInterval(timerInterval);
    clearTimeout(finishTimer);

    const payloadPlayers = calculateRoundScores();
    const payload = {
      type: 'roundEnd',
      round: round,
      letter: letter,
      players: payloadPlayers,
      final: round >= maxRounds
    };

    lastRoundPayload = payload;
    updateRoundHint();
    sendAll(payload);
    markAnswersFromResult(payload);
    showRoundModal(payload);
    saveHostSnapshot();
  }

  function calculateRoundScores() {
    const result = players.map(function (player) {
      const answers = sanitizeAnswers(answersByPlayer[player.id]);
      return {
        id: player.id,
        name: player.name,
        answers: answers,
        valid: validateAnswers(answers),
        points: 0,
        penalty: clampPenalty(penalties[player.id]),
        score: player.score
      };
    });

    categories.forEach(function (category) {
      const groups = {};

      result.forEach(function (player) {
        if (!player.valid[category]) return;
        const key = normalize(player.answers[category] || '');
        if (!key) return;
        if (!groups[key]) groups[key] = [];
        groups[key].push(player);
      });

      const groupKeys = Object.keys(groups);
      const totalValidAnswers = groupKeys.reduce(function (sum, key) {
        return sum + groups[key].length;
      }, 0);

      groupKeys.forEach(function (key) {
        const group = groups[key];
        let points = 10;

        if (totalValidAnswers === 1) {
          points = 20;
        } else if (group.length > 1) {
          points = 5;
        }

        group.forEach(function (player) {
          player.points += points;
        });
      });
    });

    result.forEach(function (player) {
      player.score = player.score - player.penalty + player.points;
      const original = players.find(function (item) {
        return item.id === player.id;
      });
      if (original) original.score = player.score;
    });

    updateScoreboard();
    return result;
  }

  function finishRoundFromHost(message) {
    if (gameOver) return;

    roundActive = false;
    stopTypingSound();
    clearInterval(timerInterval);
    clearTimeout(finishTimer);
    round = Number(message.round) || round;
    letter = String(message.letter || letter).toUpperCase().slice(0, 1);

    const payloadPlayers = sanitizeResultPlayers(message.players);
    payloadPlayers.forEach(function (incoming) {
      const player = players.find(function (item) {
        return item.id === incoming.id;
      });

      if (player) {
        player.name = incoming.name;
        player.score = incoming.score;
      }
    });

    updateScoreboard();
    updateRoundHint();

    const payload = {
      type: 'roundEnd',
      round: round,
      letter: letter,
      players: payloadPlayers,
      final: Boolean(message.final)
    };

    markAnswersFromResult(payload);
    showRoundModal(payload);
  }

  function markAnswersFromResult(payload) {
    const me = payload.players.find(function (player) {
      return player.id === myId;
    });

    if (!me) return;

    const inputs = categoryInputs.querySelectorAll('input');

    inputs.forEach(function (input) {
      const category = input.dataset.category;
      const answer = me.answers && me.answers[category] ? me.answers[category] : '';

      if (!input.value.trim() && answer) {
        input.value = answer;
      }

      input.disabled = true;
      const value = input.value.trim();
      input.classList.toggle('valid', Boolean(me.valid && me.valid[category]));
      input.classList.toggle('invalid', Boolean(me.valid && !me.valid[category] && value.length > 0));
    });

    submitBtn.disabled = true;
  }

  function showRoundModal(payload) {
    closeRoundModal();

    const modal = document.createElement('div');
    modal.className = 'game-modal';

    const card = document.createElement('div');
    card.className = 'game-modal-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');

    const title = document.createElement('h2');
    title.className = 'game-modal-title';
    title.textContent = tr('online.roundEndTitle', { round: payload.round });

    const subtitle = document.createElement('p');
    subtitle.className = 'game-modal-subtitle';
    subtitle.textContent = tr('online.roundEndSubtitleMulti', { letter: payload.letter });

    const body = document.createElement('div');
    body.className = 'game-modal-body';

    categories.forEach(function (category) {
      const row = document.createElement('div');
      row.className = 'game-modal-row online-answer-row';

      const label = document.createElement('span');
      label.textContent = getCategoryName(category);

      const value = document.createElement('strong');
      value.textContent = payload.players.map(function (player) {
        const answer = player.answers && player.answers[category];
        return player.name + ': ' + (answer || '—');
      }).join('  ·  ');

      row.appendChild(label);
      row.appendChild(value);
      body.appendChild(row);
    });

    const detailsBody = document.createElement('div');
    detailsBody.className = 'game-details hidden';

    const detailsTitle = document.createElement('p');
    detailsTitle.className = 'game-details-title';
    detailsTitle.textContent = tr('game.detailsTitle');
    detailsBody.appendChild(detailsTitle);

    categories.forEach(function (category) {
      const rowEl = document.createElement('div');
      rowEl.className = 'game-detail-row';

      const top = document.createElement('div');
      top.className = 'game-detail-top';

      const categoryLabel = document.createElement('span');
      categoryLabel.className = 'game-detail-cat';
      categoryLabel.textContent = getCategoryName(category);

      top.appendChild(categoryLabel);
      rowEl.appendChild(top);

      payload.players.forEach(function (player) {
        const answer = player.answers && player.answers[category] ? player.answers[category] : '';
        const valid = Boolean(player.valid && player.valid[category]);
        const line = document.createElement('div');
        line.className = 'game-detail-line game-detail-player';

        if (valid) {
          line.classList.add('is-correct');
        } else if (answer) {
          line.classList.add('is-wrong');
        } else {
          line.classList.add('is-empty');
        }

        const name = document.createElement('span');
        name.textContent = player.name + (player.id === myId ? tr('common.youSuffix') : '');

        const value = document.createElement('strong');
        value.textContent = (answer || '—') + (valid ? ' ✓' : answer ? ' ✗' : '');

        line.appendChild(name);
        line.appendChild(value);
        rowEl.appendChild(line);
      });

      const suggestion = pickSuggestion(category);

      if (suggestion) {
        const line = document.createElement('div');
        line.className = 'game-detail-line';

        const label = document.createElement('span');
        label.textContent = tr('game.correctAnswer');

        const value = document.createElement('strong');
        value.textContent = suggestion;

        line.appendChild(label);
        line.appendChild(value);
        rowEl.appendChild(line);
      }

      detailsBody.appendChild(rowEl);
    });

    const scoresBody = document.createElement('div');
    scoresBody.className = 'game-modal-body';

    payload.players.forEach(function (player) {
      const row = document.createElement('div');
      row.className = 'game-modal-row';

      const label = document.createElement('span');
      label.textContent = player.name + (player.id === myId ? tr('common.youSuffix') : '');

      const value = document.createElement('strong');
      value.textContent =
        tr('online.points', { points: player.points }) +
        (player.penalty ? ' · -' + player.penalty + ' pts' : '') +
        ' · ' + player.score + ' pts';

      row.appendChild(label);
      row.appendChild(value);
      scoresBody.appendChild(row);
    });

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-primary';
    button.textContent = payload.final ? tr('online.seeResult') : tr('online.nextRound');
    button.addEventListener('click', function () {
      if (payload.final) {
        handleFinalContinue();
        return;
      }

      handleNextRound();
    });

    const revealButton = document.createElement('button');
    revealButton.type = 'button';
    revealButton.className = 'btn btn-ghost';
    revealButton.textContent = tr('game.revealAnswers');
    revealButton.setAttribute('aria-expanded', 'false');
    revealButton.addEventListener('click', function () {
      const showing = detailsBody.classList.contains('hidden');
      detailsBody.classList.toggle('hidden', !showing);
      body.classList.toggle('hidden', showing);
      revealButton.textContent = showing ? tr('game.hideAnswers') : tr('game.revealAnswers');
      revealButton.setAttribute('aria-expanded', String(showing));
    });

    const actions = document.createElement('div');
    actions.className = 'game-modal-actions';
    actions.appendChild(revealButton);
    actions.appendChild(button);

    card.appendChild(title);
    card.appendChild(subtitle);
    card.appendChild(body);
    card.appendChild(detailsBody);
    card.appendChild(scoresBody);
    card.appendChild(actions);
    modal.appendChild(card);
    document.body.appendChild(modal);
    roundModal = modal;

    window.setTimeout(function () {
      button.focus();
    }, 60);
  }

  function closeRoundModal() {
    if (!roundModal) return;
    roundModal.remove();
    roundModal = null;
  }

  function handleNextRound() {
    closeRoundModal();
    readyPlayers.add(myId);

    if (isHost) {
      startNextRound();
      return;
    }

    send({ type: 'ready' });
    showWaitingOverlay(tr('online.waitingNextRound'));
  }

  function handleFinalContinue() {
    closeRoundModal();
    readyPlayers.add(myId);

    if (isHost) {
      broadcastGameOver(buildResults());
      return;
    }

    send({ type: 'ready' });
    showWaitingOverlay(tr('online.waitingHostResult'));
  }

  function clearDisconnectTimer(id) {
    const timer = disconnectTimers.get(id);
    if (!timer) return;
    clearTimeout(timer);
    disconnectTimers.delete(id);
  }

  function markPlayerOffline(id, name, grace) {
    const player = players.find(function (item) {
      return item.id === id;
    });

    if (!player || id === myId) return;

    if (!lobbyStarted) {
      removePlayer(id, false);
      saveHostSnapshot();
      return;
    }

    if (!player.connected && disconnectTimers.has(id)) return;

    player.connected = false;
    player.auto = false;
    const displayName = String(name || player.name || tr('online.guestName')).slice(0, 18);

    updateScoreboard();
    updateLobbyUI();
    updateRoundHint();

    sendAll({
      type: 'playerOffline',
      id: id,
      name: displayName,
      grace: Number(grace) || RECONNECT_GRACE_MS
    });

    showConnectionNotice(
      tr('online.playerOfflineTitle', { name: displayName }),
      tr('online.playerOfflineMessage', { name: displayName }),
      {
        tone: 'warning',
        countdown: Math.max(1, Math.round((Number(grace) || RECONNECT_GRACE_MS) / 1000))
      }
    );

    scheduleAutoPlay(id, displayName, grace);
    saveHostSnapshot();
  }

  function scheduleAutoPlay(id, name, grace) {
    clearDisconnectTimer(id);
    const delay = Math.max(1000, Number(grace) || RECONNECT_GRACE_MS);
    const timer = window.setTimeout(function () {
      disconnectTimers.delete(id);
      enableAutoPlayer(id, name);
    }, delay);
    disconnectTimers.set(id, timer);
  }

  function enableAutoPlayer(id, name) {
    const player = players.find(function (item) {
      return item.id === id;
    });

    if (!player || player.connected) return;

    autoPlayers.add(id);
    player.auto = true;

    if (lobbyStarted && !gameOver) {
      sendAll({
        type: 'playerAuto',
        id: id,
        name: String(name || player.name || tr('online.guestName')).slice(0, 18)
      });

      showConnectionNotice(
        tr('online.playerAutoTitle', { name: player.name }),
        tr('online.playerAutoMessage', { name: player.name }),
        { tone: 'warning', autoHide: 4200, hideContinue: true, hideLeave: true }
      );

      if (roundActive && !submitted.has(id)) {
        answersByPlayer[id] = sanitizeAnswers({});
        penalties[id] = 0;
        submitted.add(id);
        updateRoundHint();
        maybeFinishRound();
      }
    }

    updateScoreboard();
    updateLobbyUI();
    saveHostSnapshot();
  }

  function markPlayerOnline(id, name) {
    const player = players.find(function (item) {
      return item.id === id;
    });

    if (!player) return;

    const wasAuto = autoPlayers.has(id) || Boolean(player.auto);
    clearDisconnectTimer(id);
    autoPlayers.delete(id);
    player.connected = true;
    player.auto = false;
    if (name) player.name = String(name).slice(0, 18);

    if (wasAuto && roundActive && submitted.has(id)) {
      submitted.delete(id);
      answersByPlayer[id] = sanitizeAnswers({});
      penalties[id] = 0;
    }

    updateScoreboard();
    updateLobbyUI();
    updateRoundHint();

    if (lobbyStarted && !gameOver) {
      sendAll({
        type: 'playerOnline',
        id: id,
        name: player.name
      });
      showConnectionNotice(
        tr('online.playerOnlineTitle', { name: player.name }),
        tr('online.playerOnlineMessage', { name: player.name }),
        { tone: 'ok', autoHide: 2600, hideContinue: true, hideLeave: true }
      );
    }

    saveHostSnapshot();
  }

  function handlePeerLeave(id, reason) {
    if (reason === 'replaced') {
      if (!lobbyStarted) {
        removePlayer(id, false);
        saveHostSnapshot();
        return;
      }
      enableAutoPlayer(id);
      return;
    }

    markPlayerOffline(id);
  }

  function becomeHost(info) {
    if (isHost) return;

    isHost = true;
    roomCode = String((info && info.room) || roomCode);
    myId = myId || 'guest';

    try {
      const guestToken = localStorage.getItem('onlineGuestToken');
      if (guestToken) localStorage.setItem('onlineHostToken', guestToken);
      localStorage.setItem('onlineRole', 'host');
      localStorage.setItem('onlineRoomCode', roomCode);
    } catch (error) {
      /* armazenamento indisponível */
    }
    hostReady = true;
    conn = null;
    guestConnected = false;
    leaving = false;
    setConnectionPaused(false);
    updateMatchCode();

    const oldHost = players.find(function (player) {
      return player.id === 'host';
    });
    if (oldHost) {
      oldHost.connected = false;
      oldHost.auto = true;
      autoPlayers.add('host');
    }

    players.forEach(function (player) {
      if (player.id === myId) {
        player.connected = true;
        player.auto = false;
        player.isHost = true;
      }
    });

    setupBoard();
    updateScoreboard();
    updateLobbyUI();
    updateRoundPill();

    if (!lobbyStarted) {
      overlay.classList.remove('hidden');
      overlayTitle.textContent = tr('online.createRoomTitle');
      overlaySubtitle.textContent = tr('online.shareCode');
      hostPanel.classList.remove('hidden');
      guestPanel.classList.add('hidden');
      onlineLobby.classList.remove('hidden');
      statusEl.classList.remove('is-error');
      broadcastLobby();
      showConnectionNotice(
        tr('online.promotedTitle'),
        tr('online.promotedMessage'),
        { tone: 'ok', autoHide: 4200, hideContinue: true, hideLeave: true }
      );
      saveHostSnapshot();
      return;
    }

    hideOverlay();
    showConnectionNotice(
      tr('online.promotedTitle'),
      tr('online.promotedMessage'),
      { tone: 'ok', autoHide: 4200, hideContinue: true, hideLeave: true }
    );

    roundActive = false;
    closeRoundModal();

    if (round > 0) {
      prepareRound(round, letter || pickLetter(), ROUND_TIME);
      sendAll({
        type: 'roundStart',
        round: round,
        letter: letter,
        categories: categories,
        maxRounds: maxRounds,
        timeLeft: ROUND_TIME
      });
    } else {
      startNextRound();
    }

    saveHostSnapshot();
  }

  function continueConnection() {
    playSound('button');

    if (isHost) {
      if (peer && !peer._closed && typeof peer.reconnectNow === 'function') {
        if (typeof peer.isConnected === 'function' && peer.isConnected()) {
          setConnectionPaused(false);
          hideConnectionNotice();
          updateRoundHint();
          return;
        }
        peer.reconnectNow();
        return;
      }
      createHostPeer();
      return;
    }

    if (peer && !peer._closed && typeof peer.reconnectNow === 'function') {
      if (typeof peer.isConnected === 'function' && peer.isConnected()) {
        setConnectionPaused(false);
        hideConnectionNotice();
        updateRoundHint();
        if (conn && conn.open) safeSend(conn, { type: 'syncRequest' });
        return;
      }
      peer.reconnectNow();
      return;
    }

    if (peer && typeof peer.reconnect === 'function') {
      try {
        peer.reconnect();
        return;
      } catch (error) {
        /* tentar de novo abaixo */
      }
    }

    connectToHost(roomCode || savedRoomCode);
  }

  function leaveMatchFromBanner() {
    if (isHost) clearHostSnapshot();
    leaveOnline();
  }

  function removePlayer(id, notify) {
    const removed = players.find(function (player) {
      return player.id === id;
    });

    if (!removed) return;

    players = players.filter(function (player) {
      return player.id !== id;
    });
    submitted.delete(id);
    readyPlayers.delete(id);
    delete answersByPlayer[id];
    delete penalties[id];
    delete progressByPlayer[id];

    if (notify && isHost) {
      sendAll({ type: 'playerLeft', id: id, name: removed.name });
    }

    updateScoreboard();

    if (!isHost) return;

    if (!lobbyStarted) {
      broadcastLobby();
      updateLobbyUI();
      return;
    }

    if (players.length < 2) {
      broadcastGameOver(buildResults());
      return;
    }

    broadcastProgress();

    if (roundActive) {
      updateRoundHint();
      maybeFinishRound();
    }
  }

  function validateAnswers(answers) {
    const valid = {};

    categories.forEach(function (category) {
      valid[category] = isAnswerValid(category, answers[category] || '');
    });

    return valid;
  }

  function isAnswerValid(category, answer) {
    if (!answer || !startsWithLetter(answer)) return false;

    if (category === 'name') {
      return normalize(answer).length >= 1;
    }

    if (category === 'profession') {
      return normalize(answer).length >= 3;
    }

    const dictionaries = getCategoryDictionaries(category);
    return dictionaries.some(function (dictionary) {
      return dictionary.some(function (word) {
        return matchesAnswer(category, answer, word);
      });
    });
  }

  function matchesAnswer(category, answer, word) {
    const helper = window.KwehaText;
    if (helper && typeof helper.matchesEntry === 'function') {
      return helper.matchesEntry(category, answer, word);
    }

    return normalize(answer) === normalize(word);
  }

  function getCategoryDictionaries(category) {
    const seen = new Set();
    const list = [];

    function addDictionary(dictionary) {
      if (!Array.isArray(dictionary) || seen.has(dictionary)) return;
      seen.add(dictionary);
      list.push(dictionary);
    }

    addDictionary(words.categories && words.categories[category]);

    if (window.STOP_WORDS_BY_LANG) {
      Object.keys(window.STOP_WORDS_BY_LANG).forEach(function (languageKey) {
        const languageData = window.STOP_WORDS_BY_LANG[languageKey];
        addDictionary(languageData && languageData.categories && languageData.categories[category]);
      });
    }

    return list;
  }

  function pickSuggestion(category) {
    const list = category === 'name'
      ? words.names || []
      : getCategoryDictionaries(category).reduce(function (all, dictionary) {
          return all.concat(dictionary);
        }, []);

    for (let i = 0; i < list.length; i += 1) {
      if (startsWithLetter(list[i])) return list[i];
    }

    return '';
  }

  function startsWithLetter(text) {
    return normalize(text).startsWith(normalize(letter));
  }

  function normalize(text) {
    const helper = window.KwehaText;
    if (helper && typeof helper.normalize === 'function') {
      return helper.normalize(text);
    }

    return String(text)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function sanitizeAnswers(value) {
    const result = {};

    categories.forEach(function (category) {
      const answer = value && typeof value === 'object' ? value[category] : '';
      result[category] = typeof answer === 'string' ? answer.slice(0, 40) : '';
    });

    return result;
  }

  function sanitizeCategories(value) {
    const list = Array.isArray(value) ? value : [];
    const valid = list.filter(function (category) {
      return ALLOWED_CATEGORIES.includes(category);
    });

    return Array.from(new Set(['name', 'country', ...valid]));
  }

  function sanitizePlayers(value) {
    const list = Array.isArray(value) ? value : [];
    return list.filter(function (player) {
      return player && typeof player.id === 'string';
    }).map(function (player) {
      return {
        id: player.id,
        name: String(player.name || tr('common.player')).slice(0, 18),
        score: Number(player.score) || 0,
        isHost: Boolean(player.isHost),
        connected: player.connected !== false,
        auto: Boolean(player.auto)
      };
    });
  }

  function sanitizeResultPlayers(value) {
    const list = Array.isArray(value) ? value : [];
    return list.filter(function (player) {
      return player && typeof player.id === 'string';
    }).map(function (player) {
      return {
        id: player.id,
        name: String(player.name || tr('common.player')).slice(0, 18),
        answers: sanitizeAnswers(player.answers),
        valid: player.valid && typeof player.valid === 'object' ? player.valid : {},
        points: Number(player.points) || 0,
        penalty: clampPenalty(player.penalty),
        score: Number(player.score) || 0
      };
    });
  }

  function sanitizeProgress(value) {
    const result = {};

    if (value && typeof value === 'object') {
      Object.keys(value).forEach(function (key) {
        result[key] = clampProgress(value[key]);
      });
    }

    return result;
  }

  function clampProgress(value) {
    const number = Math.max(0, Math.floor(Number(value) || 0));
    return Math.min(number, categories.length);
  }

  function clampPenalty(value) {
    return Number(value) === 5 ? 5 : 0;
  }

  function publicPlayers() {
    return players.map(function (player) {
      return {
        id: player.id,
        name: player.name,
        score: player.score,
        isHost: player.isHost,
        connected: player.connected,
        auto: autoPlayers.has(player.id) || Boolean(player.auto)
      };
    });
  }

  function loadCategories() {
    try {
      const stored = JSON.parse(localStorage.getItem('selectedCategories') || '[]');
      return sanitizeCategories(stored);
    } catch (error) {
      return ['name', 'country'];
    }
  }

  function buildResults() {
    return players
      .map(function (player) {
        return { name: player.name, score: player.score };
      })
      .sort(function (a, b) {
        return b.score - a.score;
      });
  }

  function broadcastLobby() {
    if (!isHost) return;

    sendAll({
      type: 'lobby',
      players: publicPlayers(),
      categories: categories,
      maxRounds: maxRounds
    });
  }

  function updateLobbyUI() {
    if (!onlineLobby || !onlinePlayerList) return;

    onlinePlayerList.innerHTML = '';

    players.forEach(function (player) {
      const item = document.createElement('li');
      item.className = 'online-player-item';

      const name = document.createElement('span');
      const isAuto = player.auto || autoPlayers.has(player.id);
      name.textContent =
        player.name +
        (player.id === myId ? tr('common.youSuffix') : '') +
        (isAuto ? tr('online.autoSuffix') : '');

      const badge = document.createElement('span');
      badge.className = 'online-player-badge';
      badge.textContent = isAuto
        ? tr('online.autoLabel')
        : !player.connected
          ? tr('online.offlineLabel')
          : player.isHost
            ? tr('online.hostName')
            : tr('online.guestName');
      if (!player.isHost) badge.classList.add('is-guest');

      item.appendChild(name);
      item.appendChild(badge);
      onlinePlayerList.appendChild(item);
    });

    if (onlinePlayersLabel) {
      onlinePlayersLabel.textContent = tr('online.playersInRoom', {
        count: players.length,
        max: MAX_PLAYERS
      });
    }

    if (isHost) {
      startOnlineBtn.classList.remove('hidden');
      startOnlineBtn.disabled = players.length < 2 || lobbyStarted || !hostReady;
      statusEl.classList.remove('is-error');

      if (!hostReady) {
        statusEl.textContent = tr('online.creatingRoom');
      } else if (players.length < 2) {
        statusEl.textContent = tr('online.waitingPlayers', {
          count: players.length,
          max: MAX_PLAYERS
        });
      } else {
        statusEl.textContent = tr('online.hostStartHint');
      }
      return;
    }

    startOnlineBtn.classList.add('hidden');
    statusEl.classList.remove('is-error');
    statusEl.textContent = tr('online.waitingLobbyHost');
  }

  function broadcastGameOver(results) {
    if (gameOver) return;

    gameOver = true;
    roundActive = false;
    clearInterval(timerInterval);
    clearTimeout(finishTimer);
    sendAll({ type: 'gameOver', results: results });
    window.setTimeout(function () {
      goToResults(results);
    }, 250);
  }

  function goToResults(results) {
    gameOver = true;
    roundActive = false;
    stopTypingSound();
    clearInterval(timerInterval);
    clearTimeout(finishTimer);

    if (!gameRecorded && window.STOP_AUTH) {
      gameRecorded = true;
      const mine = players.find(function (player) {
        return player.id === myId;
      });

      if (mine && window.STOP_AUTH.getUser()) {
        const bestScore = results.reduce(function (best, player) {
          return Math.max(best, Number(player.score) || 0);
        }, Number.NEGATIVE_INFINITY);

        window.STOP_AUTH.recordGame({
          score: mine.score,
          won: mine.score >= bestScore
        }).catch(function () {
          /* offline ou sessão expirada: o jogo continua normalmente */
        });
      }
    }

    closeRoundModal();
    hideOverlay();
    disconnectTimers.forEach(function (timer) {
      clearTimeout(timer);
    });
    disconnectTimers.clear();
    autoPlayers.clear();
    if (isHost) clearHostSnapshot();
    localStorage.setItem('gameResults', JSON.stringify(results));
    localStorage.setItem('gameMode', 'online');
    window.location.href = '/winner';
  }

  function askSurrender(messageKey) {
    if (!surrenderModal || !surrenderConfirmBtn || !surrenderCancelBtn) {
      return Promise.resolve(window.confirm(tr(messageKey)));
    }

    surrenderMessage.textContent = tr(messageKey);
    surrenderModal.classList.remove('hidden');

    return new Promise(function (resolve) {
      let settled = false;

      function finish(value) {
        if (settled) return;
        settled = true;
        surrenderModal.classList.add('hidden');
        surrenderConfirmBtn.removeEventListener('click', onConfirm);
        surrenderCancelBtn.removeEventListener('click', onCancel);
        surrenderModal.removeEventListener('click', onBackdrop);
        document.removeEventListener('keydown', onKeydown);
        resolve(value);
      }

      function onConfirm() {
        finish(true);
      }

      function onCancel() {
        finish(false);
      }

      function onBackdrop(event) {
        if (event.target === surrenderModal) finish(false);
      }

      function onKeydown(event) {
        if (event.key === 'Escape') {
          event.preventDefault();
          finish(false);
        }
      }

      surrenderConfirmBtn.addEventListener('click', onConfirm);
      surrenderCancelBtn.addEventListener('click', onCancel);
      surrenderModal.addEventListener('click', onBackdrop);
      document.addEventListener('keydown', onKeydown);
      window.setTimeout(function () {
        surrenderCancelBtn.focus();
      }, 30);
    });
  }

  async function surrender() {
    if (gameOver) return;

    if (!guestConnected && !isHost) {
      leaveOnline();
      return;
    }

    playSound('button');

    if (!(await askSurrender('online.surrenderConfirm'))) {
      return;
    }

    if (isHost) {
      clearHostSnapshot();
      leaving = true;
      closeConnection();
      window.location.href = '/menu';
      return;
    }

    send({ type: 'surrender' });
    leaving = true;
    window.setTimeout(function () {
      closeConnection();
      window.location.href = '/menu';
    }, 150);
  }

  function send(message) {
    if (!conn || !conn.open) return false;
    return safeSend(conn, message);
  }

  function sendAll(message) {
    if (!isHost) return;

    hostConns.forEach(function (connection) {
      if (connection.open) safeSend(connection, message);
    });
  }

  function sendAllExcept(excludePeer, message) {
    if (!isHost) return;

    hostConns.forEach(function (connection, peerId) {
      if (peerId !== excludePeer && connection.open) safeSend(connection, message);
    });
  }

  function safeSend(connection, message) {
    try {
      connection.send(message);
      return true;
    } catch (error) {
      return false;
    }
  }

  function copyCode() {
    if (!roomCode) return;

    const done = function () {
      copyBtn.textContent = tr('online.copied');
      window.setTimeout(function () {
        copyBtn.textContent = tr('online.copyCode');
      }, 1800);
    };

    const fallback = function () {
      const temp = document.createElement('textarea');
      temp.value = roomCode;
      document.body.appendChild(temp);
      temp.select();

      try {
        document.execCommand('copy');
        done();
      } catch (error) {
        /* copiar manualmente */
      }

      temp.remove();
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(roomCode).then(done).catch(fallback);
      return;
    }

    fallback();
  }

  function showLobbyError(message) {
    overlay.classList.remove('hidden');
    overlayTitle.textContent =
      isHost ? tr('online.createErrorTitle') : tr('online.joinErrorTitle');
    overlaySubtitle.textContent = '';
    statusEl.textContent = message;
    statusEl.classList.add('is-error');
    cancelBtn.classList.remove('hidden');
    cancelBtn.textContent = tr('online.backToMenu');
    onlineLobby.classList.add('hidden');

    if (isHost) {
      hostPanel.classList.add('hidden');
      guestPanel.classList.add('hidden');
      return;
    }

    hostPanel.classList.add('hidden');
    guestPanel.classList.remove('hidden');
    codeInput.value = roomCode || savedRoomCode;
  }

  function showDisconnected() {
    guestConnected = false;
    roundActive = false;
    clearInterval(timerInterval);
    clearTimeout(finishTimer);
    closeRoundModal();
    overlay.classList.remove('hidden');
    overlayTitle.textContent = tr('online.connectionLost');
    overlaySubtitle.textContent = tr('online.connectionLostSubtitle');
    hostPanel.classList.add('hidden');
    guestPanel.classList.add('hidden');
    onlineLobby.classList.add('hidden');
    statusEl.textContent = tr('online.cannotContinue');
    statusEl.classList.add('is-error');
    cancelBtn.classList.remove('hidden');
    cancelBtn.textContent = tr('online.backToMenu');
  }

  function showWaitingOverlay(message) {
    overlay.classList.remove('hidden');
    overlayTitle.textContent = tr('online.waitTitle');
    overlaySubtitle.textContent = '';
    hostPanel.classList.add('hidden');
    guestPanel.classList.add('hidden');
    onlineLobby.classList.add('hidden');
    statusEl.textContent = message;
    statusEl.classList.remove('is-error');
    cancelBtn.classList.add('hidden');
  }

  function hideOverlay() {
    overlay.classList.add('hidden');
    statusEl.classList.remove('is-error');
    cancelBtn.classList.remove('hidden');
    cancelBtn.textContent = tr('common.cancel');
  }

  function leaveOnline() {
    if (window.SoundManager) {
      window.SoundManager.play('button');
    }

    leaving = true;
    if (isHost) clearHostSnapshot();
    disconnectTimers.forEach(function (timer) {
      clearTimeout(timer);
    });
    disconnectTimers.clear();
    closeConnection();
    window.location.href = '/menu';
  }

  function closeConnection() {
    hostConns.forEach(function (connection) {
      try {
        connection.close();
      } catch (error) {
        /* ignorar */
      }
    });
    hostConns.clear();

    try {
      if (conn) conn.close();
    } catch (error) {
      /* ignorar */
    }

    try {
      if (peer) peer.destroy();
    } catch (error) {
      /* ignorar */
    }

    conn = null;
    peer = null;
  }

  function playSound(name) {
    if (window.SoundManager) {
      window.SoundManager.play(name);
    }
  }

  function pingTypingSound() {
    if (!roundActive || submitted.has(myId)) return;
    if (window.SoundManager) window.SoundManager.startLoop('typing');
    clearTimeout(typingTimer);
    typingTimer = window.setTimeout(stopTypingSound, 700);
  }

  function stopTypingSound() {
    clearTimeout(typingTimer);
    typingTimer = null;
    if (window.SoundManager) window.SoundManager.stopLoop('typing');
  }
});
