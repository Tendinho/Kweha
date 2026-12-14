/* ============================================================
   Kweha — Gerenciador de efeitos sonoros partilhado
   Sons e preferências guardadas em localStorage.
   ============================================================ */

(function () {
  'use strict';

  const STORAGE_KEY = 'gameSettings';

  const DEFAULTS = {
    volume: 0.5,
    soundEnabled: true,
    language: window.I18N ? window.I18N.getLanguage() : 'en'
  };

  const SOURCES = {
    button: '/assets/sounds/Select.mp3',
    typing: '/assets/sounds/SFX - Lápis Escrevendo.mp3',
    stop: '/assets/sounds/14- Sino Escola.mp3',
    win: '/assets/sounds/Es Tu Mesmo.mp3',
    lose: '/assets/sounds/Ta picar (eiii).mp3'
  };

  // Música de fundo: MainMenu.mp3 no menu, definições e categorias;
  // Musica de Jogo.mp3 durante a partida. Sempre a 50%.
  // (o ?v= garante que os navegadores/CDN buscam a versão comprimida)
  const MENU_MUSIC_SOURCE = '/assets/sounds/MainMenu.mp3?v=2';
  const GAME_MUSIC_SOURCE = '/assets/sounds/Musica de Jogo.mp3';
  const MUSIC_VOLUME = 0.5;

  const ICONS = {
    on: '<svg class="icon" aria-hidden="true"><use href="/assets/icons/sprite.svg#i-sound-on"></use></svg>',
    off: '<svg class="icon" aria-hidden="true"><use href="/assets/icons/sprite.svg#i-sound-off"></use></svg>'
  };

  function label(key, fallback) {
    return window.I18N ? window.I18N.t(key) : fallback;
  }

  function readSettings() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
      return { ...DEFAULTS, ...stored };
    } catch (error) {
      return { ...DEFAULTS };
    }
  }

  let settings = readSettings();
  const sounds = {};

  let toggleButton = null;

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (error) {
      /* armazenamento indisponível */
    }
  }

  function applyVolume() {
    const volume = Math.max(0, Math.min(1, Number(settings.volume) || 0));
    Object.keys(sounds).forEach((name) => {
      sounds[name].volume = volume;
    });
  }

  function getSound(name) {
    if (!SOURCES[name]) return null;

    if (!sounds[name]) {
      const audio = new Audio(SOURCES[name]);
      audio.preload = 'auto';
      audio.volume = Math.max(0, Math.min(1, Number(settings.volume) || 0));
      sounds[name] = audio;
    }

    return sounds[name];
  }

  function play(name) {
    if (!settings.soundEnabled) return;

    const sound = getSound(name);
    if (!sound) return;

    try {
      sound.currentTime = 0;
      const promise = sound.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {});
      }
    } catch (error) {
      /* reprodução bloqueada pelo navegador */
    }
  }

  function startLoop(name) {
    if (!settings.soundEnabled) return;

    const sound = getSound(name);
    if (!sound) return;

    sound.loop = true;

    if (!sound.paused) return;

    try {
      const promise = sound.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {});
      }
    } catch (error) {
      /* reprodução bloqueada pelo navegador */
    }
  }

  function stopLoop(name) {
    const sound = sounds[name];
    if (!sound) return;

    try {
      sound.pause();
      sound.currentTime = 0;
    } catch (error) {
      /* ignorar */
    }
  }

  function stopAllLoops() {
    Object.keys(sounds).forEach((name) => {
      if (sounds[name].loop) stopLoop(name);
    });
  }

  let musicAudio = null;
  let musicWanted = false;

  /* A música continua de página em página (menu → definições →
     categorias): a posição atual é guardada em sessionStorage.
     Só as páginas com data-music (MainMenu) gerem a posição — a
     partida usa outra faixa e recomeça de cada vez. */
  const MUSIC_POS_KEY = 'kwehaMusicPos';

  function isMusicPage() {
    return Boolean(document.body && document.body.hasAttribute('data-music'));
  }

  function readMusicPos() {
    if (!isMusicPage()) return 0;

    try {
      const value = Number(sessionStorage.getItem(MUSIC_POS_KEY));
      return Number.isFinite(value) && value > 0 ? value : 0;
    } catch (error) {
      return 0;
    }
  }

  function writeMusicPos(value) {
    if (!isMusicPage()) return;

    try {
      sessionStorage.setItem(MUSIC_POS_KEY, String(value));
    } catch (error) {
      /* armazenamento indisponível */
    }
  }

  function ensureMusicAudio() {
    if (musicAudio) return musicAudio;

    // MainMenu no menu/definições/categorias, Musica de Jogo na partida.
    const source = isMusicPage() ? MENU_MUSIC_SOURCE : GAME_MUSIC_SOURCE;

    musicAudio = new Audio(source);
    musicAudio.preload = 'auto';
    musicAudio.loop = true;

    // Retoma a posição da página anterior antes de começar a tocar.
    const resume = function () {
      const position = readMusicPos();
      if (position <= 0) return;

      try {
        if (!musicAudio.duration || position < musicAudio.duration) {
          musicAudio.currentTime = position;
        }
      } catch (error) {
        /* vídeo/música ainda não pronto para procurar */
      }
    };

    if (musicAudio.readyState >= 1) {
      resume();
    } else {
      musicAudio.addEventListener('loadedmetadata', resume, { once: true });
    }

    // Guarda a posição enquanto toca, para a próxima página continuar.
    musicAudio.addEventListener('timeupdate', function () {
      if (musicAudio && !musicAudio.paused) writeMusicPos(musicAudio.currentTime);
    });

    return musicAudio;
  }

  /* Se o navegador bloquear o autoplay (sem interação prévia),
     tenta outra vez no primeiro toque/tecla do utilizador. */
  let musicRetryHandler = null;
  const MUSIC_RETRY_EVENTS = ['pointerdown', 'keydown', 'touchstart'];

  function unbindMusicRetry() {
    if (!musicRetryHandler) return;

    MUSIC_RETRY_EVENTS.forEach(function (type) {
      document.removeEventListener(type, musicRetryHandler, true);
    });
    musicRetryHandler = null;
  }

  function bindMusicRetry() {
    if (musicRetryHandler) return;

    musicRetryHandler = function () {
      if (!musicWanted || !settings.soundEnabled) {
        unbindMusicRetry();
        return;
      }

      startMusic();

      if (musicAudio && !musicAudio.paused) unbindMusicRetry();
    };

    MUSIC_RETRY_EVENTS.forEach(function (type) {
      document.addEventListener(type, musicRetryHandler, true);
    });
  }

  function startMusic() {
    musicWanted = true;

    if (!settings.soundEnabled) return;

    const audio = ensureMusicAudio();
    audio.volume = MUSIC_VOLUME;

    // Já está a tocar (possivelmente em mudo): garante som.
    if (!audio.paused) {
      audio.muted = false;
      return;
    }

    function unmute() {
      audio.muted = false;
    }

    try {
      const promise = audio.play();
      if (promise && typeof promise.catch === 'function') {
        promise.then(unmute).catch(function () {
          // Autoplay com som bloqueado (sem interação prévia):
          // tenta em mudo — é permitido — e desmuta no primeiro
          // toque/tecla do utilizador.
          audio.muted = true;

          let mutedPlay = null;
          try {
            mutedPlay = audio.play();
          } catch (error) {
            /* reprodução recusada */
          }

          if (mutedPlay && typeof mutedPlay.then === 'function') {
            mutedPlay.then(unmute).catch(function () {});
          }

          bindMusicRetry();
        });
      }
    } catch (error) {
      /* reprodução bloqueada pelo navegador */
      bindMusicRetry();
    }
  }

  function stopMusic() {
    musicWanted = false;
    writeMusicPos(0);
    unbindMusicRetry();

    if (!musicAudio) return;

    try {
      musicAudio.pause();
      musicAudio.currentTime = 0;
      musicAudio.muted = false;
    } catch (error) {
      /* ignorar */
    }
  }

  function pauseMusic() {
    if (!musicAudio) return;

    try {
      musicAudio.pause();
    } catch (error) {
      /* ignorar */
    }
  }

  function updateToggle() {
    if (!toggleButton) return;

    const enabled = settings.soundEnabled;
    toggleButton.innerHTML = enabled ? ICONS.on : ICONS.off;
    toggleButton.classList.toggle('is-off', !enabled);
    const actionLabel = enabled
      ? label('options.soundOff', 'Desligar som')
      : label('options.soundOn', 'Ligar som');
    toggleButton.setAttribute('aria-label', actionLabel);
    toggleButton.setAttribute('title', actionLabel);
    toggleButton.setAttribute('aria-pressed', String(enabled));
  }

  function setSettings(patch) {
    settings = { ...settings, ...patch };
    saveSettings();
    applyVolume();
    updateToggle();

    if (!settings.soundEnabled) {
      stopAllLoops();
      pauseMusic();
    } else if (musicWanted) {
      startMusic();
    }

    return { ...settings };
  }

  function buildToggle() {
    if (toggleButton || document.querySelector('.sound-toggle')) {
      toggleButton = document.querySelector('.sound-toggle');
      updateToggle();
      return;
    }

    toggleButton = document.createElement('button');
    toggleButton.type = 'button';
    toggleButton.className = 'sound-toggle';

    toggleButton.addEventListener('click', () => {
      const enabled = !settings.soundEnabled;
      setSettings({ soundEnabled: enabled });
      if (enabled) play('button');
    });

    document.body.appendChild(toggleButton);
    updateToggle();
  }

  window.addEventListener('stop:languagechange', updateToggle);

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const control = target.closest('button, a, [role="button"]');
    if (!control) return;
    if (control.disabled || control.getAttribute('aria-disabled') === 'true') return;
    if (control.hasAttribute('data-no-click-sound')) return;

    play('button');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopAllLoops();
      pauseMusic();
    } else if (musicWanted && settings.soundEnabled) {
      startMusic();
    }
  });

  window.SoundManager = {
    play,
    startLoop,
    stopLoop,
    startMusic,
    stopMusic,
    getSettings: () => ({ ...settings }),
    setSettings,
    get soundEnabled() {
      return settings.soundEnabled;
    }
  };

  function init() {
    applyVolume();
    buildToggle();

    // Menu, definições e categorias tocam a música do jogo: começa no
    // menu principal e continua nas outras páginas (via sessionStorage).
    if (document.body && document.body.hasAttribute('data-music')) {
      startMusic();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
