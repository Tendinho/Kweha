/* ============================================================
   Kweha — Modo online com PeerJS (host + até 9 convidados)
   ============================================================ */

document.addEventListener('DOMContentLoaded', function () {
  if ((localStorage.getItem('gameMode') || 'computer') !== 'online') return;

  const PEER_PREFIX = 'stopgame-';
  const PEER_JS = '/assets/vendor/peerjs.min.js';
  const PEER_JS_CDN = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
  const TIME_OPTIONS = [120, 180, 240, 300];
  const storedRoundTime = Number(localStorage.getItem('roundTime'));
  const ROUND_TIME = TIME_OPTIONS.includes(storedRoundTime) ? storedRoundTime : 120;
  const VOTE_TIME = 30;
  const STOP_GRACE_MS = 1200;
  const ROUND_OPTIONS = [3, 5, 10, 15];
  let maxRounds = readMaxRounds();
  const MAX_PLAYERS = 10;
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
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
    'musicstyle',
    'language'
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
  const RECONNECT_GRACE_MS = 180000;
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
  const onlineTournament = document.getElementById('online-tournament');
  const tournamentModeGroup = document.getElementById('tournament-mode-group');
  const tournamentHelp = document.getElementById('tournament-help');
  const onlineModeIndicator = document.getElementById('online-mode-indicator');
  const startOnlineBtn = document.getElementById('start-online-btn');
  const matchCodeEl = document.getElementById('match-code');
  const matchCodeValue = document.getElementById('match-code-value');
  const connectionBanner = document.getElementById('connection-banner');
  const connectionBannerTitle = document.getElementById('connection-banner-title');
  const connectionBannerMessage = document.getElementById('connection-banner-message');
  const connectionBannerCount = document.getElementById('connection-banner-count');
  const connectionContinueBtn = document.getElementById('connection-continue-btn');
  const connectionLeaveBtn = document.getElementById('connection-leave-btn');

  const cornerLoader = document.getElementById('corner-loader');
  const cornerLoaderVideo = cornerLoader ? cornerLoader.querySelector('video') : null;

  const chatToggle = document.getElementById('chat-toggle');
  const chatPanel = document.getElementById('chat-panel');
  const chatCloseBtn = document.getElementById('chat-close');
  const chatBadge = document.getElementById('chat-badge');
  const chatTabText = document.getElementById('chat-tab-text');
  const chatTabVoice = document.getElementById('chat-tab-voice');
  const chatViewText = document.getElementById('chat-view-text');
  const chatViewVoice = document.getElementById('chat-view-voice');
  const chatMessagesEl = document.getElementById('chat-messages');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');
  const voiceToggleBtn = document.getElementById('voice-toggle');
  const voiceStatusEl = document.getElementById('chat-voice-status');
  const voiceListEl = document.getElementById('chat-voice-list');
  let chatAudioContainer = null;
  let chatNotificationsEl = null;
  const chatNotificationTimers = new Map();

  let categories = loadCategories();
  let peer = null;
  let conn = null;
  const hostConns = new Map();
  const spectators = new Map();
  let isSpectator = false;
  let roomCode = savedRoomCode;
  const resumingRoom = savedRoomCode.length === 5;
  let codeCommitted = resumingRoom;
  let hostReady = false;
  let guestConnected = false;
  let leaving = false;
  let gameOver = false;
  let gameRecorded = false;
  let gameClientId = 'g-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  let lobbyStarted = false;
  let tournamentMode = normalizeTournamentMode(localStorage.getItem('onlineTournamentMode') || 'casual');
  let tournament = null;
  let round = 0;
  let letter = '';
  let usedLetters = [];
  let timer = ROUND_TIME;
  let roundDuration = ROUND_TIME;
  let timerInterval = null;
  let finishTimer = null;
  let roundActive = false;
  let myId = isHost ? 'host' : '';
  let players = isHost
    ? [{ id: 'host', name: myName, score: 0, isHost: true, connected: true }]
    : [];
  let answersByPlayer = {};
  let penalties = {};
  // Jogadores que carregaram em STOP durante a ronda actual. Só estes podem
  // levar a penalização de -5 pts (ver resolveStopPenalty).
  let manualStoppers = new Set();
  let submitted = new Set();
  // Impede que o STOP abra duas janelas de validação ao mesmo tempo.
  let pendingRequiredConfirm = false;
  let progressByPlayer = {};
  let roundModal = null;
  let votingActive = false;
  let votesByPlayer = {};
  let votingPayload = null;
  let myVoteSelections = {};
  let votesSubmitted = false;
  let votingSubmitBtn = null;
  let votingStatusEl = null;
  let votingTimerEl = null;
  let votingCountdown = null;
  let typingTimer = null;
  let lastRoundPayload = null;
  let connectionPaused = false;
  let bannerTimer = null;
  let bannerDeadline = 0;
  let noticeTimer = null;
  let hiddenAt = 0;
  const autoPlayers = new Set();
  const disconnectTimers = new Map();

  const CHAT_MAX_LENGTH = 500;
  let chatOpen = false;
  let chatUnread = 0;
  let chatModeVoice = false;
  let chatVoiceEnabled = false;
  let chatVoiceBusy = false;
  let chatVoiceStream = null;
  const chatVoicePeers = new Map();
  const chatVoiceAudio = new Map();
  const chatVoicePendingIce = new Map();
  const chatVoiceNames = new Map();
  const chatVoiceActive = new Set();
  const CHAT_NOTICE_DURATION = 8000;

  setupOverlay();
  setupChat();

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

  window.addEventListener('pagehide', function () {
    if (isHost && roomCode) saveHostSnapshot();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      if (isHost && roomCode) saveHostSnapshot();
      return;
    }

    const force = hiddenAt > 0 && Date.now() - hiddenAt > 15000;
    hiddenAt = 0;
    wakeConnection(force);
  });

  window.addEventListener('online', function () {
    wakeConnection(true);
  });

  window.addEventListener('focus', function () {
    if (document.visibilityState === 'visible') wakeConnection(false);
  });

  window.addEventListener('pageshow', function (event) {
    if (event.persisted) wakeConnection(true);
  });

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

  function normalizeTournamentMode(value) {
    return value === 'league' || value === 'knockout' ? value : 'casual';
  }

  function tournamentModeLabel(mode) {
    if (mode === 'league') return tr('online.modeLeague');
    if (mode === 'knockout') return tr('online.modeKnockout');
    return tr('online.modeCasual');
  }

  function tournamentModeHelp(mode) {
    if (mode === 'league') return tr('online.modeLeagueHelp');
    if (mode === 'knockout') return tr('online.modeKnockoutHelp');
    return tr('online.modeCasualHelp');
  }

  function setTournamentMode(mode, silent) {
    tournamentMode = normalizeTournamentMode(mode);
    try {
      localStorage.setItem('onlineTournamentMode', tournamentMode);
    } catch (error) {
      /* armazenamento indisponível */
    }
    updateTournamentModeUI();
    if (isHost && !silent && !lobbyStarted) broadcastLobby();
  }

  function updateTournamentModeUI() {
    if (tournamentModeGroup) {
      tournamentModeGroup.querySelectorAll('[data-tournament-mode]').forEach(function (button) {
        const active = button.getAttribute('data-tournament-mode') === tournamentMode;
        button.classList.toggle('ativo', active);
        button.setAttribute('aria-pressed', String(active));
      });
    }

    if (tournamentHelp) {
      tournamentHelp.textContent = tournamentModeHelp(tournamentMode);
    }

    if (onlineTournament) {
      onlineTournament.classList.toggle('hidden', !isHost);
    }

    if (onlineModeIndicator) {
      onlineModeIndicator.classList.toggle('hidden', isHost);
      onlineModeIndicator.textContent = tr('online.modeSelected', {
        mode: tournamentModeLabel(tournamentMode)
      });
    }
  }

  function playerNameById(id) {
    const player = players.find(function (item) {
      return item.id === id;
    });
    return player ? player.name : tr('common.player');
  }

  function isMatchParticipant(id) {
    return Boolean(
      tournament &&
      tournament.current &&
      (tournament.current.p1 === id || tournament.current.p2 === id)
    );
  }

  function isTournamentActivePlayer() {
    if (isSpectator) return false;
    return !tournament || !tournament.current || isMatchParticipant(myId);
  }

  function stageKeyForCount(count) {
    if (count >= 9) return 'online.stageRoundOf16';
    if (count >= 5) return 'online.stageQuarterfinal';
    if (count >= 3) return 'online.stageSemifinal';
    return 'online.stageFinal';
  }

  function buildLeagueQueue(ids) {
    const queue = [];

    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        queue.push({ p1: ids[i], p2: ids[j], stage: 'online.stageLeague' });
      }
    }

    return queue;
  }

  function buildKnockoutStage(state) {
    const remaining = Array.isArray(state.knockoutRemaining) ? state.knockoutRemaining : [];
    state.knockoutNext = [];
    state.queue = [];

    if (remaining.length <= 1) {
      state.champion = remaining[0] || null;
      state.finished = true;
      return;
    }

    const stage = stageKeyForCount(remaining.length);
    state.knockoutStage = stage;

    for (let index = 0; index < remaining.length; index += 2) {
      if (index + 1 < remaining.length) {
        state.queue.push({ p1: remaining[index], p2: remaining[index + 1], stage: stage });
      } else {
        state.knockoutNext.push(remaining[index]);
      }
    }
  }

  function advanceKnockout(state) {
    state.knockoutRemaining = Array.isArray(state.knockoutNext) ? state.knockoutNext.slice() : [];
    state.knockoutNext = [];

    if (state.knockoutRemaining.length <= 1) {
      state.champion = state.knockoutRemaining[0] || null;
      state.finished = true;
      state.queue = [];
      return;
    }

    buildKnockoutStage(state);
  }

  function createTournament(mode, participantIds) {
    const ids = participantIds.slice();
    const standings = {};

    ids.forEach(function (id) {
      standings[id] = {
        id: id,
        name: playerNameById(id),
        points: 0,
        wins: 0,
        losses: 0,
        played: 0,
        wordScore: 0
      };
    });

    const state = {
      mode: mode,
      participants: ids.slice(),
      standings: standings,
      queue: [],
      current: null,
      champion: null,
      finished: false,
      matchNumber: 0,
      eliminated: [],
      knockoutRemaining: [],
      knockoutNext: [],
      knockoutStage: '',
      leagueTiebreakDone: false,
      lastResult: null
    };

    if (mode === 'league') {
      state.queue = buildLeagueQueue(ids);
    } else {
      state.knockoutRemaining = ids.slice();
      buildKnockoutStage(state);
    }

    return state;
  }

  function tournamentStandings() {
    if (!tournament || !tournament.standings) return [];

    const source = tournament.standings;
    const items = Array.isArray(source)
      ? source
      : Object.keys(source).map(function (id) {
          return Object.assign({ id: id }, source[id]);
        });

    return items.map(function (item) {
      const id = String(item.id || '');
      const fallbackName = item.name || tr('common.player');
      const liveName = playerNameById(id);
      return {
        id: id,
        name: liveName === tr('common.player') ? fallbackName : liveName,
        points: Number(item.points) || 0,
        wins: Number(item.wins) || 0,
        losses: Number(item.losses) || 0,
        played: Number(item.played) || 0,
        wordScore: Number(item.wordScore) || 0
      };
    }).sort(function (a, b) {
      return b.points - a.points || b.wordScore - a.wordScore || a.name.localeCompare(b.name);
    });
  }

  function tournamentGuestInfo() {
    if (!tournament) return null;

    return {
      mode: tournament.mode,
      current: tournament.current ? {
        p1: tournament.current.p1,
        p2: tournament.current.p2,
        stage: tournament.current.stage,
        tie: Boolean(tournament.current.tie),
        matchNumber: tournament.current.matchNumber
      } : null,
      standings: tournamentStandings(),
      eliminated: Array.isArray(tournament.eliminated)
        ? tournament.eliminated.map(function (item) {
            return {
              id: String(item.id || ''),
              name: playerNameById(item.id),
              stage: String(item.stage || '')
            };
          })
        : [],
      champion: tournament.champion,
      finished: Boolean(tournament.finished),
      matchNumber: tournament.matchNumber
    };
  }

  function applyTournamentInfo(info) {
    if (!info || typeof info !== 'object') {
      tournament = null;
      return;
    }

    tournamentMode = normalizeTournamentMode(info.mode);
    const standings = {};

    if (Array.isArray(info.standings)) {
      info.standings.forEach(function (item) {
        if (item && item.id) {
          standings[item.id] = Object.assign({}, item, { id: item.id });
        }
      });
    } else if (info.standings && typeof info.standings === 'object') {
      Object.keys(info.standings).forEach(function (id) {
        standings[id] = Object.assign({ id: id }, info.standings[id]);
      });
    }

    tournament = {
      mode: tournamentMode,
      current: info.current && typeof info.current === 'object' ? {
        p1: String(info.current.p1 || ''),
        p2: String(info.current.p2 || ''),
        stage: String(info.current.stage || ''),
        tie: Boolean(info.current.tie),
        matchNumber: Number(info.current.matchNumber) || 0
      } : null,
      standings: standings,
      eliminated: Array.isArray(info.eliminated)
        ? info.eliminated.map(function (item) {
            return {
              id: String(item && item.id ? item.id : ''),
              name: String(item && item.name ? item.name : ''),
              stage: String(item && item.stage ? item.stage : '')
            };
          })
        : [],
      champion: info.champion || null,
      finished: Boolean(info.finished),
      matchNumber: Number(info.matchNumber) || 0
    };

    updateScoreboard();
    updateRoundPill();
    updateRoundHint();
  }

  function applyTournamentState(state) {
    if (!state || typeof state !== 'object' || !state.standings) return false;
    tournament = JSON.parse(JSON.stringify(state));
    tournamentMode = normalizeTournamentMode(tournament.mode);
    updateScoreboard();
    updateRoundPill();
    updateRoundHint();
    return true;
  }

  function startTournament() {
    if (!isHost) return;

    const ids = players.map(function (player) {
      return player.id;
    });

    if (ids.length < 2) return;

    tournament = createTournament(tournamentMode, ids);
    tournamentMode = tournament.mode;
    players.forEach(function (player) {
      player.score = 0;
    });

    updateScoreboard();
    hideOverlay();
    if (liveProgress) liveProgress.classList.remove('hidden');
    broadcastLobby();
    saveHostSnapshot();
    startTournamentMatch();
  }

  function startTournamentMatch() {
    if (!isHost || !tournament || tournament.finished || gameOver) return;

    if (!tournament.queue.length) {
      if (tournament.mode === 'knockout') {
        advanceKnockout(tournament);
        if (tournament.finished) return;
      } else {
        finalizeLeagueTournament();
        return;
      }
    }

    if (!tournament.queue.length) return;

    const match = tournament.queue.shift();
    tournament.matchNumber += 1;
    tournament.current = {
      p1: match.p1,
      p2: match.p2,
      stage: match.stage || (tournament.mode === 'league' ? 'online.stageLeague' : tournament.knockoutStage),
      tie: Boolean(match.tie),
      matchNumber: tournament.matchNumber
    };

    players.forEach(function (player) {
      player.score = 0;
    });

    round = tournament.matchNumber;
    letter = pickLetter();
    hideOverlay();
    if (liveProgress) liveProgress.classList.remove('hidden');
    prepareRound(round, letter, ROUND_TIME);
    sendAll({
      type: 'roundStart',
      round: round,
      letter: letter,
      categories: categories,
      maxRounds: Math.max(round, 1),
      timeLeft: ROUND_TIME,
      players: publicPlayers(),
      tournament: tournamentGuestInfo(),
      tournamentState: JSON.parse(JSON.stringify(tournament))
    });
    saveHostSnapshot();
  }

  function finalizeLeagueTournament() {
    if (!tournament || tournament.mode !== 'league' || tournament.queue.length) return;

    const standings = tournamentStandings();
    const top = standings[0];

    if (!top) {
      tournament.finished = true;
      tournament.champion = null;
      return;
    }

    const tied = standings.filter(function (item) {
      return item.points === top.points;
    });

    if (tied.length > 1 && !tournament.leagueTiebreakDone) {
      tournament.leagueTiebreakDone = true;

      // Com três ou mais jogadores empatados, joga-se um mini-torneio
      // todos-contra-todos entre eles em vez de escolher apenas dois.
      for (let i = 0; i < tied.length; i += 1) {
        for (let j = i + 1; j < tied.length; j += 1) {
          tournament.queue.push({
            p1: tied[i].id,
            p2: tied[j].id,
            stage: 'online.stageTiebreak',
            tie: false
          });
        }
      }
      return;
    }

    tournament.champion = top.id;
    tournament.finished = true;
  }

  function completeTournamentMatch(winnerId, loserId, options) {
    if (!tournament) return;

    const winner = tournament.standings[winnerId];
    const loser = tournament.standings[loserId];

    if (winner) {
      winner.points += 3;
      winner.wins += 1;
      winner.played += 1;
    }

    if (loser) {
      loser.losses += 1;
      loser.played += 1;
    }

    tournament.lastResult = {
      winnerId: winnerId,
      loserId: loserId,
      walkover: Boolean(options && options.walkover)
    };

    if (tournament.mode === 'knockout') {
      if (Array.isArray(tournament.knockoutNext)) {
        tournament.knockoutNext.push(winnerId);
      }
      tournament.eliminated.push({
        id: loserId,
        stage: tournament.current ? tournament.current.stage : ''
      });

      if (!tournament.queue.length) {
        advanceKnockout(tournament);
      }
      return;
    }

    finalizeLeagueTournament();
  }

  function finishTournamentRound() {
    if (!isHost || !tournament || !tournament.current) return;

    roundActive = false;
    votingActive = false;
    stopTypingSound();
    clearInterval(timerInterval);
    clearTimeout(finishTimer);

    const match = tournament.current;
    const participantIds = [match.p1, match.p2];

    if (isMatchParticipant(myId)) {
      captureMyAnswers();
    }

    participantIds.forEach(function (id) {
      if (submitted.has(id)) return;
      answersByPlayer[id] = sanitizeAnswers(answersByPlayer[id] || {});
      penalties[id] = clampPenalty(penalties[id]);
      submitted.add(id);
    });

    const validMap = {};
    participantIds.forEach(function (id) {
      validMap[id] = validateAnswers(answersByPlayer[id] || {});
    });

    const payloadPlayers = calculateRoundScores(validMap);
    const p1 = players.find(function (player) { return player.id === match.p1; });
    const p2 = players.find(function (player) { return player.id === match.p2; });
    const score1 = p1 ? Number(p1.score) || 0 : 0;
    const score2 = p2 ? Number(p2.score) || 0 : 0;

    if (tournament.standings[match.p1]) {
      tournament.standings[match.p1].wordScore += score1;
    }
    if (tournament.standings[match.p2]) {
      tournament.standings[match.p2].wordScore += score2;
    }

    let extra;

    if (score1 === score2) {
      tournament.queue.unshift({
        p1: match.p1,
        p2: match.p2,
        stage: match.stage,
        tie: true
      });
      extra = { tie: true, winnerId: null, loserId: null, final: false };
    } else {
      const winnerId = score1 > score2 ? match.p1 : match.p2;
      const loserId = score1 > score2 ? match.p2 : match.p1;
      completeTournamentMatch(winnerId, loserId);
      extra = {
        tie: false,
        winnerId: winnerId,
        loserId: loserId,
        final: Boolean(tournament.finished)
      };
    }

    const payload = buildTournamentRoundPayload(payloadPlayers, extra);
    lastRoundPayload = payload;
    updateRoundHint();
    sendAll(payload);
    markAnswersFromResult(payload);
    showRoundModal(payload);
    saveHostSnapshot();
  }

  function forfeitTournamentMatch(loserId) {
    if (!isHost || !roundActive || !tournament || !tournament.current) return false;

    const match = tournament.current;

    if (match.p1 !== loserId && match.p2 !== loserId) return false;

    const winnerId = match.p1 === loserId ? match.p2 : match.p1;

    roundActive = false;
    votingActive = false;
    stopTypingSound();
    clearInterval(timerInterval);
    clearTimeout(finishTimer);

    const validMap = {};
    [match.p1, match.p2].forEach(function (id) {
      validMap[id] = validateAnswers(answersByPlayer[id] || {});
    });

    const payloadPlayers = calculateRoundScores(validMap);
    completeTournamentMatch(winnerId, loserId, { walkover: true });

    const payload = buildTournamentRoundPayload(payloadPlayers, {
      tie: false,
      winnerId: winnerId,
      loserId: loserId,
      walkover: true,
      final: Boolean(tournament.finished)
    });
    payload.tournament.winnerName = playerNameById(winnerId);
    payload.tournament.loserName = playerNameById(loserId);

    lastRoundPayload = payload;
    updateRoundHint();
    sendAll(payload);
    markAnswersFromResult(payload);
    showRoundModal(payload);
    saveHostSnapshot();
    return true;
  }

  function buildTournamentRoundPayload(payloadPlayers, extra) {
    const visiblePlayers = payloadPlayers.filter(function (player) {
      return isMatchParticipant(player.id);
    });

    return {
      type: 'roundEnd',
      round: round,
      letter: letter,
      players: visiblePlayers,
      final: Boolean(extra.final),
      tournamentState: JSON.parse(JSON.stringify(tournament)),
      tournament: Object.assign({}, tournamentGuestInfo(), {
        final: Boolean(extra.final),
        tie: Boolean(extra.tie),
        winnerId: extra.winnerId || null,
        loserId: extra.loserId || null,
        walkover: Boolean(extra.walkover)
      })
    };
  }

  function buildTournamentResults() {
    if (!tournament) return buildResults();

    const standings = tournamentStandings();
    const champion = tournament.champion
      ? standings.find(function (item) { return item.id === tournament.champion; })
      : null;

    const ordered = champion
      ? [champion].concat(standings.filter(function (item) {
          return item.id !== tournament.champion;
        }))
      : standings;

    return ordered.map(function (item) {
      return { name: item.name, score: item.points, wins: item.wins };
    });
  }

  function handleTournamentContinue(payload) {
    closeRoundModal();

    if (!isHost) return;


    if (payload && payload.tournament && payload.tournament.final) {
      broadcastGameOver(buildTournamentResults());
      return;
    }

    startTournamentMatch();
  }

  function buildTournamentSummary(info) {
    const wrap = document.createElement('div');
    wrap.className = 'tournament-summary';

    const heading = document.createElement('p');
    heading.className = 'tournament-summary-title';
    heading.textContent = tr('online.tournamentStandings');
    wrap.appendChild(heading);

    const result = document.createElement('p');
    result.className = 'tournament-result-line';

    if (info.tie) {
      result.textContent = tr('online.tournamentTieSubtitle');
    } else if (info.walkover) {
      result.textContent = tr('online.tournamentWalkoverSubtitle', {
        name: info.loserName || playerNameById(info.loserId),
        winner: info.winnerName || playerNameById(info.winnerId)
      });
    } else if (info.champion) {
      result.textContent = tr('online.tournamentChampion', {
        name: playerNameById(info.champion)
      });
    } else if (info.winnerId) {
      result.textContent = tr('online.tournamentWinner', {
        name: playerNameById(info.winnerId)
      });
    } else {
      result.textContent = tr('online.tournamentNoChampion');
    }

    wrap.appendChild(result);

    const list = document.createElement('ul');
    list.className = 'tournament-standings-list';
    const standings = Array.isArray(info.standings) ? info.standings : [];

    standings.forEach(function (item, index) {
      const li = document.createElement('li');
      if (item.id === myId) li.classList.add('is-me');
      if (info.champion && item.id === info.champion) li.classList.add('is-champion');

      const left = document.createElement('span');
      left.textContent =
        (index + 1) + '. ' + item.name + (item.id === myId ? tr('common.youSuffix') : '');

      const right = document.createElement('strong');
      right.textContent = (Number(item.points) || 0) + ' pts';

      li.appendChild(left);
      li.appendChild(right);
      list.appendChild(li);
    });

    wrap.appendChild(list);

    const eliminated = Array.isArray(info.eliminated) ? info.eliminated : [];

    if (eliminated.length > 0) {
      const eliminatedTitle = document.createElement('p');
      eliminatedTitle.className = 'tournament-summary-title tournament-eliminated-title';
      eliminatedTitle.textContent = tr('online.eliminatedTitle');
      wrap.appendChild(eliminatedTitle);

      const eliminatedList = document.createElement('ul');
      eliminatedList.className = 'tournament-standings-list tournament-eliminated-list';

      eliminated.forEach(function (item) {
        const li = document.createElement('li');
        const left = document.createElement('span');
        left.textContent = item.name || tr('common.player');

        const right = document.createElement('strong');
        right.textContent = item.stage
          ? item.stage.startsWith('online.')
            ? tr(item.stage)
            : item.stage
          : '—';

        li.appendChild(left);
        li.appendChild(right);
        eliminatedList.appendChild(li);
      });

      wrap.appendChild(eliminatedList);
    }

    return wrap;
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
          answers: answersByPlayer,
          submitted: Array.from(submitted),
          lastRoundPayload: lastRoundPayload,
          tournamentMode: tournamentMode,
          tournament: tournament ? JSON.parse(JSON.stringify(tournament)) : null,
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

    answersByPlayer = {};
    if (snapshot.answers && typeof snapshot.answers === 'object') {
      Object.keys(snapshot.answers).forEach(function (id) {
        answersByPlayer[id] = sanitizeAnswers(snapshot.answers[id]);
      });
    }

    submitted = new Set();
    if (Array.isArray(snapshot.submitted)) {
      snapshot.submitted.forEach(function (id) {
        if (typeof id === 'string') submitted.add(id);
      });
    }

    lastRoundPayload = snapshot.lastRoundPayload && typeof snapshot.lastRoundPayload === 'object'
      ? snapshot.lastRoundPayload
      : null;

    tournamentMode = normalizeTournamentMode(snapshot.tournamentMode || tournamentMode);
    if (snapshot.tournament && typeof snapshot.tournament === 'object') {
      applyTournamentState(snapshot.tournament);
    } else {
      tournament = null;
    }

    return true;
  }

  function setupOverlay() {
    overlay.classList.remove('hidden');
    cancelBtn.addEventListener('click', leaveOnline);
    copyBtn.addEventListener('click', copyCode);
    startOnlineBtn.addEventListener('click', function () {
      startGame();
    });

    if (tournamentModeGroup) {
      tournamentModeGroup.addEventListener('click', function (event) {
        const button = event.target.closest('[data-tournament-mode]');
        if (!button || !isHost || lobbyStarted) return;
        playSound('button');
        setTournamentMode(button.getAttribute('data-tournament-mode'));
      });
    }

    updateTournamentModeUI();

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
      this._armFinalClose();
    }

    this._scheduleReconnect();
  };

  RelayPeer.prototype._armFinalClose = function () {
    if (this._closed || this._finalTimer) return;

    const remaining = this._reconnectDeadline
      ? Math.max(0, this._reconnectDeadline - Date.now())
      : RECONNECT_GRACE_MS;

    const hidden =
      typeof document !== 'undefined' && document.visibilityState === 'hidden';

    this._finalTimer = window.setTimeout(() => {
      this._finalTimer = null;
      if (this._closed) return;

      // Enquanto a página está em segundo plano (app trocada no telemóvel)
      // não encerramos a ligação. Ao voltar, wake() reinicia a janela.
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        this._armFinalClose();
        return;
      }

      if (!this._reconnectDeadline || Date.now() >= this._reconnectDeadline) {
        this._finalClose();
        return;
      }

      this._armFinalClose();
    }, hidden ? 60000 : Math.max(1000, remaining + 250));
  };

  RelayPeer.prototype.wake = function (force) {
    if (this._closed) return;

    const state = this._socket ? this._socket.readyState : 3;
    if ((state === 0 || state === 1) && !force) return;

    this._clearReconnectTimers();

    if (this._socket) {
      const stale = this._socket;
      this._socket = null;
      try {
        stale.close();
      } catch (error) {
        /* ignorar */
      }
    }

    this._offline = true;
    this._reconnectDeadline = Date.now() + RECONNECT_GRACE_MS;
    this._emit('reconnecting', {
      grace: RECONNECT_GRACE_MS,
      deadline: this._reconnectDeadline
    });
    this._openSocket();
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
    if (this._isHost && this._socket && this._socket.readyState === 1) {
      this._send({ t: 'leave' });
    }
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
      codeCommitted = true;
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
      codeCommitted = true;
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

      if (chatVoiceEnabled) {
        announceVoice(true);
        players.forEach(function (player) {
          if (player.id !== myId && player.connected !== false) {
            ensureVoicePeer(player.id, player.name, true);
          }
        });
      }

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
        if (codeCommitted || hostReady || lobbyStarted) {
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
      resumeActiveRound(remaining);
      broadcastProgress();
      hostConns.forEach(function (connection) {
        sendStateTo(connection);
      });
    } else if (votingActive && votingPayload) {
      sendAll({
        type: 'votingStart',
        round: round,
        letter: letter,
        categories: categories,
        players: votingPayload.players,
        resume: true
      });
      broadcastLobby();
    } else {
      sendAll({
        type: 'hostResume',
        round: round,
        letter: letter,
        categories: categories,
        maxRounds: maxRounds,
        players: publicPlayers(),
        roundActive: false,
        tournament: tournamentGuestInfo(),
        tournamentState: tournament ? JSON.parse(JSON.stringify(tournament)) : null
      });
      if (lastRoundPayload) {
        sendAll(lastRoundPayload);
        showRoundModal(lastRoundPayload);
      }
      broadcastLobby();
    }

    saveHostSnapshot();
  }

  // Retoma a ronda em curso sem limpar o que cada jogador já escreveu.
  function resumeActiveRound(remaining) {
    roundActive = true;
    clearInterval(timerInterval);

    const myAnswers = answersByPlayer[myId];
    if (myAnswers && typeof myAnswers === 'object') {
      categoryInputs.querySelectorAll('input').forEach(function (input) {
        const answer = myAnswers[input.dataset.category];
        if (!input.value.trim() && typeof answer === 'string' && answer) {
          input.value = answer;
        }
      });
    }

    updateRoundPill();
    updateScoreboard();
    updateLetter();
    updateRoundHint();
    updateProgressDisplay();
    startTimer(remaining);
    enableInputs(!submitted.has(myId) && isTournamentActivePlayer());

    if (!submitted.has(myId) && isTournamentActivePlayer()) {
      const firstInput = categoryInputs.querySelector('input');
      if (firstInput) {
        window.setTimeout(function () {
          firstInput.focus();
        }, 140);
      }
    }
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

      if (chatVoiceEnabled) announceVoice(true);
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
          // Só quem carregou em STOP pode levar a penalização de -5 pts.
          manualStoppers.add(connection.peer);
          playSound('stop');
          sendAllExcept(connection.peer, { type: 'stopSound' });
          beginRoundStop();
          break;
        }
        updateRoundHint();
        maybeFinishRound();
        break;

      case 'stopSound':
        playSound('stop');
        break;

      case 'progress':
        progressByPlayer[connection.peer] = clampProgress(message.filled);
        broadcastProgress();
        break;

      case 'surrender':
        if (tournament && tournament.current && isMatchParticipant(connection.peer)) {
          forfeitTournamentMatch(connection.peer);
          markPlayerOffline(connection.peer);
          break;
        }

        // Desistência casual: o jogador sai já da partida. Se restar apenas
        // um jogador, a vitória é atribuída imediatamente.
        hostConns.delete(connection.peer);
        removePlayer(connection.peer, true);
        break;

      case 'votes':
        handleVotes(message, connection);
        break;

      case 'chat':
        handleChatFromPlayer(connection.peer, message);
        break;

      case 'voiceHello':
        handleVoiceHelloFromHost(connection.peer, message);
        break;

      case 'voiceSignal':
        routeVoiceSignal(connection.peer, message);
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
      lobbyStarted: lobbyStarted,
      tournamentMode: tournamentMode,
      tournament: tournamentGuestInfo(),
      tournamentState: tournament ? JSON.parse(JSON.stringify(tournament)) : null
    });

    if (!lobbyStarted || gameOver) return;

    if (roundActive) {
      safeSend(connection, {
        type: 'roundStart',
        round: round,
        letter: letter,
        categories: categories,
        maxRounds: maxRounds,
        timeLeft: Math.max(1, timer),
        players: publicPlayers(),
        tournament: tournamentGuestInfo()
      });
    } else {
      safeSend(connection, {
        type: 'hostResume',
        round: round,
        letter: letter,
        categories: categories,
        maxRounds: maxRounds,
        players: publicPlayers(),
        roundActive: false,
        tournament: tournamentGuestInfo()
      });
      if (lastRoundPayload) safeSend(connection, lastRoundPayload);
    }

    if (votingActive && votingPayload) {
      safeSend(connection, {
        type: 'votingStart',
        round: round,
        letter: letter,
        categories: categories,
        players: votingPayload.players
      });
    }
  }

  function handleGuestMessage(message) {
    switch (message.type) {
      case 'welcome':
        myId = String(message.you || 'guest');
        isSpectator = Boolean(message.spectator);
        players = sanitizePlayers(message.players);
        categories = sanitizeCategories(message.categories);
        maxRounds = sanitizeMaxRounds(message.maxRounds, maxRounds);
        tournamentMode = normalizeTournamentMode(message.tournamentMode);
        if (message.tournamentState) {
          applyTournamentState(message.tournamentState);
        } else if (message.tournament) {
          applyTournamentInfo(message.tournament);
        }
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
        if (isSpectator) {
          enableInputs(false);
          if (submitBtn) submitBtn.classList.add('hidden');
          if (surrenderBtn) surrenderBtn.classList.add('hidden');
          document.body.classList.add('is-spectator');
          showConnectionNotice(
            tr('online.spectatorTitle'),
            tr('online.spectatorMessage'),
            { hideContinue: true, hideLeave: true, autoHide: 6000 }
          );
        }
        break;

      case 'lobby':
        if (lobbyStarted) return;
        setConnectionPaused(false);
        hideConnectionNotice();
        players = sanitizePlayers(message.players);
        categories = sanitizeCategories(message.categories);
        maxRounds = sanitizeMaxRounds(message.maxRounds, maxRounds);
        tournamentMode = normalizeTournamentMode(message.tournamentMode);
        if (message.tournament) {
          applyTournamentInfo(message.tournament);
        }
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
        tournamentMode = normalizeTournamentMode(message.tournamentMode);
        if (message.tournamentState) {
          applyTournamentState(message.tournamentState);
        } else if (message.tournament) {
          applyTournamentInfo(message.tournament);
        }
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
        if (message.tournamentState) {
          applyTournamentState(message.tournamentState);
        } else if (message.tournament) {
          applyTournamentInfo(message.tournament);
        }
        updateScoreboard();
        updateRoundPill();
        updateRoundHint();
        break;

      case 'roundStart':
        beginRound(message);
        break;

      case 'playerOffline': {
        closeVoicePeer(message.id);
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

      case 'votingStart':
        beginVoting(message);
        break;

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

      case 'roundStop':
        if (!roundActive) break;
        clearInterval(timerInterval);
        if (!submitted.has(myId) && isTournamentActivePlayer()) {
          submitMyAnswers(true);
        } else {
          enableInputs(false);
        }
        updateRoundHint();
        break;

      case 'stopSound':
        playSound('stop');
        break;

      case 'playerLeft':
        closeVoicePeer(message.id);
        chatVoiceActive.delete(String(message.id || ''));
        players = players.filter(function (player) {
          return player.id !== message.id;
        });
        updateScoreboard();
        updateLobbyUI();
        break;

      case 'chat':
        appendChatMessage(message);
        break;

      case 'voiceHello':
        handleVoiceHelloForGuest(message);
        break;

      case 'voiceSignal':
        handleVoiceSignal(String(message.from || ''), message.payload);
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

      case 'kicked':
        leaving = true;
        window.alert(tr('online.kicked'));
        leaveOnline();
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
        resumed: true,
        tournamentMode: tournamentMode,
        tournament: tournamentGuestInfo(),
        tournamentState: tournament ? JSON.parse(JSON.stringify(tournament)) : null
      });
      sendStateTo(connection);
      broadcastLobby();
      updateLobbyUI();
      announceVoiceTo(connection.peer, name);
      return;
    }

    if (gameOver) {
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

    if (lobbyStarted) {
      // A partida já começou: entra como espectador (somente leitura).
      hostConns.set(connection.peer, connection);
      spectators.set(connection.peer, { name: name });
      safeSend(connection, {
        type: 'welcome',
        you: connection.peer,
        spectator: true,
        players: publicPlayers(),
        categories: categories,
        maxRounds: maxRounds,
        lobbyStarted: true,
        tournamentMode: tournamentMode,
        tournament: tournamentGuestInfo(),
        tournamentState: tournament ? JSON.parse(JSON.stringify(tournament)) : null
      });
      sendStateTo(connection);
      updateLobbyUI();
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
      lobbyStarted: lobbyStarted,
      tournamentMode: tournamentMode,
      tournament: tournamentGuestInfo(),
      tournamentState: tournament ? JSON.parse(JSON.stringify(tournament)) : null
    });
    broadcastLobby();
    updateLobbyUI();
    saveHostSnapshot();
    announceVoiceTo(connection.peer, name);
  }

  function startGame() {
    if (!isHost || !hostReady || players.length < 2 || lobbyStarted) return;

    lobbyStarted = true;
    gameOver = false;
    maxRounds = readMaxRounds();
    round = 0;
    usedLetters = [];
    tournament = null;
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

    if (tournamentMode !== 'casual') {
      startTournament();
      return;
    }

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

    if (message.tournamentState) {
      applyTournamentState(message.tournamentState);
    } else if (message.tournament) {
      applyTournamentInfo(message.tournament);
    }

    if (Array.isArray(message.players)) {
      players = sanitizePlayers(message.players);
      updateScoreboard();
    }

    const nextRound = Number(message.round);
    const nextLetter = String(message.letter || '').toUpperCase().slice(0, 1);
    const sameRound =
      roundActive &&
      !votingActive &&
      Number.isFinite(nextRound) &&
      nextRound === round &&
      (!nextLetter || nextLetter === letter);

    // O anfitrião voltou a ligar-se a meio da ronda: retomar sem apagar
    // as respostas que já estão nos campos.
    if (sameRound) {
      closeRoundModal();
      lobbyStarted = true;
      setConnectionPaused(false);
      hideConnectionNotice();
      hideOverlay();
      if (liveProgress) liveProgress.classList.remove('hidden');
      startTimer(message.timeLeft);
      enableInputs(!submitted.has(myId) && isTournamentActivePlayer());
      updateRoundHint();
      updateProgressDisplay();
      return;
    }

    closeRoundModal();
    lobbyStarted = true;
    setConnectionPaused(false);
    hideConnectionNotice();

    maxRounds = sanitizeMaxRounds(message.maxRounds, maxRounds);
    round =
      message.tournament
        ? (Number.isFinite(nextRound) && nextRound > 0 ? nextRound : round + 1)
        : Number.isFinite(nextRound) && nextRound > 0 && nextRound <= maxRounds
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
    manualStoppers = new Set();
    submitted = new Set();
    progressByPlayer = {};
    roundActive = true;
    lastRoundPayload = null;
    votingActive = false;
    votesByPlayer = {};
    votingPayload = null;
    myVoteSelections = {};
    votesSubmitted = false;
    votingSubmitBtn = null;
    votingStatusEl = null;
    votingTimerEl = null;
    clearInterval(timerInterval);
    clearInterval(votingCountdown);
    votingCountdown = null;
    clearTimeout(finishTimer);
    players.forEach(function (player) {
      progressByPlayer[player.id] = 0;
    });

    const canPlay = isTournamentActivePlayer();

    if (isHost) {
      autoPlayers.forEach(function (id) {
        if (id === myId) return;
        if (!players.some(function (player) { return player.id === id; })) return;
        if (tournament && tournament.current && !isMatchParticipant(id)) return;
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
    enableInputs(canPlay);
    sendMyProgress();

    if (window.SoundManager) window.SoundManager.startMusic();

    if (canPlay) {
      const firstInput = categoryInputs.querySelector('input');
      if (firstInput) {
        window.setTimeout(function () {
          firstInput.focus();
        }, 140);
      }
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
    roundDuration = Number.isFinite(seconds) && seconds > 0
      ? Math.max(1, Math.floor(seconds))
      : ROUND_TIME;
    timer = roundDuration;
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
        Math.max(0, Math.min(100, (safeTimer / roundDuration) * 100)) + '%';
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
      input.maxLength = 80;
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
    if (!roundPill) return;

    if (tournament && tournament.current) {
      roundPill.textContent = tr('online.tournamentPill', {
        stage: tr(tournament.current.stage || 'online.stageRound'),
        match: tournament.matchNumber
      });
      return;
    }

    roundPill.textContent = tr('game.round', { round: Math.max(1, round), max: maxRounds });
  }

  function updateLetter() {
    currentLetterDisplay.textContent = letter;
    currentLetterDisplay.classList.remove('is-dealing');
    void currentLetterDisplay.offsetWidth;
    currentLetterDisplay.classList.add('is-dealing');
  }

  // Loader do canto inferior direito (video do Kweha): aparece sempre que
  // o jogo está à espera de alguma coisa — ligação, sala, outros jogadores,
  // votos ou resultado do anfitrião. Nunca aparece em erros.
  function syncCornerLoader() {
    if (!cornerLoader) return;

    const overlayWaiting = Boolean(
      overlay &&
        !overlay.classList.contains('hidden') &&
        statusEl &&
        !statusEl.classList.contains('is-error')
    );

    const bannerWaiting = Boolean(
      connectionBanner && !connectionBanner.classList.contains('hidden')
    );

    // Já enviei as minhas respostas e a ronda continua: espero pelos outros.
    const roundWaiting = Boolean(roundActive && !votingActive && submitted.has(myId));

    // Já votei e ainda faltam votos dos outros jogadores.
    const voteWaiting = Boolean(votingActive && votesSubmitted && !isSpectator);

    const show = overlayWaiting || bannerWaiting || roundWaiting || voteWaiting;

    cornerLoader.classList.toggle('hidden', !show);

    if (!cornerLoaderVideo) return;

    if (show) {
      const playAttempt = cornerLoaderVideo.play();

      if (playAttempt && typeof playAttempt.catch === 'function') {
        playAttempt.catch(function () {
          /* autoplay bloqueado: fica o cartaz do video */
        });
      }
    } else if (!cornerLoaderVideo.paused) {
      cornerLoaderVideo.pause();
    }
  }

  // O video do Kweha tem ~0,8 s de vazio no início e no fim de cada volta
  // (7 s no total). Saltamos esses trechos para o logótipo estar sempre
  // visível enquanto o jogo espera.
  function skipBlankLogoFrames() {
    if (!cornerLoaderVideo) return;

    try {
      const time = cornerLoaderVideo.currentTime;

      if (time >= 6.6 || time < 0.5) {
        cornerLoaderVideo.currentTime = 0.55;
      }
    } catch (error) {
      /* video ainda não pronto para procurar */
    }
  }

  // O overlay e o banner de ligação aparecem e desaparecem em muitos
  // sítios: observa-lhes a classe para manter o loader em dia.
  if (window.MutationObserver && cornerLoader) {
    const cornerLoaderObserver = new MutationObserver(syncCornerLoader);

    if (overlay) {
      cornerLoaderObserver.observe(overlay, {
        attributes: true,
        attributeFilter: ['class']
      });
    }

    if (connectionBanner) {
      cornerLoaderObserver.observe(connectionBanner, {
        attributes: true,
        attributeFilter: ['class']
      });
    }
  }

  if (cornerLoaderVideo) {
    cornerLoaderVideo.addEventListener('timeupdate', skipBlankLogoFrames);
  }

  function updateRoundHint() {
    renderRoundHint();
    syncCornerLoader();
  }

  function renderRoundHint() {
    if (!turnHint) return;

    if (votingActive) {
      turnHint.textContent = tr('online.votingHint');
      return;
    }

    if (!roundActive) {
      turnHint.textContent = tr('online.roundEnded');
      return;
    }

    if (tournament && tournament.current && !isTournamentActivePlayer()) {
      turnHint.textContent = tr('online.spectatingMatch', {
        p1: playerNameById(tournament.current.p1),
        p2: playerNameById(tournament.current.p2)
      });
      return;
    }

    const activePlayers = tournament && tournament.current
      ? players.filter(function (player) {
          return isMatchParticipant(player.id);
        })
      : players.filter(function (player) {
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

      if (tournament && tournament.current) {
        const active = isMatchParticipant(player.id);
        row.classList.toggle('is-active', active);
        row.classList.toggle('is-idle', !active);
      }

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
    if (isSpectator) return;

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
    if (!roundActive || submitted.has(myId) || !isTournamentActivePlayer()) return;

    answersByPlayer[myId] = sanitizeAnswers(readAnswersFromInputs());
    submitted.add(myId);
  }

  function sendDraftAnswers() {
    if (isHost || !roundActive || submitted.has(myId) || !isTournamentActivePlayer()) return;
    send({ type: 'draft', answers: readAnswersFromInputs() });
  }

  function submitMyAnswers(autoSubmit) {
    if (!roundActive || submitted.has(myId) || !isTournamentActivePlayer()) return;

    const inputs = categoryInputs.querySelectorAll('input');

    if (!autoSubmit && !hasRequiredAnswers()) {
      // A validação de Nome/País aparece numa janela do jogo (em vez do
      // confirm() nativo). As respostas ficam travadas enquanto a janela
      // está aberta e voltam a ser editáveis se o jogador cancelar.
      if (pendingRequiredConfirm) return;

      pendingRequiredConfirm = true;
      inputs.forEach(function (input) {
        input.disabled = true;
      });

      confirmRequiredMissing().then(function (proceed) {
        pendingRequiredConfirm = false;

        // A ronda pode ter terminado enquanto a janela estava aberta.
        if (!roundActive || submitted.has(myId)) return;

        if (!proceed) {
          inputs.forEach(function (input) {
            input.disabled = false;
          });
          return;
        }

        if (!isTournamentActivePlayer()) return;

        finishSubmission(false, inputs);
      });

      return;
    }

    finishSubmission(autoSubmit, inputs);
  }

  function hasRequiredAnswers() {
    const inputs = categoryInputs.querySelectorAll('input');

    // Sem folha de respostas (ou antes da primeira ronda) não há nada a avisar.
    if (inputs.length === 0) return true;

    const answers = readAnswersFromInputs();

    return ['name', 'country'].every(function (category) {
      const value = String(answers[category] || '').trim();
      return value.length > 0 && startsWithLetter(value);
    });
  }

  function confirmRequiredMissing() {
    if (window.STOP_CONFIRM) {
      return window.STOP_CONFIRM.ask({
        title: tr('confirm.requiredMissingTitle'),
        message: tr('online.requiredMissing'),
        confirmLabel: tr('confirm.sendAnyway'),
        cancelLabel: tr('common.cancel')
      });
    }

    return Promise.resolve(window.confirm(tr('online.requiredMissing')));
  }

  function confirmSurrenderWithMissing() {
    if (window.STOP_CONFIRM) {
      return window.STOP_CONFIRM.ask({
        title: tr('confirm.surrenderMissingTitle'),
        message: tr('confirm.surrenderMissing'),
        confirmLabel: tr('confirm.surrenderAnywayBtn'),
        cancelLabel: tr('common.cancel'),
        confirmClass: 'btn-danger'
      });
    }

    return Promise.resolve(window.confirm(tr('confirm.surrenderMissing')));
  }

  function finishSubmission(autoSubmit, inputs) {
    const answers = readAnswersFromInputs();

    if (!autoSubmit) {
      // Quem carrega em STOP assume o risco: a penalização de -5 pts só é
      // resolvida no fim da ronda e apenas para quem parou manualmente com
      // respostas erradas. Quando o tempo esgota não há penalização.
      manualStoppers.add(myId);
    }

    submitted.add(myId);
    answersByPlayer[myId] = answers;
    penalties[myId] = 0;
    clearInterval(timerInterval);
    stopTypingSound();

    inputs.forEach(function (input) {
      input.disabled = true;
      input.classList.remove('valid', 'invalid');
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
      send({ type: 'answers', answers: answers, penalty: 0, manual: !autoSubmit });
      return;
    }

    if (autoSubmit) {
      maybeFinishRound();
      return;
    }

    beginRoundStop();
  }

  function beginRoundStop() {
    if (!isHost || !roundActive || votingActive) return;

    // Guarda a resposta do anfitrião no estado atual e pede a todos os
    // jogadores que enviem o que já escreveram antes de fechar a ronda.
    captureMyAnswers();
    clearInterval(timerInterval);
    enableInputs(false);
    updateRoundHint();
    sendAll({ type: 'roundStop' });

    clearTimeout(finishTimer);
    finishTimer = window.setTimeout(function () {
      finishRound();
    }, STOP_GRACE_MS);
  }

  function maybeFinishRound() {
    if (!isHost || !roundActive) return;

    const activePlayers = tournament && tournament.current
      ? players.filter(function (player) {
          return isMatchParticipant(player.id);
        })
      : players.filter(function (player) {
          return player.connected;
        });

    if (activePlayers.every(function (player) {
      return submitted.has(player.id);
    })) {
      finishRound();
    }
  }

  function finishRound() {
    if (!isHost || !roundActive || votingActive) return;

    if (tournament && tournament.current) {
      finishTournamentRound();
      return;
    }

    captureMyAnswers();
    roundActive = false;
    stopTypingSound();
    clearInterval(timerInterval);
    clearTimeout(finishTimer);

    votesByPlayer = {};
    myVoteSelections = {};
    votesSubmitted = false;
    votingActive = true;
    votingPayload = buildVotingPayload();

    const message = {
      type: 'votingStart',
      round: round,
      letter: letter,
      categories: categories,
      players: votingPayload.players
    };

    updateRoundHint();
    sendAll(message);
    beginVoting(message);
    saveHostSnapshot();
  }

  function buildVotingPayload() {
    return {
      players: players.map(function (player) {
        return {
          id: player.id,
          name: player.name,
          connected: player.connected !== false,
          auto: Boolean(player.auto || autoPlayers.has(player.id)),
          answers: sanitizeAnswers(answersByPlayer[player.id])
        };
      })
    };
  }

  function beginVoting(message) {
    if (gameOver) return;

    if (isSpectator) {
      roundActive = false;
      votingActive = false;
      clearInterval(timerInterval);
      updateRoundPill();
      return;
    }

    const nextRound = Number(message.round);

    // Se o anfitrião voltou a ligar-se durante a votação, não apagar os
    // votos já escolhidos por este jogador.
    if (
      votingActive &&
      roundModal &&
      (!Number.isFinite(nextRound) || nextRound === round)
    ) {
      setConnectionPaused(false);
      hideConnectionNotice();
      return;
    }

    closeRoundModal();
    roundActive = false;
    votingActive = true;
    votesByPlayer = {};
    myVoteSelections = {};
    votesSubmitted = false;
    votingSubmitBtn = null;
    votingStatusEl = null;
    votingTimerEl = null;
    clearInterval(timerInterval);
    stopTypingSound();
    enableInputs(false);

    round = Number(message.round) || round;
    letter = String(message.letter || letter).toUpperCase().slice(0, 1);
    categories = sanitizeCategories(message.categories || categories);
    votingPayload = { players: sanitizeVotingPlayers(message.players) };

    updateRoundHint();
    updateScoreboard();
    showVotingModal(votingPayload);
    startVotingTimer();
  }

  function startVotingTimer() {
    clearInterval(votingCountdown);
    votingCountdown = null;

    const deadline = Date.now() + VOTE_TIME * 1000;

    const tick = function () {
      if (!votingActive || !votingTimerEl) return;
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      votingTimerEl.textContent = tr('online.voteTimeLeft', { seconds: remaining });
    };

    tick();
    votingCountdown = window.setInterval(tick, 1000);

    if (!isHost) return;

    clearTimeout(finishTimer);
    finishTimer = window.setTimeout(function () {
      if (votingActive) finishVoting();
    }, VOTE_TIME * 1000);
  }

  function handleVotes(message, connection) {
    if (!isHost || !votingActive) return;

    votesByPlayer[connection.peer] = sanitizeVotes(message.votes);
    maybeFinishVoting();
  }

  function maybeFinishVoting() {
    if (!isHost || !votingActive) return;

    const voters = players.filter(function (player) {
      return player.connected !== false && !(player.auto || autoPlayers.has(player.id));
    });

    if (!voters.length) {
      finishVoting();
      return;
    }

    const missing = voters.some(function (player) {
      return !Object.prototype.hasOwnProperty.call(votesByPlayer, player.id);
    });

    if (!missing) finishVoting();
  }

  function finishVoting() {
    if (!isHost || !votingActive) return;

    clearTimeout(finishTimer);
    clearInterval(votingCountdown);
    votingCountdown = null;
    votingActive = false;

    const valid = resolveValidity();
    const payloadPlayers = calculateRoundScores(valid);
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

  function resolveValidity() {
    const result = {};
    const payloadPlayers =
      votingPayload && Array.isArray(votingPayload.players) ? votingPayload.players : [];

    payloadPlayers.forEach(function (player) {
      result[player.id] = {};
    });

    categories.forEach(function (category) {
      payloadPlayers.forEach(function (player) {
        const answer = String(
          player.answers && player.answers[category] ? player.answers[category] : ''
        ).trim();

        if (!answer) {
          result[player.id][category] = false;
          return;
        }

        // A letra sorteada é objetiva: uma resposta que não começa por ela
        // nunca pode contar como certa, mesmo que os votos digam o contrário.
        if (!startsWithLetter(answer)) {
          result[player.id][category] = false;
          return;
        }

        let validVotes = 0;
        let invalidVotes = 0;

        Object.keys(votesByPlayer).forEach(function (voterId) {
          if (voterId === player.id) return;
          const voter = votesByPlayer[voterId];
          if (!voter || !voter[player.id]) return;
          const choice = voter[player.id][category];
          if (choice === true) validVotes += 1;
          else if (choice === false) invalidVotes += 1;
        });

        // Jogadores com direito a votar nesta resposta: todos os outros da
        // ronda que estão ligados e que não são computador.
        const eligibleVoters = payloadPlayers.filter(function (candidate) {
          return (
            candidate.id !== player.id &&
            candidate.connected !== false &&
            !candidate.auto
          );
        }).length;

        if (validVotes + invalidVotes === 0 || !eligibleVoters) {
          // Sem votos (ou sem ninguém para votar), usa o dicionário em vez
          // de assumir que está tudo certo.
          result[player.id][category] = isAnswerValid(category, answer);
          return;
        }

        // Maioria: uma resposta só é validada se a maioria dos jogadores com
        // direito a votar a marcar como "Certa".
        result[player.id][category] = validVotes > Math.floor(eligibleVoters / 2);
      });
    });

    return result;
  }

  // A penalização de -5 pts só pode acontecer quando o próprio jogador
  // carregou em STOP e ficou com respostas erradas (vazias, com a letra
  // erradas ou reprovadas na votação). Quando o tempo esgota — ou quando as
  // respostas são recolhidas automaticamente por causa do STOP de outro —
  // não há penalização, as respostas erradas apenas não pontuam.
  function resolveStopPenalty(playerId, valid) {
    if (!manualStoppers.has(playerId)) return 0;

    const hasWrongAnswer = categories.some(function (category) {
      return valid[category] === false;
    });

    return hasWrongAnswer ? 5 : 0;
  }

  function calculateRoundScores(validMap) {
    const result = players.map(function (player) {
      const answers = sanitizeAnswers(answersByPlayer[player.id]);
      const valid = validMap[player.id] || {};
      const penalty = resolveStopPenalty(player.id, valid);
      penalties[player.id] = penalty;

      return {
        id: player.id,
        name: player.name,
        answers: answers,
        valid: valid,
        points: 0,
        penalty: penalty,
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

      Object.keys(groups).forEach(function (key) {
        const group = groups[key];
        const points = group.length > 1 ? 5 : 10;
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
    votingActive = false;
    stopTypingSound();
    clearInterval(timerInterval);
    clearInterval(votingCountdown);
    votingCountdown = null;
    clearTimeout(finishTimer);
    round = Number(message.round) || round;
    letter = String(message.letter || letter).toUpperCase().slice(0, 1);

    if (message.tournamentState) {
      applyTournamentState(message.tournamentState);
    } else if (message.tournament) {
      applyTournamentInfo(message.tournament);
    }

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
      final: Boolean(message.final),
      tournament: message.tournament || null,
      tournamentState: tournament ? JSON.parse(JSON.stringify(tournament)) : null
    };

    lastRoundPayload = payload;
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

    const info = payload.tournament || null;

    const title = document.createElement('h2');
    title.className = 'game-modal-title';

    const subtitle = document.createElement('p');
    subtitle.className = 'game-modal-subtitle';

    if (info) {
      title.textContent = info.tie
        ? tr('online.tournamentTieTitle')
        : info.walkover
          ? tr('online.tournamentWalkoverTitle')
          : tr('online.tournamentResultTitle');
      subtitle.textContent = tr('online.tournamentMatchSubtitle', {
        p1: playerNameById(info.current ? info.current.p1 : ''),
        p2: playerNameById(info.current ? info.current.p2 : ''),
        letter: payload.letter
      });
    } else {
      title.textContent = tr('online.roundEndTitle', { round: payload.round });
      subtitle.textContent = tr('online.roundEndSubtitleMulti', { letter: payload.letter });
    }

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

    if (info) {
      button.textContent = payload.final
        ? tr('online.seeResult')
        : info.tie
          ? tr('online.playTiebreak')
          : tr('online.nextMatch');

      if (!isHost) {
        button.disabled = true;
        button.textContent = tr('online.waitingHostNextMatch');
      }

      button.addEventListener('click', function () {
        handleTournamentContinue(payload);
      });
    } else {
      button.textContent = payload.final ? tr('online.seeResult') : tr('online.nextRound');
      button.addEventListener('click', function () {
        if (payload.final) {
          handleFinalContinue();
          return;
        }

        handleNextRound();
      });
    }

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

    if (info) {
      card.appendChild(buildTournamentSummary(info));
    }

    card.appendChild(actions);
    modal.appendChild(card);
    document.body.appendChild(modal);
    roundModal = modal;

    window.setTimeout(function () {
      button.focus();
    }, 60);
  }

  function showVotingModal(payload) {
    closeRoundModal();
    myVoteSelections = {};
    votesSubmitted = false;

    payload.players.forEach(function (player) {
      if (player.id === myId) return;
      myVoteSelections[player.id] = {};
      categories.forEach(function (category) {
        const answer = player.answers && player.answers[category]
          ? String(player.answers[category]).trim()
          : '';
        myVoteSelections[player.id][category] = isAnswerValid(category, answer);
      });
    });

    const modal = document.createElement('div');
    modal.className = 'game-modal';

    const card = document.createElement('div');
    card.className = 'game-modal-card vote-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');

    const title = document.createElement('h2');
    title.className = 'game-modal-title';
    title.textContent = tr('online.votingTitle', { round: round });

    const subtitle = document.createElement('p');
    subtitle.className = 'game-modal-subtitle';
    subtitle.textContent = tr('online.votingSubtitle');

    const scoring = document.createElement('p');
    scoring.className = 'vote-scoring';
    scoring.textContent = tr('online.votingScoring');

    const timer = document.createElement('p');
    timer.className = 'vote-timer';
    timer.textContent = tr('online.voteTimeLeft', { seconds: VOTE_TIME });
    votingTimerEl = timer;

    const body = document.createElement('div');
    body.className = 'game-modal-body vote-body';

    categories.forEach(function (category) {
      const section = document.createElement('div');
      section.className = 'vote-category';

      const heading = document.createElement('div');
      heading.className = 'vote-category-title';
      heading.textContent = getCategoryName(category);
      section.appendChild(heading);

      payload.players.forEach(function (player) {
        const answer = player.answers && player.answers[category]
          ? String(player.answers[category]).trim()
          : '';

        const row = document.createElement('div');
        row.className = 'vote-row';

        const name = document.createElement('span');
        name.className = 'vote-player';
        name.textContent =
          player.name + (player.id === myId ? tr('common.youSuffix') : '');
        row.appendChild(name);

        const value = document.createElement('strong');
        value.className = 'vote-answer';
        value.textContent = answer || tr('online.voteBlank');
        if (!answer) value.classList.add('is-blank');
        row.appendChild(value);

        if (player.id === myId) {
          const own = document.createElement('span');
          own.className = 'vote-own';
          own.textContent = tr('online.voteYourAnswer');
          row.appendChild(own);
        } else if (!answer) {
          row.classList.add('is-blank');
        } else {
          const controls = document.createElement('div');
          controls.className = 'vote-controls';

          const yes = document.createElement('button');
          yes.type = 'button';
          yes.className =
            'vote-btn is-yes' +
            (myVoteSelections[player.id][category] ? ' is-selected' : '');
          yes.textContent = tr('online.voteValid');

          const no = document.createElement('button');
          no.type = 'button';
          no.className =
            'vote-btn is-no' +
            (myVoteSelections[player.id][category] ? '' : ' is-selected');
          no.textContent = tr('online.voteInvalid');

          yes.addEventListener('click', function () {
            if (votesSubmitted) return;
            myVoteSelections[player.id][category] = true;
            yes.classList.add('is-selected');
            no.classList.remove('is-selected');
          });

          no.addEventListener('click', function () {
            if (votesSubmitted) return;
            myVoteSelections[player.id][category] = false;
            no.classList.add('is-selected');
            yes.classList.remove('is-selected');
          });

          controls.appendChild(yes);
          controls.appendChild(no);
          row.appendChild(controls);
        }

        section.appendChild(row);
      });

      body.appendChild(section);
    });

    const status = document.createElement('p');
    status.className = 'vote-status';
    votingStatusEl = status;

    const submit = document.createElement('button');
    submit.type = 'button';
    submit.className = 'btn btn-primary';
    submit.textContent = tr('online.submitVotes');
    submit.addEventListener('click', submitVotes);
    votingSubmitBtn = submit;

    const actions = document.createElement('div');
    actions.className = 'game-modal-actions vote-actions';
    actions.appendChild(submit);

    card.appendChild(title);
    card.appendChild(subtitle);
    card.appendChild(scoring);
    card.appendChild(timer);
    card.appendChild(body);
    card.appendChild(status);
    card.appendChild(actions);
    modal.appendChild(card);
    document.body.appendChild(modal);
    roundModal = modal;

    window.setTimeout(function () {
      submit.focus();
    }, 60);
  }

  function submitVotes() {
    if (isSpectator || !votingActive || votesSubmitted) return;

    const votes = {};
    Object.keys(myVoteSelections).forEach(function (playerId) {
      if (playerId === myId) return;
      votes[playerId] = myVoteSelections[playerId];
    });

    votesSubmitted = true;
    syncCornerLoader();
    if (votingStatusEl) votingStatusEl.textContent = tr('online.votesSent');
    if (votingSubmitBtn) {
      votingSubmitBtn.disabled = true;
      votingSubmitBtn.textContent = tr('online.submitVotes');
    }

    if (isHost) {
      votesByPlayer[myId] = sanitizeVotes(votes);
      maybeFinishVoting();
      return;
    }

    send({ type: 'votes', votes: votes });
  }

  function closeRoundModal() {
    if (!roundModal) return;
    roundModal.remove();
    roundModal = null;
    votingSubmitBtn = null;
    votingStatusEl = null;
    votingTimerEl = null;
  }

  function handleNextRound() {
    closeRoundModal();

    if (isHost) {
      startNextRound();
      return;
    }

    showWaitingOverlay(tr('online.waitingNextRound'));
  }

  function handleFinalContinue() {
    closeRoundModal();

    if (isHost) {
      broadcastGameOver(buildResults());
      return;
    }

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

    closeVoicePeer(id);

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

    if (votingActive) maybeFinishVoting();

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

      if (tournament && tournament.current && isMatchParticipant(id)) {
        forfeitTournamentMatch(id);
      } else if (!tournament && roundActive && !submitted.has(id)) {
        answersByPlayer[id] = sanitizeAnswers({});
        penalties[id] = 0;
        submitted.add(id);
        updateRoundHint();
        maybeFinishRound();
      }

      if (votingActive) maybeFinishVoting();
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
    if (spectators.has(id)) {
      spectators.delete(id);
      updateLobbyUI();
      return;
    }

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

    const wasRoundActive = roundActive;
    roundActive = false;
    closeRoundModal();

    if (tournament && !tournament.finished) {
      if (tournament.current && !wasRoundActive) {
        if (lastRoundPayload) {
          sendAll(lastRoundPayload);
          showRoundModal(lastRoundPayload);
        } else {
          startTournamentMatch();
        }
      } else if (tournament.current) {
        round = tournament.matchNumber || round;
        prepareRound(round, letter || pickLetter(), ROUND_TIME);
        sendAll({
          type: 'roundStart',
          round: round,
          letter: letter,
          categories: categories,
          maxRounds: Math.max(round, 1),
          timeLeft: ROUND_TIME,
          players: publicPlayers(),
          tournament: tournamentGuestInfo(),
          tournamentState: JSON.parse(JSON.stringify(tournament))
        });
      } else {
        startTournamentMatch();
      }
    } else if (round > 0) {
      if (!wasRoundActive && lastRoundPayload) {
        sendAll(lastRoundPayload);
        showRoundModal(lastRoundPayload);
      } else {
        prepareRound(round, letter || pickLetter(), ROUND_TIME);
        sendAll({
          type: 'roundStart',
          round: round,
          letter: letter,
          categories: categories,
          maxRounds: maxRounds,
          timeLeft: ROUND_TIME,
          players: publicPlayers()
        });
      }
    } else {
      startNextRound();
    }

    saveHostSnapshot();
  }

  function wakeConnection(force) {
    if (leaving || gameOver) return;

    if (!peer || peer._closed) {
      if (!roomCode || roomCode.length !== 5) return;
      if (isHost) {
        createHostPeer();
      } else if (!guestConnected) {
        connectToHost(roomCode);
      }
      return;
    }

    if (typeof peer.wake === 'function') {
      peer.wake(Boolean(force));
      return;
    }

    if (typeof peer.isConnected === 'function' && peer.isConnected() && !force) return;

    if (typeof peer.reconnect === 'function') {
      try {
        peer.reconnect();
      } catch (error) {
        /* ignorar */
      }
    }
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

  function kickPlayer(id, name) {
    if (!isHost || id === myId) return;

    if (!window.confirm(tr('online.kickConfirm', { name: name }))) return;

    const connection = hostConns.get(id);

    if (connection) {
      safeSend(connection, { type: 'kicked' });
      hostConns.delete(id);
      window.setTimeout(function () {
        try {
          connection.close();
        } catch (error) {
          /* ignorar */
        }
      }, 150);
    }

    spectators.delete(id);
    removePlayer(id, true);
    updateLobbyUI();
  }

  function removePlayer(id, notify) {
    const removed = players.find(function (player) {
      return player.id === id;
    });

    if (!removed) return;

    closeVoicePeer(id);

    players = players.filter(function (player) {
      return player.id !== id;
    });
    submitted.delete(id);
    delete answersByPlayer[id];
    delete penalties[id];
    delete progressByPlayer[id];
    delete votesByPlayer[id];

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
    } else if (votingActive) {
      maybeFinishVoting();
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

    const dictionaries = getCategoryDictionaries(category);

    if (!dictionaries.length) {
      if (category === 'profession') return normalize(answer).length >= 3;
      return normalize(answer).length >= 2;
    }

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

  function sanitizeVotingPlayers(value) {
    const list = Array.isArray(value) ? value : [];
    return list.filter(function (player) {
      return player && typeof player.id === 'string';
    }).map(function (player) {
      return {
        id: player.id,
        name: String(player.name || tr('common.player')).slice(0, 18),
        connected: player.connected !== false,
        auto: Boolean(player.auto),
        answers: sanitizeAnswers(player.answers)
      };
    });
  }

  function sanitizeVotes(value) {
    const result = {};

    if (!value || typeof value !== 'object') return result;

    Object.keys(value).forEach(function (playerId) {
      if (typeof playerId !== 'string') return;
      const playerVotes = value[playerId];
      if (!playerVotes || typeof playerVotes !== 'object') return;

      const entry = {};
      categories.forEach(function (category) {
        if (typeof playerVotes[category] === 'boolean') {
          entry[category] = playerVotes[category];
        }
      });
      result[playerId] = entry;
    });

    return result;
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
      maxRounds: maxRounds,
      tournamentMode: tournamentMode,
      tournament: tournamentGuestInfo()
    });
  }

  function updateLobbyUI() {
    if (!onlineLobby || !onlinePlayerList) return;

    updateTournamentModeUI();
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

      if (isHost && player.id !== myId) {
        const kickBtn = document.createElement('button');
        kickBtn.type = 'button';
        kickBtn.className = 'online-kick-btn';
        kickBtn.textContent = '×';
        kickBtn.title = tr('online.kickPlayer', { name: player.name });
        kickBtn.setAttribute('aria-label', tr('online.kickPlayer', { name: player.name }));
        kickBtn.addEventListener('click', function () {
          kickPlayer(player.id, player.name);
        });
        item.appendChild(kickBtn);
      }

      onlinePlayerList.appendChild(item);
    });

    if (onlinePlayersLabel) {
      let label = tr('online.playersInRoom', {
        count: players.length,
        max: MAX_PLAYERS
      });

      if (spectators.size > 0) {
        label += ' · ' + tr('online.spectatorsCount', { count: spectators.size });
      }

      onlinePlayersLabel.textContent = label;
    }

    updateChatAvailability();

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
    if (window.SoundManager) window.SoundManager.stopMusic();
    clearInterval(timerInterval);
    clearTimeout(finishTimer);
    stopVoiceChat();
    closeChatPanel();
    updateChatAvailability();

    if (!gameRecorded && window.STOP_AUTH) {
      gameRecorded = true;
      const mine = players.find(function (player) {
        return player.id === myId;
      });

      if (mine && window.STOP_AUTH.getUser()) {
        const tournamentScore = tournament && tournament.standings && tournament.standings[mine.id]
          ? Number(tournament.standings[mine.id].points) || 0
          : null;
        const finalScore = tournamentScore === null ? mine.score : tournamentScore;

        let won = false;

        if (tournament && tournament.finished) {
          won = tournament.champion === mine.id;
        } else {
          const bestScore = results.reduce(function (best, player) {
            return Math.max(best, Number(player.score) || 0);
          }, Number.NEGATIVE_INFINITY);
          const topPlayers = results.filter(function (player) {
            return (Number(player.score) || 0) === bestScore;
          });
          won = topPlayers.length === 1 && topPlayers[0].name === mine.name;
        }

        window.STOP_AUTH.recordGame({
          score: finalScore,
          won: won,
          mode: 'online',
          clientId: gameClientId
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

    // Sem Nome/País preenchidos o jogador é avisado numa janela do jogo e
    // decide se desiste na mesma ou se continua a jogar.
    if (hasRequiredAnswers()) {
      if (!(await askSurrender('online.surrenderConfirm'))) {
        return;
      }
    } else if (!(await confirmSurrenderWithMissing())) {
      return;
    }

    if (window.SoundManager) window.SoundManager.stopMusic();

    if (isHost) {
      if (tournament && roundActive && tournament.current && isMatchParticipant(myId)) {
        forfeitTournamentMatch(myId);
        return;
      }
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

  function updateChatAvailability() {
    if (!chatToggle) return;
    const available = Boolean(lobbyStarted) && !gameOver && !leaving;
    chatToggle.classList.toggle('hidden', !available);
    if (!available && chatOpen) closeChatPanel();
  }

  function setupChat() {
    if (!chatToggle || !chatPanel) return;

    chatInput.placeholder = tr('chat.placeholder');
    chatMessagesEl.innerHTML = '';
    setChatMode('text');
    setVoiceStatus(tr('chat.voiceHint'));
    updateChatAvailability();

    chatToggle.addEventListener('click', toggleChatPanel);
    chatCloseBtn.addEventListener('click', closeChatPanel);
    chatTabText.addEventListener('click', function () {
      setChatMode('text');
    });
    chatTabVoice.addEventListener('click', function () {
      setChatMode('voice');
    });
    chatForm.addEventListener('submit', function (event) {
      event.preventDefault();
      sendChatText();
    });
    voiceToggleBtn.addEventListener('click', toggleVoice);

    chatAudioContainer = document.createElement('div');
    chatAudioContainer.className = 'chat-voice-audios';
    document.body.appendChild(chatAudioContainer);

    chatNotificationsEl = document.createElement('div');
    chatNotificationsEl.className = 'chat-notifications';
    chatNotificationsEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(chatNotificationsEl);
  }

  function toggleChatPanel() {
    if (chatPanel.classList.contains('hidden')) {
      openChatPanel();
    } else {
      closeChatPanel();
    }
  }

  function openChatPanel() {
    if (!chatToggle || chatToggle.classList.contains('hidden')) return;
    chatPanel.classList.remove('hidden');
    chatToggle.setAttribute('aria-expanded', 'true');
    chatOpen = true;
    chatUnread = 0;
    updateChatBadge();
    if (!chatModeVoice) chatInput.focus();
    scrollChatToBottom(true);
  }

  function closeChatPanel() {
    chatPanel.classList.add('hidden');
    chatToggle.setAttribute('aria-expanded', 'false');
    chatOpen = false;
  }

  function setChatMode(mode) {
    chatModeVoice = mode === 'voice';
    chatTabText.classList.toggle('is-active', !chatModeVoice);
    chatTabVoice.classList.toggle('is-active', chatModeVoice);
    chatTabText.setAttribute('aria-selected', String(!chatModeVoice));
    chatTabVoice.setAttribute('aria-selected', String(chatModeVoice));
    chatViewText.classList.toggle('hidden', chatModeVoice);
    chatViewVoice.classList.toggle('hidden', !chatModeVoice);
    if (!chatModeVoice && chatOpen) chatInput.focus();
    updateVoiceUI();
  }

  function updateChatBadge() {
    if (!chatBadge) return;
    chatBadge.textContent = String(chatUnread);
    chatBadge.classList.toggle('hidden', chatUnread <= 0);
  }

  function dismissChatNotification(notice) {
    if (!notice) return;
    const timer = chatNotificationTimers.get(notice);
    if (timer) {
      window.clearTimeout(timer);
      chatNotificationTimers.delete(notice);
    }
    if (notice.dataset.leaving === '1') return;
    notice.dataset.leaving = '1';
    notice.classList.add('is-leaving');
    window.setTimeout(function () {
      if (notice.parentNode) notice.parentNode.removeChild(notice);
    }, 220);
  }

  function showChatNotification(options) {
    if (!chatNotificationsEl || !options) return;

    const isVoice = options.kind === 'voice';
    const notice = document.createElement('div');
    notice.className = 'chat-notification ' + (isVoice ? 'is-voice' : 'is-text');
    notice.setAttribute('role', 'status');

    const icon = document.createElement('span');
    icon.className = 'chat-notification-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = isVoice
      ? '<svg viewBox="0 0 24 24"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3z" fill="currentColor"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M8 21h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-4 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="currentColor"/></svg>';

    const body = document.createElement('div');
    body.className = 'chat-notification-body';

    const title = document.createElement('strong');
    title.className = 'chat-notification-title';
    title.textContent = String(options.title || '');
    body.appendChild(title);

    if (options.text) {
      const text = document.createElement('span');
      text.className = 'chat-notification-text';
      text.textContent = String(options.text);
      body.appendChild(text);
    }

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'chat-notification-close';
    close.setAttribute('aria-label', tr('chat.close'));
    close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    close.addEventListener('click', function () {
      dismissChatNotification(notice);
    });

    notice.appendChild(icon);
    notice.appendChild(body);
    notice.appendChild(close);

    if (options.actionLabel && typeof options.onAction === 'function') {
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'chat-notification-action';
      action.textContent = String(options.actionLabel);
      action.addEventListener('click', function () {
        dismissChatNotification(notice);
        options.onAction();
      });
      body.appendChild(action);
    }

    chatNotificationsEl.prepend(notice);

    while (chatNotificationsEl.childElementCount > 3) {
      const oldest = chatNotificationsEl.lastElementChild;
      const timer = chatNotificationTimers.get(oldest);
      if (timer) window.clearTimeout(timer);
      chatNotificationTimers.delete(oldest);
      if (oldest && oldest.parentNode) oldest.parentNode.removeChild(oldest);
    }

    const duration = Number(options.duration) > 0 ? Number(options.duration) : CHAT_NOTICE_DURATION;
    const timer = window.setTimeout(function () {
      dismissChatNotification(notice);
    }, duration);
    chatNotificationTimers.set(notice, timer);
  }

  function notifyChatMessage(payload) {
    const name =
      String((payload && payload.name) || '').trim() ||
      findPlayerName(payload && payload.from) ||
      tr('online.opponentName');

    showChatNotification({
      kind: 'text',
      title: tr('chat.notifyTextTitle', { name: name }),
      text: payload && payload.text,
      actionLabel: tr('chat.notifyOpen'),
      onAction: function () {
        openChatPanel();
        setChatMode('text');
        if (chatInput) chatInput.focus();
      }
    });
  }

  function notifyVoiceInvite(name) {
    showChatNotification({
      kind: 'voice',
      title: tr('chat.notifyVoiceTitle', { name: name || tr('online.opponentName') }),
      text: tr('chat.notifyVoiceText'),
      actionLabel: tr('chat.notifyJoinVoice'),
      duration: CHAT_NOTICE_DURATION + 4000,
      onAction: function () {
        openChatPanel();
        setChatMode('voice');
        if (!chatVoiceEnabled) enableVoice();
      }
    });
  }

  function sanitizeChatText(value) {
    return String(value || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, CHAT_MAX_LENGTH);
  }

  function findPlayerName(id) {
    const player = players.find(function (entry) {
      return entry.id === id;
    });
    return player ? player.name : '';
  }

  function normalizeChatMessage(message, fallbackFrom) {
    return {
      id: String((message && message.id) || ''),
      from: String((message && message.from) || fallbackFrom || ''),
      name: String((message && message.name) || '').slice(0, 18),
      text: sanitizeChatText(message && message.text),
      time: Number(message && message.time) || Date.now()
    };
  }

  function formatChatTime(time) {
    try {
      return new Date(time).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (error) {
      return '';
    }
  }

  function scrollChatToBottom(force) {
    if (!chatMessagesEl) return;
    const nearBottom =
      chatMessagesEl.scrollHeight -
        chatMessagesEl.scrollTop -
        chatMessagesEl.clientHeight <
      80;
    if (force || nearBottom) {
      chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
    }
  }

  function appendChatMessage(payload) {
    if (!chatMessagesEl) return;

    const message = normalizeChatMessage(payload);
    if (!message.text) return;

    const mine = message.from === myId || (!message.from && isHost);
    const item = document.createElement('li');
    item.className = 'chat-message' + (mine ? ' is-mine' : '');

    const author = document.createElement('span');
    author.className = 'chat-author';
    author.textContent = mine
      ? tr('chat.you')
      : message.name || findPlayerName(message.from) || tr('online.opponentName');

    const text = document.createElement('span');
    text.className = 'chat-text';
    text.textContent = message.text;

    const time = document.createElement('span');
    time.className = 'chat-time';
    time.textContent = formatChatTime(message.time);

    item.appendChild(author);
    item.appendChild(text);
    item.appendChild(time);
    chatMessagesEl.appendChild(item);

    while (chatMessagesEl.childElementCount > 200) {
      chatMessagesEl.removeChild(chatMessagesEl.firstElementChild);
    }

    scrollChatToBottom(mine);

    const readingText = chatOpen && !chatModeVoice;
    if (!mine && !readingText) {
      chatUnread += 1;
      updateChatBadge();
      notifyChatMessage(message);
    }
  }

  function sendChatText() {
    const text = sanitizeChatText(chatInput.value);
    if (!text) return;
    chatInput.value = '';

    const message = {
      type: 'chat',
      id: 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7),
      from: myId,
      name: myName,
      text: text,
      time: Date.now()
    };

    appendChatMessage(message);

    if (isHost) {
      sendAll(message);
    } else if (conn && conn.open) {
      safeSend(conn, message);
    }
  }

  function handleChatFromPlayer(peerId, message) {
    const text = sanitizeChatText(message && message.text);
    if (!text) return;

    const payload = {
      type: 'chat',
      id: String((message && message.id) || ''),
      from: peerId,
      name: findPlayerName(peerId) || String((message && message.name) || '').slice(0, 18),
      text: text,
      time: Number(message && message.time) || Date.now()
    };

    appendChatMessage(payload);
    sendAllExcept(peerId, payload);
  }

  function toggleVoice() {
    if (chatVoiceEnabled) disableVoice();
    else enableVoice();
  }

  function enableVoice() {
    if (chatVoiceBusy || chatVoiceEnabled) return;

    if (
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof window.RTCPeerConnection !== 'function'
    ) {
      setVoiceStatus(tr('chat.voiceUnsupported'));
      return;
    }

    chatVoiceBusy = true;
    setVoiceStatus(tr('chat.voiceRequesting'));

    navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      })
      .then(function (stream) {
        chatVoiceBusy = false;
        chatVoiceStream = stream;
        chatVoiceEnabled = true;
        updateVoiceUI();
        setVoiceStatus(tr('chat.voiceOn'));
        announceVoice(true);
        players.forEach(function (player) {
          if (player.id !== myId && player.connected !== false) {
            ensureVoicePeer(player.id, player.name, true);
          }
        });
      })
      .catch(function () {
        chatVoiceBusy = false;
        chatVoiceEnabled = false;
        updateVoiceUI();
        setVoiceStatus(tr('chat.voiceDenied'));
      });
  }

  function disableVoice() {
    if (!chatVoiceEnabled && !chatVoiceStream) return;
    announceVoice(false);
    stopVoiceChat();
    setVoiceStatus(tr('chat.voiceOff'));
  }

  function stopVoiceChat() {
    chatVoiceEnabled = false;
    chatVoiceBusy = false;

    if (chatVoiceStream) {
      chatVoiceStream.getTracks().forEach(function (track) {
        try {
          track.stop();
        } catch (error) {
          /* ignorar */
        }
      });
      chatVoiceStream = null;
    }

    closeAllVoicePeers();
    updateVoiceUI();
  }

  function announceVoice(active) {
    const message = {
      type: 'voiceHello',
      active: Boolean(active),
      id: myId,
      name: myName
    };

    if (isHost) {
      sendAll(message);
    } else if (conn && conn.open) {
      safeSend(conn, message);
    }
  }

  function announceVoiceTo(remoteId, name) {
    if (!chatVoiceEnabled) return;

    if (isHost) {
      const connection = hostConns.get(remoteId);
      if (connection && connection.open) {
        safeSend(connection, {
          type: 'voiceHello',
          active: true,
          id: 'host',
          name: myName
        });
      }
    } else if (conn && conn.open) {
      safeSend(conn, {
        type: 'voiceHello',
        active: true,
        id: myId,
        name: myName
      });
    }

    ensureVoicePeer(remoteId, name, true);
  }

  function handleVoiceHelloFromHost(peerId, message) {
    const name =
      findPlayerName(peerId) ||
      String((message && message.name) || '').slice(0, 18) ||
      tr('online.guestName');
    const active = Boolean(message && message.active);
    const wasActive = chatVoiceActive.has(peerId);

    if (active) {
      chatVoiceActive.add(peerId);
      chatVoiceNames.set(peerId, name);
      if (chatVoiceEnabled) ensureVoicePeer(peerId, name, true);
    } else {
      chatVoiceActive.delete(peerId);
      closeVoicePeer(peerId);
    }

    if (active && !wasActive && !chatVoiceEnabled) notifyVoiceInvite(name);

    sendAllExcept(peerId, {
      type: 'voiceHello',
      active: active,
      id: peerId,
      name: name
    });
    updateVoiceUI();
  }

  function handleVoiceHelloForGuest(message) {
    const remoteId = String((message && message.id) || '');
    if (!remoteId || remoteId === myId) return;

    const name =
      findPlayerName(remoteId) ||
      String((message && message.name) || '').slice(0, 18) ||
      tr('online.opponentName');
    const active = Boolean(message && message.active);
    const wasActive = chatVoiceActive.has(remoteId);

    if (active) {
      chatVoiceActive.add(remoteId);
      chatVoiceNames.set(remoteId, name);
      if (chatVoiceEnabled) ensureVoicePeer(remoteId, name, true);
    } else {
      chatVoiceActive.delete(remoteId);
      closeVoicePeer(remoteId);
    }

    if (active && !wasActive && !chatVoiceEnabled) notifyVoiceInvite(name);

    updateVoiceUI();
  }

  function routeVoiceSignal(peerId, message) {
    const to = String((message && message.to) || '');
    if (!to) return;

    if (to === 'host') {
      handleVoiceSignal(peerId, message && message.payload);
      return;
    }

    const target = hostConns.get(to);
    if (target && target.open) {
      safeSend(target, {
        type: 'voiceSignal',
        from: peerId,
        payload: message && message.payload
      });
    }
  }

  function sendVoiceSignal(remoteId, payload) {
    if (!remoteId) return;

    const message = {
      type: 'voiceSignal',
      to: remoteId,
      from: myId,
      payload: payload
    };

    if (isHost) {
      const target = hostConns.get(remoteId);
      if (target && target.open) safeSend(target, message);
    } else if (conn && conn.open) {
      safeSend(conn, message);
    }
  }

  function voiceShouldInitiate(remoteId) {
    return String(myId) < String(remoteId);
  }

  function ensureVoicePeer(remoteId, name, restart) {
    if (!chatVoiceEnabled || !chatVoiceStream) return null;
    if (!remoteId || remoteId === myId) return null;
    if (typeof window.RTCPeerConnection !== 'function') return null;

    let pc = chatVoicePeers.get(remoteId);

    if (pc) {
      const settled =
        pc.connectionState === 'connected' || pc.connectionState === 'connecting';
      if (!restart || settled) {
        if (name) chatVoiceNames.set(remoteId, name);
        return pc;
      }
      closeVoicePeer(remoteId);
      pc = null;
    }

    try {
      pc = new window.RTCPeerConnection({ iceServers: ICE_SERVERS });
    } catch (error) {
      return null;
    }

    chatVoicePeers.set(remoteId, pc);
    if (name) chatVoiceNames.set(remoteId, name);
    chatVoicePendingIce.set(remoteId, []);

    chatVoiceStream.getTracks().forEach(function (track) {
      try {
        pc.addTrack(track, chatVoiceStream);
      } catch (error) {
        /* ignorar */
      }
    });

    pc.onicecandidate = function (event) {
      if (event.candidate) {
        sendVoiceSignal(remoteId, {
          kind: 'candidate',
          candidate: event.candidate
        });
      }
    };

    pc.ontrack = function (event) {
      const stream =
        event.streams && event.streams[0]
          ? event.streams[0]
          : new MediaStream([event.track]);
      attachRemoteAudio(remoteId, stream);
    };

    pc.onconnectionstatechange = function () {
      if (pc.connectionState === 'failed') {
        try {
          pc.close();
        } catch (error) {
          /* ignorar */
        }
        chatVoicePeers.delete(remoteId);
        window.setTimeout(function () {
          ensureVoicePeer(remoteId, chatVoiceNames.get(remoteId), true);
        }, 1800);
      }
      updateVoiceUI();
    };

    if (voiceShouldInitiate(remoteId)) {
      pc.createOffer()
        .then(function (offer) {
          return pc.setLocalDescription(offer);
        })
        .then(function () {
          sendVoiceSignal(remoteId, {
            kind: 'offer',
            sdp: pc.localDescription
          });
        })
        .catch(function () {
          /* ignorar */
        });
    }

    updateVoiceUI();
    return pc;
  }

  function handleVoiceSignal(fromId, payload) {
    const remoteId = String(fromId || '');
    if (!remoteId || remoteId === myId) return;
    if (!payload || typeof payload !== 'object') return;
    if (!chatVoiceEnabled) return;

    const kind = String(payload.kind || '');

    if (kind === 'offer') {
      const pc = ensureVoicePeer(remoteId);
      if (!pc) return;
      pc.setRemoteDescription(new RTCSessionDescription(payload.sdp))
        .then(function () {
          flushVoiceIce(remoteId);
          return pc.createAnswer();
        })
        .then(function (answer) {
          return pc.setLocalDescription(answer);
        })
        .then(function () {
          sendVoiceSignal(remoteId, {
            kind: 'answer',
            sdp: pc.localDescription
          });
        })
        .catch(function () {
          /* ignorar */
        });
      return;
    }

    if (kind === 'answer') {
      const pc = chatVoicePeers.get(remoteId);
      if (!pc) return;
      pc.setRemoteDescription(new RTCSessionDescription(payload.sdp))
        .then(function () {
          flushVoiceIce(remoteId);
        })
        .catch(function () {
          /* ignorar */
        });
      return;
    }

    if (kind === 'candidate') {
      const pc = chatVoicePeers.get(remoteId);
      if (!pc) return;

      if (!pc.remoteDescription || !pc.remoteDescription.type) {
        const queue = chatVoicePendingIce.get(remoteId) || [];
        queue.push(payload.candidate);
        chatVoicePendingIce.set(remoteId, queue);
        return;
      }

      try {
        pc.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(function () {
          /* ignorar */
        });
      } catch (error) {
        /* ignorar */
      }
    }
  }

  function flushVoiceIce(remoteId) {
    const pc = chatVoicePeers.get(remoteId);
    const queue = chatVoicePendingIce.get(remoteId) || [];
    chatVoicePendingIce.set(remoteId, []);
    if (!pc) return;

    queue.forEach(function (candidate) {
      try {
        pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(function () {
          /* ignorar */
        });
      } catch (error) {
        /* ignorar */
      }
    });
  }

  function attachRemoteAudio(remoteId, stream) {
    if (!stream) return;

    let audio = chatVoiceAudio.get(remoteId);
    if (!audio) {
      audio = document.createElement('audio');
      audio.autoplay = true;
      audio.setAttribute('playsinline', '');
      audio.className = 'chat-voice-audio';
      (chatAudioContainer || document.body).appendChild(audio);
      chatVoiceAudio.set(remoteId, audio);
    }

    audio.srcObject = stream;
    const promise = audio.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch(function () {
        /* o navegador pode exigir um novo gesto */
      });
    }
  }

  function closeVoicePeer(remoteId) {
    const pc = chatVoicePeers.get(remoteId);
    if (pc) {
      try {
        pc.close();
      } catch (error) {
        /* ignorar */
      }
      chatVoicePeers.delete(remoteId);
    }

    chatVoicePendingIce.delete(remoteId);

    const audio = chatVoiceAudio.get(remoteId);
    if (audio) {
      audio.srcObject = null;
      audio.remove();
      chatVoiceAudio.delete(remoteId);
    }

    chatVoiceNames.delete(remoteId);
    chatVoiceActive.delete(remoteId);
    updateVoiceUI();
  }

  function closeAllVoicePeers() {
    chatVoicePeers.forEach(function (pc, id) {
      try {
        pc.close();
      } catch (error) {
        /* ignorar */
      }
      chatVoiceNames.delete(id);
    });
    chatVoicePeers.clear();
    chatVoicePendingIce.clear();

    chatVoiceAudio.forEach(function (audio) {
      audio.srcObject = null;
      audio.remove();
    });
    chatVoiceAudio.clear();
  }

  function setVoiceStatus(text) {
    if (voiceStatusEl) voiceStatusEl.textContent = text;
  }

  function updateVoiceUI() {
    if (!voiceToggleBtn) return;

    voiceToggleBtn.textContent = chatVoiceEnabled
      ? tr('chat.voiceDisable')
      : tr('chat.voiceEnable');
    voiceToggleBtn.classList.toggle('is-on', chatVoiceEnabled);
    if (chatToggle) chatToggle.classList.toggle('has-voice', chatVoiceEnabled);

    if (!voiceListEl) return;
    voiceListEl.innerHTML = '';

    const ids = Array.from(chatVoicePeers.keys());
    if (!ids.length) {
      const empty = document.createElement('li');
      empty.className = 'chat-voice-empty';
      empty.textContent = chatVoiceEnabled
        ? tr('chat.voiceWaiting')
        : tr('chat.voiceNone');
      voiceListEl.appendChild(empty);
      return;
    }

    ids.forEach(function (id) {
      const item = document.createElement('li');
      item.className = 'chat-voice-peer';

      const label = document.createElement('span');
      label.textContent = chatVoiceNames.get(id) || tr('online.opponentName');

      const dot = document.createElement('span');
      const pc = chatVoicePeers.get(id);
      dot.className =
        'chat-voice-dot' +
        (pc && pc.connectionState === 'connected' ? ' is-on' : '');

      item.appendChild(label);
      item.appendChild(dot);
      voiceListEl.appendChild(item);
    });
  }

  function hideOverlay() {
    overlay.classList.add('hidden');
    statusEl.classList.remove('is-error');
    cancelBtn.classList.remove('hidden');
    cancelBtn.textContent = tr('common.cancel');
    updateChatAvailability();
  }

  function leaveOnline() {
    if (window.SoundManager) {
      window.SoundManager.play('button');
      window.SoundManager.stopMusic();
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
    stopVoiceChat();
    closeChatPanel();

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

  // Estado inicial do loader depois de toda a arranque da página.
  syncCornerLoader();
});
