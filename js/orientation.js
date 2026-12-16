/* ============================================================
   Kweha — Vertical no telemóvel (sem ecrã inteiro)

   Na versão mobile o jogo fica na VERTICAL e não na horizontal.

   Este script nunca pede ecrã inteiro. Faz duas coisas, e só
   quando o ecrã do telemóvel está na horizontal:

   1. Tenta bloquear a orientação na vertical com
      screen.orientation.lock('portrait') — funciona nos
      contextos em que a plataforma o permite (ex.: app
      instalada); onde não permite, a promessa é rejeitada e
      o erro é ignorado.
   2. Enquanto o ecrã continua na horizontal, cobre a página
      com um aviso a pedir para girar o telemóvel: assim o
      jogo nunca aparece na horizontal.

   Em vertical não se mexe em nada: se a rotação automática
   do aparelho estiver desligada e o ecrã não rodar, este
   script fica quieto (a web não consegue ler o estado da
   rotação automática, por isso só se intervém quando o ecrã
   aparece na horizontal).

   Só corre em dispositivos com toque e ecrã não largo:
   computadores e tablets grandes não são afetados.
   ============================================================ */

'use strict';

(function () {
  if (!window.matchMedia || !window.screen) return;

  // Só em dispositivos com toque e ecrã não largo (telemóveis e
  // tablets pequenos): não afeta computadores nem tablets grandes.
  // Alguns navegadores/WebView reportam o ecrã em pixels FÍSICOS
  // (min > 900 mesmo em telemóveis): nesse caso o layout (sempre
  // em pixels CSS) decide — só ignora quando AMBAS as medidas
  // dizem que é um ecrã largo.
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  const screenWidth = window.screen.width || 0;
  const screenHeight = window.screen.height || 0;
  const screenMin = screenWidth && screenHeight ? Math.min(screenWidth, screenHeight) : 0;
  const layoutMin = Math.min(window.innerWidth || 0, window.innerHeight || 0);

  if (screenMin > 900 && layoutMin > 900) return;
  if (!screenMin && !layoutMin) return;
  if (!screenMin && !window.matchMedia('(max-width: 900px)').matches) return;

  const OVERLAY_ID = 'kweha-portrait-lock';
  const landscapeQuery = window.matchMedia('(orientation: landscape)');

  function ignore() {
    /* bloqueio recusado neste contexto */
  }

  // Bloqueio na vertical. Sem ecrã inteiro a maioria dos
  // navegadores recusa (o erro é ignorado); onde é aceite, o
  // ecrã nunca chega a rodar e o aviso nem chega a aparecer.
  function lockPortrait() {
    const orientation = window.screen.orientation;
    if (!orientation || typeof orientation.lock !== 'function') return;

    try {
      const request = orientation.lock('portrait');
      if (request && typeof request.then === 'function') request.then(ignore, ignore);
    } catch (error) {
      /* bloqueio não suportado neste contexto */
    }
  }

  function buildOverlay() {
    const overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.hidden = true;
    overlay.setAttribute('role', 'status');
    overlay.innerHTML =
      '<div class="kweha-portrait-card">' +
      '<svg class="kweha-portrait-icon" viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="24" y="6" width="16" height="32" rx="4"></rect>' +
      '<path d="M14 44a18 18 0 0 0 36 0"></path>' +
      '<path d="M45 49l5-5 5 5"></path>' +
      '</svg>' +
      '<p class="kweha-portrait-title" data-i18n="orientation.title">O Kweha joga-se na vertical</p>' +
      '<p class="kweha-portrait-hint" data-i18n="orientation.hint">Vira o telemóvel para a vertical para continuares a jogar.</p>' +
      '</div>';

    document.body.appendChild(overlay);

    // O i18n.js carrega logo a seguir e traduz o que já está no
    // DOM; se o aviso for criado depois disso, traduz-se aqui.
    if (window.I18N && typeof window.I18N.apply === 'function') window.I18N.apply(overlay);

    return overlay;
  }

  function overlay() {
    return document.getElementById(OVERLAY_ID) || buildOverlay();
  }

  function sync() {
    // Espera pelo corpo da página: o aviso é construído no
    // primeiro sincronismo em que já existe DOM para o pôr.
    if (!document.body) return;

    // Bloqueio na vertical, repetido porque alguns contextos
    // perdem o bloqueio entre páginas e regressos ao
    // primeiro plano.
    lockPortrait();

    // Enquanto o ecrã continua na horizontal — o bloqueio nem
    // sempre é permitido — o aviso cobre o jogo para que este
    // nunca apareça na horizontal.
    overlay().hidden = !landscapeQuery.matches;
  }

  if (typeof landscapeQuery.addEventListener === 'function') {
    landscapeQuery.addEventListener('change', sync);
  } else if (typeof landscapeQuery.addListener === 'function') {
    landscapeQuery.addListener(sync);
  }

  // Página reexibida da cache e regresso ao primeiro plano:
  // volta a garantir o bloqueio.
  window.addEventListener('pageshow', sync);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    sync();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', sync);
  }

  sync();
})();
