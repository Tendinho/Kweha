/* ============================================================
   Kweha — Seleção de categorias
   ============================================================ */

document.addEventListener('DOMContentLoaded', function () {
  const categoryItems = Array.from(document.querySelectorAll('.category-item'));
  const nextBtn = document.getElementById('next-to-config');
  const backBtn = document.getElementById('back-to-mode');
  const countLabel = document.getElementById('selection-count');
  const onlineNote = document.getElementById('online-category-note');
  const difficultyPanel = document.getElementById('difficulty-panel');
  const difficultyBtns = Array.from(
    document.querySelectorAll('.difficulty-btn:not(.round-btn):not(.time-btn)')
  );
  const roundsPanel = document.getElementById('rounds-panel');
  const roundBtns = Array.from(document.querySelectorAll('.round-btn'));
  const timePanel = document.getElementById('time-panel');
  const timeBtns = Array.from(document.querySelectorAll('.time-btn'));
  const gameMode = localStorage.getItem('gameMode') || 'computer';
  const REQUIRED = ['name', 'country'];
  const AVAILABLE = categoryItems.map((item) => item.dataset.category);
  const DIFFICULTIES = ['easy', 'normal', 'hard'];
  const ROUND_OPTIONS = [3, 5, 10, 15];
  const TIME_OPTIONS = [120, 180, 240, 300];
  let difficulty = localStorage.getItem('computerDifficulty') || 'normal';
  let rounds = readRounds();
  let roundTime = readTime();

  if (!DIFFICULTIES.includes(difficulty)) difficulty = 'normal';

  const saved = loadSavedCategories();
  let selectedCategories = Array.from(new Set([...REQUIRED, ...saved])).filter((category) =>
    AVAILABLE.includes(category)
  );

  applySelectionToDOM();
  updateCount();

  if (gameMode === 'online' && localStorage.getItem('onlineRole') === 'guest') {
    window.location.href = '/game';
    return;
  }

  if (onlineNote && gameMode === 'online') {
    onlineNote.classList.remove('hidden');
  }

  // Em multiplayer, o anfitrião escolhe as categorias enquanto espera
  // pelos outros jogadores: mostra o loader do Kweha no canto inferior
  // direito (mesmo vídeo/anéis do ecrã de jogo).
  const cornerLoader = document.getElementById('corner-loader');
  const cornerLoaderVideo = cornerLoader ? cornerLoader.querySelector('video') : null;

  function syncCornerLoader() {
    if (!cornerLoader) return;

    const show = gameMode === 'online';
    cornerLoader.classList.toggle('hidden', !show);

    if (!cornerLoaderVideo) return;

    if (show) {
      const playAttempt = cornerLoaderVideo.play();

      if (playAttempt && typeof playAttempt.catch === 'function') {
        playAttempt.catch(function () {
          /* autoplay bloqueado: fica o cartaz do vídeo */
        });
      }
    } else if (!cornerLoaderVideo.paused) {
      cornerLoaderVideo.pause();
    }
  }

  syncCornerLoader();

  // O vídeo tem ~0,8 s de vazio no início e no fim de cada volta:
  // salta-os para o logótipo estar sempre visível.
  if (cornerLoaderVideo) {
    cornerLoaderVideo.addEventListener('timeupdate', function () {
      try {
        const time = cornerLoaderVideo.currentTime;

        if (time >= 6.6 || time < 0.5) {
          cornerLoaderVideo.currentTime = 0.55;
        }
      } catch (error) {
        /* vídeo ainda não pronto para procurar */
      }
    });
  }

  if (gameMode === 'computer' && difficultyPanel) {
    difficultyPanel.classList.remove('hidden');
    applyDifficultyToDOM();
  }

  if (roundsPanel) {
    roundsPanel.classList.remove('hidden');
    applyRoundsToDOM();
  }

  if (timePanel) {
    timePanel.classList.remove('hidden');
    applyTimeToDOM();
  }

  difficultyBtns.forEach(function (button) {
    button.addEventListener('click', function () {
      const next = button.dataset.difficulty;
      if (!DIFFICULTIES.includes(next)) return;
      difficulty = next;
      localStorage.setItem('computerDifficulty', difficulty);
      applyDifficultyToDOM();
      playButtonSound();
    });
  });

  roundBtns.forEach(function (button) {
    button.addEventListener('click', function () {
      const next = Number(button.dataset.rounds);
      if (!ROUND_OPTIONS.includes(next)) return;
      rounds = next;
      localStorage.setItem('totalRounds', String(rounds));
      applyRoundsToDOM();
      playButtonSound();
    });
  });

  timeBtns.forEach(function (button) {
    button.addEventListener('click', function () {
      const next = Number(button.dataset.time);
      if (!TIME_OPTIONS.includes(next)) return;
      roundTime = next;
      localStorage.setItem('roundTime', String(roundTime));
      applyTimeToDOM();
      playButtonSound();
    });
  });

  function readRounds() {
    const stored = Number(localStorage.getItem('totalRounds'));
    return ROUND_OPTIONS.includes(stored) ? stored : 10;
  }

  function readTime() {
    const stored = Number(localStorage.getItem('roundTime'));
    return TIME_OPTIONS.includes(stored) ? stored : 120;
  }

  function applyDifficultyToDOM() {
    difficultyBtns.forEach(function (button) {
      const active = button.dataset.difficulty === difficulty;
      button.classList.toggle('ativo', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function applyRoundsToDOM() {
    roundBtns.forEach(function (button) {
      const active = Number(button.dataset.rounds) === rounds;
      button.classList.toggle('ativo', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function applyTimeToDOM() {
    timeBtns.forEach(function (button) {
      const active = Number(button.dataset.time) === roundTime;
      button.classList.toggle('ativo', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function loadSavedCategories() {
    try {
      const stored = JSON.parse(localStorage.getItem('selectedCategories') || 'null');
      if (!Array.isArray(stored)) return [];
      return stored.filter((category) => typeof category === 'string');
    } catch (error) {
      return [];
    }
  }

  function applySelectionToDOM() {
    categoryItems.forEach((item) => {
      const category = item.dataset.category;
      const isSelected = selectedCategories.includes(category);
      item.classList.toggle('selected', isSelected);
      item.classList.toggle('locked', REQUIRED.includes(category));
      item.setAttribute('aria-pressed', String(isSelected));
    });
  }

  function updateCount() {
    if (!countLabel) return;
    countLabel.textContent = window.I18N
      ? window.I18N.t('categories.count', {
          selected: selectedCategories.length,
          total: categoryItems.length
        })
      : selectedCategories.length + ' de ' + categoryItems.length + ' categorias';
  }

  function playButtonSound() {
    if (window.SoundManager) {
      window.SoundManager.play('button');
    }
  }

  categoryItems.forEach((item) => {
    item.addEventListener('click', function () {
      const category = item.dataset.category;

      if (REQUIRED.includes(category)) return;

      playButtonSound();

      const nowSelected = !item.classList.contains('selected');
      item.classList.toggle('selected', nowSelected);
      item.setAttribute('aria-pressed', String(nowSelected));

      if (nowSelected) {
        if (!selectedCategories.includes(category)) {
          selectedCategories.push(category);
        }
      } else {
        selectedCategories = selectedCategories.filter((value) => value !== category);
      }

      updateCount();
    });
  });

  nextBtn.addEventListener('click', function () {
    if (selectedCategories.length < 2) {
      alert(window.I18N ? window.I18N.t('categories.minAlert') : 'Seleciona pelo menos 2 categorias para jogar!');
      return;
    }

    const currentMode = localStorage.getItem('gameMode') || 'computer';
    localStorage.setItem('selectedCategories', JSON.stringify(selectedCategories));
    localStorage.setItem('totalRounds', String(rounds));
    localStorage.setItem('roundTime', String(roundTime));

    if (currentMode === 'computer') {
      localStorage.setItem('computerDifficulty', difficulty);
    }

    playButtonSound();

    if (window.SoundManager) {
      window.SoundManager.play('start');
    }

    window.location.href = '/game';
  });

  backBtn.addEventListener('click', function () {
    playButtonSound();
    const currentMode = localStorage.getItem('gameMode') || 'computer';

    if (currentMode === 'online') {
      window.location.href = '/setup';
      return;
    }

    window.location.href = '/menu';
  });
});
