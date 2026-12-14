/* ============================================================
   Kweha — Orientação horizontal automática
   Em telemóveis e tablets com ecrã tátil o ecrã passa a
   landscape sozinho, sem depender da rotação automática do
   dispositivo: primeiro tenta bloquear a orientação diretamente
   e, quando o navegador exige ecrã inteiro, entra em ecrã
   inteiro na primeira interação. Onde nada disto for possível
   (ex.: iOS), o CSS de rotação do main.css mantém o conteúdo
   na horizontal.
   ============================================================ */

'use strict';

(function () {
  if (!window.matchMedia || !window.screen) return;

  // Só em dispositivos com toque e ecrã não largo (telemóveis e
  // tablets): não afeta computadores nem tablets grandes.
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  if (!window.matchMedia('(max-width: 900px)').matches) return;

  let locked = false; // ecrã já em landscape
  let pending = false; // tentativa em curso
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
    if (locked) return;

    // Sem suporte ao bloqueio de orientação: o CSS de rotação do
    // main.css encarrega-se do modo horizontal.
    if (!orientationApi()) return;

    if (!isPortrait()) {
      locked = true;
      return;
    }

    if (pending) {
      // Só volta a tentar quando o pedido em curso veio do carregamento
      // da página (sem permissão para ecrã inteiro); os restantes eventos
      // da mesma interação não duplicam a tentativa.
      if (!allowFullscreen) rerun = true;
      return;
    }

    pending = true;

    // 1) Alguns navegadores permitem bloquear logo; tentamos primeiro.
    tryLock().then(function (ok) {
      if (ok) {
        finish();
        return;
      }

      // 2) Chrome/Android exige ecrã inteiro antes de bloquear —
      //    e o ecrã inteiro só é aceite com uma interação.
      if (!allowFullscreen) {
        finish();
        return;
      }

      const request = requestFullscreen();
      if (!request || typeof request.then !== 'function') {
        finish();
        return;
      }

      request
        .then(function () {
          tryLock().then(function (lockedOk) {
            if (!lockedOk) {
              // Bloqueio recusado: sai do ecrã inteiro para não deixar
              // o telemóvel preso em ecrã inteiro sem barra do navegador.
              exitFullscreen();
            }
            finish();
          });
        })
        .catch(function () {
          // Ecrã inteiro recusado (ex.: iOS): o CSS de rotação trata do resto.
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
    });
  }

  // Tentativa automática ao carregar: nos navegadores que não
  // exigem interação, o ecrã já nasce em horizontal.
  goLandscape(false);
})();
