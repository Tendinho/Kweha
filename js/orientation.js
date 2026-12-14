/* ============================================================
   Kweha — Orientação horizontal no telemóvel
   Quando o telemóvel está em retrato, tenta entrar em ecrã
   inteiro e bloquear a orientação em landscape (suportado por
   navegadores Android). Onde não for possível, o CSS de rotação
   do main.css mantém o conteúdo em modo horizontal.
   ============================================================ */

'use strict';

(function () {
  if (!window.matchMedia || !window.screen) return;

  // Só em telemóveis (com toque e ecrã estreito): não afeta
  // computadores nem tablets em retrato largo.
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  if (!window.matchMedia('(max-width: 600px)').matches) return;

  let attempted = false;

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

  function lockLandscape() {
    if (attempted) return;
    if (fullscreenElement()) return;
    if (!window.matchMedia('(orientation: portrait)').matches) return;

    const orientation = window.screen.orientation;
    if (!orientation || typeof orientation.lock !== 'function') return;

    const request = requestFullscreen();
    if (!request || typeof request.then !== 'function') return;

    attempted = true;

    request
      .then(function () {
        let lock;
        try {
          lock = orientation.lock('landscape');
        } catch (error) {
          exitFullscreen();
          return;
        }

        if (!lock || typeof lock.then !== 'function') {
          exitFullscreen();
          return;
        }

        lock.catch(function () {
          // Bloqueio não suportado: sai do ecrã inteiro para não
          // deixar o telemóvel preso em retrato sem barra do navegador.
          exitFullscreen();
          attempted = false;
        });
      })
      .catch(function () {
        // Ecrã inteiro recusado (ex.: iOS): o CSS de rotação trata do resto.
        attempted = false;
      });
  }

  // Ao sair do ecrã inteiro volta a permitir nova tentativa.
  document.addEventListener('fullscreenchange', function () {
    if (!fullscreenElement()) attempted = false;
  });
  document.addEventListener('webkitfullscreenchange', function () {
    if (!fullscreenElement()) attempted = false;
  });

  document.addEventListener('click', lockLandscape, true);
})();
