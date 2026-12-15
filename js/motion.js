/* ============================================================
   Kweha — Efeitos de movimento (noção de origem e metamorforse)
   - Regista onde o utilizador toca para os botões crescerem
     desse ponto (--ox/--oy).
   - Quando uma janela abre, faz nascer do botão que a abriu
     (--morph-x/--morph-y + classe is-morph, ver css/motion.css).
   ============================================================ */

'use strict';

(function () {
  var reduceMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var lastPoint = {
    x: window.innerWidth / 2,
    y: window.innerHeight / 2
  };

  var INTERACTIVE =
    'button, a, .settings-option, .btn, .game-mode-btn, .action-btn, .category-item';

  var MODAL_SELECTOR = '.game-modal, .account-modal, .install-modal';

  function setOrigin(target, x, y) {
    var rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    target.style.setProperty(
      '--ox',
      (((x - rect.left) / rect.width) * 100).toFixed(1) + '%'
    );
    target.style.setProperty(
      '--oy',
      (((y - rect.top) / rect.height) * 100).toFixed(1) + '%'
    );
  }

  function trackPointer(event) {
    var target = event.target;
    if (!target || typeof target.closest !== 'function') return;

    var element = target.closest(INTERACTIVE);
    if (!element) return;

    lastPoint = { x: event.clientX, y: event.clientY };
    setOrigin(element, event.clientX, event.clientY);
  }

  document.addEventListener('pointerdown', trackPointer, true);
  document.addEventListener('pointerover', trackPointer, true);

  function morph(root) {
    if (reduceMotion || !root || typeof root.querySelector !== 'function') return;

    var card = root.querySelector(
      '.game-modal-card, .account-card, .install-modal-card'
    );
    if (!card) return;

    var rect = card.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    var x = ((lastPoint.x - rect.left) / rect.width) * 100;
    var y = ((lastPoint.y - rect.top) / rect.height) * 100;

    card.style.setProperty(
      '--morph-x',
      Math.max(0, Math.min(100, x)).toFixed(1) + '%'
    );
    card.style.setProperty(
      '--morph-y',
      Math.max(0, Math.min(100, y)).toFixed(1) + '%'
    );

    card.classList.remove('is-morph');
    void card.offsetWidth; /* reinicia a animação */
    card.classList.add('is-morph');
  }

  function findModal(node) {
    if (!node || node.nodeType !== 1) return null;
    if (node.matches && node.matches(MODAL_SELECTOR)) return node;
    if (node.querySelector) return node.querySelector(MODAL_SELECTOR);
    return null;
  }

  /* Janelas já existentes no HTML que são mostradas com animação
     (Termos, EULA, Privacidade, Sobre, Acessibilidade…). */
  document.addEventListener(
    'animationstart',
    function (event) {
      var target = event.target;
      if (
        target &&
        target.nodeType === 1 &&
        target.matches &&
        target.matches(MODAL_SELECTOR)
      ) {
        morph(target);
      }
    },
    true
  );

  /* Janelas criadas em tempo real (confirmação, conta, instalar…). */
  if (window.MutationObserver && document.body) {
    new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i += 1) {
        var nodes = mutations[i].addedNodes;

        for (var j = 0; j < nodes.length; j += 1) {
          var modal = findModal(nodes[j]);
          if (modal) morph(modal);
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }
})();
