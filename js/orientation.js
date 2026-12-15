/* ============================================================
   Kweha — Orientação horizontal automática
   Em telemóveis e tablets com ecrã tátil o ecrã passa a
   landscape e a ecrã inteiro o mais cedo possível: tenta já à
   carga (funciona em apps instaladas), volta a tentar em cada
   regresso ao primeiro plano e, quando o navegador exige um
   gesto, qualquer toque na página completa o resto — sem
   depender de toques em botões específicos. Onde nada disto for
   possível (ex.: iOS), o CSS de rotação do main.css mantém o
   conteúdo na horizontal.

   Deteta também o ecrã "desatualizado" que fica depois de uma
   mudança de página a sair do ecrã inteiro (o layout continua
   apaisado enquanto o ecrã já está em retrato e aparece uma
   zona preta): nesse caso ativa a classe
   kweha-viewport-stale, que o main.css usa para rodar o
   conteúdo com as dimensões reais do ecrã. A sincronização é
   repetida várias vezes após cada mudança para apanhar o
   layout que só assenta passado um instante.
   ============================================================ */

'use strict';

(function () {
  if (!window.matchMedia || !window.screen) return;

  // Só em dispositivos com toque e ecrã não largo (telemóveis e
  // tablets pequenos): não afeta computadores nem tablets grandes.
  // O critério usa as dimensões reais do ecrã, não as do layout,
  // porque o layout pode estar apaisado (desfasado) e passar dos
  // 900px em telemóveis grandes.
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  const screenWidth = window.screen.width || 0;
  const screenHeight = window.screen.height || 0;
  if (screenWidth && screenHeight) {
    if (Math.min(screenWidth, screenHeight) > 900) return;
  } else if (!window.matchMedia('(max-width: 900px)').matches) {
    return;
  }

  let locked = false; // ecrã já em landscape
  let pending = false; // tentativa em curso
  let pendingGesture = false; // tentativa em curso veio de interação
  let rerun = false; // pedido feito durante uma tentativa em curso

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function exitFullscreen() {
    try {
      if (document.exitFullscreen) {
        const result = document.exitFullscreen();
        if (result && typeof result.catch === 'function') result.catch(function () {});
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      }
    } catch (error) {
      /* ignorar */
    }
  }

  function requestFullscreen() {
    const element = document.documentElement;
    const request = element.requestFullscreen || element.webkitRequestFullscreen;
    if (!request) return null;

    try {
      return request.call(element);
    } catch (error) {
      return null;
    }
  }

  function orientationApi() {
    const orientation = window.screen.orientation;
    return orientation && typeof orientation.lock === 'function'
      ? orientation
      : null;
  }

  function isPortrait() {
    return window.matchMedia('(orientation: portrait)').matches;
  }

  /* --------------------------------------------------------
     Ecrã "desatualizado" após mudar de página
     Quando a página muda enquanto o ecrã sai do ecrã inteiro,
     o navegador pode deixar o layout preso nas dimensões
     antigas (apaisado) enquanto o ecrã já voltou a retrato: o
     conteúdo deixa de rodar e fica uma zona preta até ao
     primeiro toque. O main.css trata disso com a classe
     kweha-viewport-stale, que é aqui aplicada quando o layout
     e o ecrã real estão desfasados.
     -------------------------------------------------------- */

  function displayOrientationPortrait() {
    // Orientação REAL do ecrã, independente do layout da página.
    // Prefere window.orientation (iOS e navegadores antigos);
    // falhando, usa o API padrão.
    if (typeof window.orientation === 'number') {
      // 0/180 = retrato.
      return Math.abs(window.orientation % 180) === 0;
    }
    const orientation = window.screen.orientation;
    if (orientation && orientation.type) {
      return orientation.type.indexOf('portrait') === 0;
    }
    return null;
  }

  function syncViewportState() {
    const root = document.documentElement;
    const displayPortrait = displayOrientationPortrait();
    if (displayPortrait === null) return;

    const layoutLandscape = window.innerWidth > window.innerHeight;
    const stale = displayPortrait && layoutLandscape;

    root.classList.toggle('kweha-viewport-stale', stale);

    if (stale) {
      const screenW = window.screen.width;
      const screenH = window.screen.height;
      // Só usa as dimensões do ecrã se estiverem em retrato
      // (em Android trocam com a rotação); caso contrário o CSS
      // usa a alternativa calculada a partir do layout.
      if (screenW && screenH && screenW < screenH) {
        root.style.setProperty('--kweha-screen-w', screenW + 'px');
        root.style.setProperty('--kweha-screen-h', screenH + 'px');
        return;
      }
    }

    root.style.removeProperty('--kweha-screen-w');
    root.style.removeProperty('--kweha-screen-h');
  }

  function tryLock() {
    const api = orientationApi();
    if (!api) return Promise.resolve(false);

    try {
      const lock = api.lock('landscape');
      if (lock && typeof lock.then === 'function') {
        return lock.then(
          function () {
            locked = true;
            return true;
          },
          function () {
            return false;
          }
        );
      }
    } catch (error) {
      /* bloqueio recusado */
    }

    return Promise.resolve(false);
  }

  function finish() {
    pending = false;

    if (rerun) {
      rerun = false;
      // O pedido surgiu de uma interação: ecrã inteiro permitido.
      goLandscape(true);
    }
  }

  function goLandscape(allowFullscreen) {
    // Sem suporte ao bloqueio de orientação: o CSS de rotação do
    // main.css encarrega-se do modo horizontal.
    if (!orientationApi()) return;

    // Estado ideal: na horizontal E em ecrã inteiro — é só aí que
    // a barra do navegador desaparece e o ecrã fica completo. Se
    // só falta o ecrã inteiro (ex.: bloqueio feito sem ecrã
    // inteiro, ou ecrã inteiro perdido ao mudar de página), a
    // interação seguinte volta a pedi-lo.
    if (locked && fullscreenElement()) return;

    if (pending) {
      // Se o pedido em curso NÃO veio de uma interação (ex.: tentativa
      // automática à carga), um toque durante a tentativa tem de ser
      // reprocessado depois — sem isto, o primeiro toque seria engolido.
      // Eventos da mesma interação de uma tentativa já com gesto não
      // duplicam a tentativa.
      if (!allowFullscreen || !pendingGesture) rerun = true;
      return;
    }

    pending = true;
    pendingGesture = allowFullscreen;

    // 1) Sem interação (carga da página): tenta apenas o bloqueio —
    //    alguns contextos (ex.: app instalada) aceitam-no sem
    //    ecrã inteiro.
    if (!allowFullscreen) {
      tryLock().then(function (ok) {
        if (ok) locked = true;
        finish();
      });
      return;
    }

    // 2) Com interação: primeiro o ecrã inteiro (esconde a barra
    //    e permite bloquear em Chrome/Android), depois o bloqueio.
    const request = requestFullscreen();
    if (!request || typeof request.then !== 'function') {
      tryLock().then(function (ok) {
        if (ok) locked = true;
        finish();
      });
      return;
    }

    request
      .then(function () {
        tryLock().then(function (lockedOk) {
          if (lockedOk) {
            locked = true;
          } else if (isPortrait()) {
            // Bloqueio recusado com o ecrã ainda em retrato: sai do
            // ecrã inteiro para não deixar o telemóvel preso sem barra
            // do navegador.
            exitFullscreen();
          }
          finish();
        });
      })
      .catch(function () {
        // Ecrã inteiro recusado (ex.: iOS): tenta só o bloqueio e,
        // falhando, fica o CSS de rotação a tratar do modo horizontal.
        tryLock().then(function (ok) {
          if (ok) locked = true;
          finish();
        });
      });
  }

  // Ao sair do ecrã inteiro volta a permitir nova tentativa.
  function allowRetry() {
    if (fullscreenElement()) return;
    locked = false;
    pending = false;
  }

  document.addEventListener('fullscreenchange', allowRetry);
  document.addEventListener('webkitfullscreenchange', allowRetry);

  /* --------------------------------------------------------
     Sincronização repetida do ecrã
     Depois de uma mudança (rotação, mudança de página, app a
     voltar ao primeiro plano) o navegador só assenta o layout
     passado um instante: reaprecia várias vezes para matar o
     ecrã "desatualizado" entre vertical e horizontal sem
     depender de toques.
     -------------------------------------------------------- */
  let syncTimer = null;

  function scheduleViewportSync() {
    syncViewportState();

    if (syncTimer) clearTimeout(syncTimer);
    let retries = 6;

    const step = function () {
      syncViewportState();
      retries -= 1;
      if (retries > 0) {
        syncTimer = setTimeout(step, 200);
      } else {
        syncTimer = null;
      }
    };

    syncTimer = setTimeout(step, 200);
  }

  document.addEventListener('fullscreenchange', scheduleViewportSync);
  document.addEventListener('webkitfullscreenchange', scheduleViewportSync);
  window.addEventListener('resize', scheduleViewportSync);
  window.addEventListener('pageshow', scheduleViewportSync);
  window.addEventListener('orientationchange', scheduleViewportSync);

  if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
    window.visualViewport.addEventListener('resize', scheduleViewportSync);
  }

  // Quando a app volta ao primeiro plano (trocar de app, ecrã de
  // bloqueio, segundo plano) tenta de novo e volta a sincronizar —
  // sem exigir nenhum toque.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    goLandscape(true);
    scheduleViewportSync();
  });

  // Qualquer primeira interação (toque, rato ou tecla) rota o ecrã.
  ['pointerdown', 'touchend', 'keydown', 'click'].forEach(function (type) {
    document.addEventListener(
      type,
      function () {
        goLandscape(true);
      },
      true
    );
  });

  // Se o ecrã voltar a retrato (ex.: rotação manual do telemóvel),
  // volta a bloquear em landscape na interação seguinte.
  const screenOrientation = window.screen.orientation;
  if (screenOrientation && typeof screenOrientation.addEventListener === 'function') {
    screenOrientation.addEventListener('change', function () {
      if (/portrait/.test(screenOrientation.type || '')) locked = false;
      scheduleViewportSync();
    });
  }

  // Corrige um possível ecrã desatualizado já à carga e tenta entrar
  // em ecrã inteiro/logo de seguida: nos contextos que não exigem
  // interação (ex.: app instalada) o ecrã já nasce completo e na
  // horizontal; nos restantes, a primeira interação completa o resto.
  scheduleViewportSync();
  goLandscape(true);
})();
