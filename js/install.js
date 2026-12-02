/* ============================================================
   Kweha — Instalação da aplicação (PWA)
   Regista o service worker e trata do botão "Instalar app".
   ============================================================ */

(function () {
  'use strict';

  const DISMISS_KEY = 'kwehaInstallDismissed';
  const isStandalone = function () {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.navigator.standalone === true
    );
  };

  const isIos = function () {
    const ua = window.navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && 'ontouchend' in document);
  };

  let deferredPrompt = null;
  let installed = isStandalone();

  function t(key, fallback) {
    if (window.I18N) {
      const value = window.I18N.t(key);
      if (value && value !== key) return value;
    }
    return fallback || key;
  }

  function updateButtons() {
    document.querySelectorAll('[data-install-app]').forEach(function (button) {
      if (installed) {
        button.classList.add('is-installed');
        button.setAttribute('aria-disabled', 'true');
        const label = button.querySelector('[data-install-label]');
        if (label) label.textContent = t('install.installed', 'Instalado');
        button.title = t('install.installedNote', 'O Kweha já está instalado neste dispositivo.');
        return;
      }

      button.classList.remove('is-installed');
      button.removeAttribute('aria-disabled');
      const label = button.querySelector('[data-install-label]');
      if (label) label.textContent = t('install.button', 'Instalar app');
      button.title = t('install.buttonTitle', 'Instalar o Kweha neste dispositivo');
    });
  }

  function buildModal() {
    const existing = document.querySelector('.install-modal');
    if (existing) return existing;

    const overlay = document.createElement('div');
    overlay.className = 'install-modal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    const card = document.createElement('div');
    card.className = 'install-modal-card';

    const icon = document.createElement('img');
    icon.className = 'install-modal-icon';
    icon.src = '/assets/icons/icon-192.png';
    icon.alt = '';

    const title = document.createElement('h2');
    title.className = 'install-modal-title';

    const text = document.createElement('p');
    text.className = 'install-modal-text';

    const list = document.createElement('ol');
    list.className = 'install-modal-steps';

    const actions = document.createElement('div');
    actions.className = 'install-modal-actions';

    const tryBtn = document.createElement('button');
    tryBtn.type = 'button';
    tryBtn.className = 'btn btn-primary btn-block';
    tryBtn.textContent = t('install.tryNow', 'Instalar agora');

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-ghost btn-block';
    closeBtn.textContent = t('common.close', 'Fechar');

    actions.appendChild(tryBtn);
    actions.appendChild(closeBtn);
    card.appendChild(icon);
    card.appendChild(title);
    card.appendChild(text);
    card.appendChild(list);
    card.appendChild(actions);
    overlay.appendChild(card);

    const close = function () {
      overlay.remove();
      document.removeEventListener('keydown', onKeydown);
    };

    const onKeydown = function (event) {
      if (event.key === 'Escape') close();
    };

    closeBtn.addEventListener('click', close);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) close();
    });
    tryBtn.addEventListener('click', async function () {
      const shown = await promptInstall();
      if (shown) close();
    });

    document.addEventListener('keydown', onKeydown);
    document.body.appendChild(overlay);
    window.setTimeout(function () {
      closeBtn.focus({ preventScroll: true });
    }, 40);

    return overlay;
  }

  function showInstructions() {
    const overlay = buildModal();
    const title = overlay.querySelector('.install-modal-title');
    const text = overlay.querySelector('.install-modal-text');
    const list = overlay.querySelector('.install-modal-steps');
    const tryBtn = overlay.querySelector('.install-modal-actions .btn-primary');

    list.textContent = '';
    if (tryBtn) tryBtn.classList.toggle('hidden', !deferredPrompt || installed);

    if (installed) {
      title.textContent = t('install.installedTitle', 'Kweha já instalado');
      text.textContent = t('install.installedNote', 'O Kweha já está instalado neste dispositivo.');
      return;
    }

    if (isIos()) {
      title.textContent = t('install.iosTitle', 'Instalar no iPhone ou iPad');
      text.textContent = t('install.iosText', 'Usa o Safari para adicionar o Kweha ao ecrã principal.');
      [
        t('install.iosStep1', 'Toca no botão Partilhar (o quadrado com uma seta).'),
        t('install.iosStep2', 'Escolhe "Adicionar ao ecrã principal".'),
        t('install.iosStep3', 'Confirma em "Adicionar".')
      ].forEach(function (step) {
        const item = document.createElement('li');
        item.textContent = step;
        list.appendChild(item);
      });
      return;
    }

    title.textContent = t('install.helpTitle', 'Instalar o Kweha');
    text.textContent = t(
      'install.helpText',
      'O teu navegador não mostrou o pedido automático. Podes instalar pelo menu do navegador.'
    );
    [
      t('install.helpStep1', 'Abre o menu do navegador (⋮ ou ≡).'),
      t('install.helpStep2', 'Escolhe "Instalar aplicação" ou "Adicionar ao ecrã principal".'),
      t('install.helpStep3', 'Confirma. O Kweha passa a abrir numa janela própria, sem escrever o endereço.')
    ].forEach(function (step) {
      const item = document.createElement('li');
      item.textContent = step;
      list.appendChild(item);
    });
  }

  async function promptInstall() {
    if (installed) {
      showInstructions();
      return false;
    }

    if (!deferredPrompt) {
      showInstructions();
      return false;
    }

    const promptEvent = deferredPrompt;
    deferredPrompt = null;

    try {
      promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') {
        installed = true;
        updateButtons();
        return true;
      }
    } catch (error) {
      showInstructions();
    }

    updateButtons();
    return false;
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!window.isSecureContext && window.location.hostname !== 'localhost') return;

    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {
        /* a instalação continua disponível mesmo sem cache offline */
      });
    });
  }

  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    deferredPrompt = event;
    installed = false;
    updateButtons();
    document.documentElement.classList.add('can-install-app');
    window.dispatchEvent(new CustomEvent('kweha:installavailable'));
  });

  window.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    installed = true;
    updateButtons();
    document.documentElement.classList.remove('can-install-app');
    try {
      window.localStorage.removeItem(DISMISS_KEY);
    } catch (error) {
      /* armazenamento indisponível */
    }
    window.dispatchEvent(new CustomEvent('kweha:installed'));
  });

  window.addEventListener('kweha:languagechange', updateButtons);

  function bind() {
    document.querySelectorAll('[data-install-app]').forEach(function (button) {
      if (button.dataset.installBound === '1') return;
      button.dataset.installBound = '1';
      button.addEventListener('click', function () {
        if (button.getAttribute('aria-disabled') === 'true') {
          showInstructions();
          return;
        }
        promptInstall();
      });
    });

    updateButtons();
  }

  registerServiceWorker();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }

  window.KWEHA_INSTALL = {
    canInstall: function () {
      return Boolean(deferredPrompt) && !installed;
    },
    isInstalled: function () {
      return installed;
    },
    prompt: promptInstall,
    showInstructions: showInstructions
  };
})();
