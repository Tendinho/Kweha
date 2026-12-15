/* ============================================================
   Kweha — Ecrã inteiro automático (sem forçar orientação)
   O jogo mantém-se na VERTICAL por omissão e só fica na
   horizontal quando o jogador ativa a rotação automática do
   aparelho e o roda — decisão do sistema, nunca forçada por
   aqui (nada de bloquear orientation nem de rodar o conteúdo
   em CSS).

   Este script limita-se a pedir o ecrã inteiro (esconde a barra
   do navegador) o mais cedo possível:
   - tenta já à carga (funciona em apps instaladas e em
     navegadores que não exigem gesto);
   - volta a tentar em cada regresso ao primeiro plano;
   - quando o navegador exige um gesto (Chrome/Android), o
     primeiro toque em qualquer zona da página completa o resto.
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

  let pending = false; // tentativa em curso
  let pendingGesture = false; // tentativa em curso veio de interação
  let rerun = false; // pedido feito durante uma tentativa em curso

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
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

  function finish() {
    pending = false;
    pendingGesture = false;

    if (rerun) {
      rerun = false;
      // O pedido surgiu de uma interação: ecrã inteiro permitido.
      goFullscreen(true);
    }
  }

  // Tenta ecrã inteiro. `fromGesture` marca as chamadas
  // originadas numa interação do utilizador — o único contexto
  // em que os navegadores aceitam ecrã inteiro sem app instalada.
  // Fora de um gesto a tentativa faz-se na mesma (custa nada e
  // nalguns navegadores é aceite); se for recusada, a página
  // fica simplesmente na vertical, como sempre.
  function goFullscreen(fromGesture) {
    if (fullscreenElement()) return;

    if (pending) {
      // Um toque durante uma tentativa AUTOMÁTICA (à carga, ao
      // voltar ao primeiro plano) tem de ser reprocessado quando
      // ela terminar — senão o primeiro toque seria engolido.
      // Eventos da mesma interação de uma tentativa já com gesto
      // não duplicam a tentativa.
      if (fromGesture && !pendingGesture) rerun = true;
      return;
    }

    const request = requestFullscreen();
    if (!request || typeof request.then !== 'function') return;

    pending = true;
    pendingGesture = Boolean(fromGesture);

    request.then(finish, finish);
  }

  // Ao sair do ecrã inteiro volta a permitir nova tentativa.
  function allowRetry() {
    if (fullscreenElement()) return;
    pending = false;
    pendingGesture = false;
  }

  document.addEventListener('fullscreenchange', allowRetry);
  document.addEventListener('webkitfullscreenchange', allowRetry);

  // Página reexibida (regresso da cache): tenta outra vez, sem toque.
  window.addEventListener('pageshow', function () {
    goFullscreen(false);
  });

  // Quando a app volta ao primeiro plano (trocar de app, ecrã de
  // bloqueio, segundo plano) tenta de novo — sem exigir toque.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    goFullscreen(false);
  });

  // Qualquer primeira interação (toque, rato ou tecla) completa o
  // ecrã inteiro — é o gesto que os navegadores exigem.
  ['pointerdown', 'touchend', 'keydown', 'click'].forEach(function (type) {
    document.addEventListener(
      type,
      function () {
        goFullscreen(true);
      },
      true
    );
  });

  // Tenta já à carga: nos contextos que não exigem gesto (ex.:
  // app instalada) o ecrã já nasce completo; nos restantes, a
  // primeira interação completa o resto.
  goFullscreen(false);
})();
