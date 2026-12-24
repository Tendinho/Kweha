/* ============================================================
   Kweha — Abertura
   ============================================================ */

(function () {
  'use strict';

  const DURATION = 7000;
  const NEXT_PAGE = '/menu';
  const INTRO_MAX_MS = 9000;

  // Quem abriu o jogo há pouco não repete a abertura nem os 7 s de
  // espera: entra direto no menu. No telemóvel isto era sensível —
  // cada regresso ao ecrã de abertura (inclusive quando o servidor
  // reenviava para o início) custava até 16 s e parecia que os
  // botões não respondiam.
  const SEEN_KEY = 'kwehaSplashSeenAt';
  const SEEN_TTL_MS = 30 * 60 * 1000;

  const loader = document.getElementById('splash-loader');
  const loaderFill = document.getElementById('splash-loader-fill');
  const status = document.getElementById('splash-status');
  const skip = document.getElementById('splash-skip');
  const intro = document.getElementById('splash-intro');
  const introVideo = document.getElementById('splash-intro-video');

  if (!loader) return;

  let finished = false;
  let loadingStarted = false;
  let introEnded = false;
  let progressTicker = null;
  const timers = [];

  function goToMenu() {
    if (finished) return;
    finished = true;

    timers.forEach((timer) => window.clearTimeout(timer));
    if (progressTicker) window.clearInterval(progressTicker);
    window.location.href = NEXT_PAGE;
  }

  const t = function (key) {
    return window.I18N ? window.I18N.t(key) : key;
  };

  function startLoading() {
    if (loadingStarted || finished) return;
    loadingStarted = true;

    // A barra é animada em CSS: reinicia para acompanhar os 7 s de carga.
    if (loaderFill) {
      loaderFill.style.animation = 'none';
      void loaderFill.offsetWidth;
      loaderFill.style.animation = '';
    }

    const messages = [
      { at: 0, text: t('splash.statusSharpening') },
      { at: 0.3, text: t('splash.statusDrawing') },
      { at: 0.62, text: t('splash.statusShuffling') },
      { at: 0.88, text: t('splash.statusReady') }
    ];

    messages.forEach((message) => {
      timers.push(
        window.setTimeout(() => {
          if (status) status.textContent = message.text;
        }, message.at * DURATION)
      );
    });

    timers.push(window.setTimeout(goToMenu, DURATION));

    const start = performance.now();
    progressTicker = window.setInterval(() => {
      const progress = Math.min(100, ((performance.now() - start) / DURATION) * 100);
      loader.setAttribute('aria-valuenow', String(Math.round(progress)));

      if (progress >= 100) {
        window.clearInterval(progressTicker);
      }
    }, 120);
  }

  // Rede de segurança: se o vídeo não terminar (ou falhar), o ecrã de
  // carga arranca na mesma.
  const introGuard = window.setTimeout(endIntro, INTRO_MAX_MS);

  function endIntro() {
    if (introEnded) return;
    introEnded = true;
    window.clearTimeout(introGuard);

    if (introVideo) {
      try {
        introVideo.pause();
      } catch (error) {
        /* ignorar */
      }
    }

    if (intro) {
      intro.classList.add('is-leaving');
      timers.push(
        window.setTimeout(() => {
          intro.classList.add('is-hidden');
        }, 500)
      );
    }

    startLoading();
  }

  function playIntro() {
    if (!intro || !introVideo) {
      window.clearTimeout(introGuard);
      startLoading();
      return;
    }

    let attempt;

    try {
      attempt = introVideo.play();
    } catch (error) {
      endIntro();
      return;
    }

    if (attempt && typeof attempt.catch === 'function') {
      attempt.catch(function () {
        // Autoplay com som bloqueado pelo navegador: tenta sem áudio.
        try {
          introVideo.muted = true;
        } catch (error) {
          /* ignorar */
        }

        let retry;
        try {
          retry = introVideo.play();
        } catch (error) {
          endIntro();
          return;
        }

        if (retry && typeof retry.catch === 'function') {
          retry.catch(function () {
            endIntro();
          });
        }
      });
    }
  }

  if (intro) {
    // Clique no vídeo salta a abertura e segue para o ecrã de carga.
    intro.addEventListener('click', endIntro);
  }

  if (introVideo) {
    introVideo.addEventListener('ended', endIntro);
    introVideo.addEventListener('error', endIntro);
  }

  if (skip) {
    skip.addEventListener('click', goToMenu);
  }

  // O vídeo do Kweha tem ~0,8 s de vazio no início e no fim de cada
  // volta (7 s no total). Saltamos esses trechos para a animação
  // ficar viva em loop até a tela terminar de carregar.
  const logoVideo = document.querySelector('.splash-video video');

  if (logoVideo) {
    logoVideo.addEventListener('timeupdate', function () {
      try {
        const time = logoVideo.currentTime;

        if (time >= 6.6 || time < 0.5) {
          logoVideo.currentTime = 0.55;
        }
      } catch (error) {
        /* vídeo ainda não pronto para procurar */
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Escape') {
      event.preventDefault();

      if (!introEnded) {
        endIntro();
        return;
      }

      goToMenu();
    }
  });

  function markSeen() {
    try {
      window.localStorage.setItem(SEEN_KEY, String(Date.now()));
    } catch (error) {
      /* armazenamento indisponível */
    }
  }

  function seenRecently() {
    try {
      const last = Number(window.localStorage.getItem(SEEN_KEY));
      return Number.isFinite(last) && last > 0 && Date.now() - last < SEEN_TTL_MS;
    } catch (error) {
      return false;
    }
  }

  if (seenRecently()) {
    // Já abriu o jogo há pouco: sem abertura nem espera de 7 s.
    markSeen();
    window.clearTimeout(introGuard);

    if (introVideo) {
      try {
        introVideo.pause();
      } catch (error) {
        /* ignorar */
      }
    }

    if (intro) intro.classList.add('is-hidden');
    window.setTimeout(goToMenu, 250);
  } else {
    markSeen();
    playIntro();
  }
})();
