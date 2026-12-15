/* ============================================================
   Kweha — Definições
   ============================================================ */

document.addEventListener('DOMContentLoaded', function () {
  const soundToggle = document.getElementById('sound-toggle');
  const volumeSlider = document.getElementById('volume-slider');
  const volumeDown = document.getElementById('volume-down');
  const volumeUp = document.getElementById('volume-up');
  const volumeValue = document.getElementById('volume-value');
  const languageOptions = Array.from(document.querySelectorAll('.language-option[data-lang]'));
  const themeOptions = Array.from(document.querySelectorAll('.theme-option-btn'));
  const durationOptions = Array.from(document.querySelectorAll('.duration-option'));
  const TIME_OPTIONS = [120, 180, 240, 300];
  const themeManager = window.KwehaTheme;
  const backBtn = document.getElementById('back-to-main');

  const manager = window.SoundManager;
  const i18n = window.I18N;
  const initialLanguage = i18n ? i18n.getLanguage() : 'en';
  let settings = manager
    ? manager.getSettings()
    : { volume: 0.5, soundEnabled: true, language: initialLanguage };

  const initialVolume = Number(settings.volume);
  soundToggle.checked = Boolean(settings.soundEnabled);
  setVolumeValue(Number.isFinite(initialVolume) ? initialVolume : 0.5, false);
  applyLanguage(i18n ? initialLanguage : settings.language || 'en');
  applyTheme(themeManager ? themeManager.getChoice() : 'auto');
  applyDuration(readDuration());

  soundToggle.addEventListener('change', function () {
    save({ soundEnabled: soundToggle.checked });
  });

  volumeSlider.addEventListener('input', function () {
    setVolumeValue(parseFloat(volumeSlider.value), true);
  });

  volumeDown.addEventListener('click', function () {
    const next = Math.max(0, Math.round((Number(volumeSlider.value) - 0.1) * 10) / 10);
    setVolumeValue(next, true);
  });

  volumeUp.addEventListener('click', function () {
    const next = Math.min(1, Math.round((Number(volumeSlider.value) + 0.1) * 10) / 10);
    setVolumeValue(next, true);
  });

  languageOptions.forEach((option) => {
    option.addEventListener('click', function () {
      const language = option.dataset.lang;
      applyLanguage(language);

      if (i18n) {
        i18n.setLanguage(language);
      }

      save({ language });
      if (manager) manager.play('button');
    });
  });

  themeOptions.forEach((option) => {
    option.addEventListener('click', function () {
      const choice = option.dataset.themeChoice;
      applyTheme(choice);

      if (themeManager) {
        themeManager.setChoice(choice);
      } else if (manager) {
        manager.play('button');
      }
    });
  });

  durationOptions.forEach((option) => {
    option.addEventListener('click', function () {
      const seconds = Number(option.dataset.duration);
      if (!TIME_OPTIONS.includes(seconds)) return;

      try {
        localStorage.setItem('roundTime', String(seconds));
      } catch (error) {
        /* armazenamento indisponível */
      }

      applyDuration(seconds);
      if (manager) manager.play('button');
    });
  });

  window.addEventListener('stop:themechange', function (event) {
    const choice = event.detail ? event.detail.choice : null;
    applyTheme(choice || (themeManager ? themeManager.getChoice() : 'auto'));
  });

  backBtn.addEventListener('click', function () {
    if (manager) manager.play('button');
    window.location.href = '/menu';
  });

  /* ---------- Janelas informativas: Termos, EULA, Privacidade,
     Sobre e Acessibilidade ---------- */

  const infoModals = [
    { open: 'open-terms-btn', modal: 'terms-modal', close: 'terms-close' },
    { open: 'open-eula-btn', modal: 'eula-modal', close: 'eula-close' },
    { open: 'open-privacy-btn', modal: 'privacy-modal', close: 'privacy-close' },
    { open: 'open-about-btn', modal: 'about-modal', close: 'about-close' },
    { open: 'open-a11y-btn', modal: 'a11y-modal', close: 'a11y-close' }
  ].map(function (entry) {
    return {
      opener: document.getElementById(entry.open),
      modal: document.getElementById(entry.modal),
      closer: document.getElementById(entry.close)
    };
  });

  let lastOpener = null;

  function getOpenInfoModal() {
    return infoModals.find(function (entry) {
      return entry.modal && !entry.modal.classList.contains('hidden');
    });
  }

  function openInfoModal(entry) {
    if (!entry.modal) return;
    lastOpener = entry.opener || document.activeElement;
    entry.modal.classList.remove('hidden');
    const firstButton = entry.modal.querySelector('.btn');
    if (firstButton) firstButton.focus({ preventScroll: true });
  }

  function closeInfoModal(entry) {
    if (!entry || !entry.modal || entry.modal.classList.contains('hidden')) return;
    entry.modal.classList.add('hidden');

    /* Devolve o foco ao botão que abriu a janela. */
    if (lastOpener && typeof lastOpener.focus === 'function') {
      lastOpener.focus({ preventScroll: true });
    }
    lastOpener = null;
  }

  infoModals.forEach(function (entry) {
    if (entry.opener && entry.modal) {
      entry.opener.addEventListener('click', function () {
        if (manager) manager.play('button');
        openInfoModal(entry);
      });
    }

    if (entry.closer && entry.modal) {
      entry.closer.addEventListener('click', function () {
        if (manager) manager.play('button');
        closeInfoModal(entry);
      });
    }

    if (entry.modal) {
      entry.modal.addEventListener('click', function (event) {
        if (event.target === entry.modal) closeInfoModal(entry);
      });
    }
  });

  document.addEventListener('keydown', function (event) {
    const openEntry = getOpenInfoModal();
    if (!openEntry) return;

    if (event.key === 'Escape') {
      closeInfoModal(openEntry);
      return;
    }

    if (event.key !== 'Tab') return;

    /* Navegação por teclado: o foco fica dentro da janela aberta. */
    const focusables = Array.from(
      openEntry.modal.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      )
    ).filter(function (element) {
      return !element.disabled && element.offsetParent !== null;
    });

    if (!focusables.length) return;

    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  function setVolumeValue(value, notify) {
    const volume = Math.max(0, Math.min(1, value));
    volumeSlider.value = volume;
    volumeSlider.style.setProperty('--value', Math.round(volume * 100) + '%');
    volumeValue.textContent = Math.round(volume * 100) + '%';

    save({ volume });

    if (notify && manager) {
      manager.play('button');
    }
  }

  function applyLanguage(language) {
    languageOptions.forEach((option) => {
      const isSelected = option.dataset.lang === language;
      option.classList.toggle('selected', isSelected);
      option.setAttribute('aria-pressed', String(isSelected));
    });
  }

  function applyTheme(choice) {
    themeOptions.forEach((option) => {
      const isSelected = option.dataset.themeChoice === choice;
      option.classList.toggle('selected', isSelected);
      option.setAttribute('aria-pressed', String(isSelected));
    });
  }

  function readDuration() {
    const stored = Number(localStorage.getItem('roundTime'));
    return TIME_OPTIONS.includes(stored) ? stored : 120;
  }

  function applyDuration(seconds) {
    durationOptions.forEach((option) => {
      const isSelected = Number(option.dataset.duration) === Number(seconds);
      option.classList.toggle('selected', isSelected);
      option.setAttribute('aria-pressed', String(isSelected));
    });
  }

  function save(patch) {
    settings = { ...settings, ...patch };
    if (manager) {
      settings = manager.setSettings(patch);
    }
  }
});
