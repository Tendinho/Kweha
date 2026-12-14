/* ============================================================
   Kweha — Janela de confirmação
   Usa as mesmas classes das janelas do jogo (.game-modal) para
   substituir o confirm() nativo do navegador, que não combina com
   o aspeto do Kweha.
   ============================================================ */

'use strict';

(function () {
  function tr(key, params) {
    return window.I18N ? window.I18N.t(key, params) : key;
  }

  /**
   * Mostra uma janela de confirmação no estilo do jogo.
   * Devolve uma Promise que resolve em true (confirmar) ou false
   * (cancelar, clique fora ou tecla Escape).
   */
  function ask(options) {
    const settings = options || {};
    const title = settings.title || '';
    const message = settings.message || '';
    const confirmLabel = settings.confirmLabel || tr('common.continue');
    const cancelLabel = settings.cancelLabel || tr('common.cancel');
    const confirmClass = settings.confirmClass || 'btn-primary';

    const overlay = document.createElement('div');
    overlay.className = 'game-modal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', title);

    const card = document.createElement('div');
    card.className = 'game-modal-card';

    const heading = document.createElement('h2');
    heading.className = 'game-modal-title';
    heading.textContent = title;

    const subtitle = document.createElement('p');
    subtitle.className = 'game-modal-subtitle';
    subtitle.textContent = message;

    const actions = document.createElement('div');
    actions.className = 'confirm-modal-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-ghost';
    cancelBtn.textContent = cancelLabel;

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'btn ' + confirmClass;
    confirmBtn.textContent = confirmLabel;

    actions.appendChild(cancelBtn);
    actions.appendChild(confirmBtn);
    card.appendChild(heading);
    card.appendChild(subtitle);
    card.appendChild(actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    return new Promise(function (resolve) {
      let settled = false;

      function finish(value) {
        if (settled) return;
        settled = true;

        overlay.remove();
        document.removeEventListener('keydown', onKeydown);
        resolve(value);
      }

      function onKeydown(event) {
        if (event.key === 'Escape') {
          event.preventDefault();
          finish(false);
        }
      }

      cancelBtn.addEventListener('click', function () {
        finish(false);
      });

      confirmBtn.addEventListener('click', function () {
        finish(true);
      });

      overlay.addEventListener('click', function (event) {
        if (event.target === overlay) finish(false);
      });

      document.addEventListener('keydown', onKeydown);

      window.setTimeout(function () {
        cancelBtn.focus();
      }, 30);
    });
  }

  window.STOP_CONFIRM = { ask: ask };
})();
