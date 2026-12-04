/* ============================================================
   Kweha — Gestão de temas (claro, noturno, automático, Angola, Oceano)
   Carregado no <head> para aplicar o tema antes da pintura.
   ============================================================ */

(function () {
  'use strict';

  const STORAGE_KEY = 'kweha-theme';
  const CHOICES = ['auto', 'light', 'night', 'angola', 'ocean'];
  const CUSTOM_THEMES = ['angola', 'ocean'];
  const THEME_COLORS = {
    light: '#0b1024',
    night: '#070d19',
    angola: '#120304',
    ocean: '#071b2b'
  };
  const media = window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

  const ICONS = {
    night:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    light:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
  };

  function readChoice() {
    try {
      const value = window.localStorage.getItem(STORAGE_KEY);
      return CHOICES.indexOf(value) !== -1 ? value : 'auto';
    } catch (error) {
      return 'auto';
    }
  }

  let choice = readChoice();
  let toggleButton = null;

  function resolve(value) {
    if (value === 'auto') {
      return media && media.matches ? 'night' : 'light';
    }
    if (value === 'night') return 'night';
    if (CUSTOM_THEMES.indexOf(value) !== -1) return value;
    return 'light';
  }

  function isDark(theme) {
    return theme === 'night' || theme === 'angola';
  }

  function tr(key, fallback) {
    return window.I18N ? window.I18N.t(key) : fallback;
  }

  function updateMeta(theme) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_COLORS[theme] || THEME_COLORS.light);
    }
  }

  function updateToggle() {
    if (!toggleButton) return;

    const theme = resolve(choice);
    const dark = isDark(theme);
    toggleButton.innerHTML = dark ? ICONS.light : ICONS.night;

    const label = dark
      ? tr('theme.toLight', 'Ativar modo claro')
      : tr('theme.toNight', 'Ativar modo noturno');

    toggleButton.setAttribute('aria-label', label);
    toggleButton.setAttribute('title', label);
    toggleButton.setAttribute('aria-pressed', String(dark));
  }

  function apply(value) {
    const theme = resolve(value);
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-theme-choice', value);
    root.setAttribute('data-theme-tone', isDark(theme) ? 'dark' : 'light');
    updateMeta(theme);
    updateToggle();
  }

  function setChoice(value) {
    choice = CHOICES.indexOf(value) !== -1 ? value : 'auto';

    try {
      window.localStorage.setItem(STORAGE_KEY, choice);
    } catch (error) {
      /* armazenamento indisponível */
    }

    apply(choice);
    window.dispatchEvent(
      new CustomEvent('stop:themechange', {
        detail: { choice: choice, theme: resolve(choice) }
      })
    );
  }

  function toggle() {
    setChoice(isDark(resolve(choice)) ? 'light' : 'night');
  }

  function buildToggle() {
    if (toggleButton || document.querySelector('.theme-toggle')) {
      toggleButton = document.querySelector('.theme-toggle');
      updateToggle();
      return;
    }

    toggleButton = document.createElement('button');
    toggleButton.type = 'button';
    toggleButton.className = 'theme-toggle';
    toggleButton.addEventListener('click', toggle);

    document.body.appendChild(toggleButton);
    updateToggle();
  }

  /* Aplica já, antes de o CSS pintar, para evitar cintilação. */
  apply(choice);

  if (media) {
    const onSystemChange = function () {
      if (choice === 'auto') apply(choice);
    };

    if (media.addEventListener) media.addEventListener('change', onSystemChange);
    else if (media.addListener) media.addListener(onSystemChange);
  }

  window.addEventListener('stop:languagechange', updateToggle);

  window.KwehaTheme = {
    getChoice: function () {
      return choice;
    },
    getTheme: function () {
      return resolve(choice);
    },
    setChoice: setChoice,
    toggle: toggle,
    choices: CHOICES.slice()
  };

  function init() {
    buildToggle();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
