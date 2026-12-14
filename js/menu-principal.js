/* ============================================================
   Kweha — Menu principal
   ============================================================ */

document.addEventListener('DOMContentLoaded', function () {
  const playVsComputerBtn = document.getElementById('play-vs-computer');
  const playMultiplayerBtn = document.getElementById('play-multiplayer');
  const settingsBtn = document.getElementById('settings-btn');
  const sideSettingsBtn = document.getElementById('side-settings-btn');
  const exitBtn = document.getElementById('exit-btn');
  const userButton = document.getElementById('user-button');
  const userAvatar = document.getElementById('user-avatar');
  const userLabel = document.getElementById('user-label');
  const auth = window.STOP_AUTH;

  let accountModal = null;

  function tr(key) {
    return window.I18N ? window.I18N.t(key) : key;
  }

  renderUser();

  if (auth) {
    auth.refreshSession().then(function () {
      renderUser();
    }).catch(function () {
      /* se o servidor não responder, mantém a sessão em cache */
    });
  }

  function playButtonSound() {
    if (window.SoundManager) {
      window.SoundManager.play('button');
    }
  }

  function currentUser() {
    return auth ? auth.getUser() : null;
  }

  function renderUser() {
    const user = currentUser();

    if (user) {
      userButton.textContent = user.name.slice(0, 18);
      userButton.title = tr('menu.userButtonManage');
      userLabel.textContent = auth.providerLabel(user.provider);

      if (user.picture) {
        userAvatar.style.backgroundImage = 'url("' + user.picture + '")';
        userAvatar.classList.add('has-photo');
      } else {
        userAvatar.style.backgroundImage = '';
        userAvatar.classList.remove('has-photo');
      }

      return;
    }

    userButton.textContent = tr('common.enter');
    userButton.title = tr('menu.userButtonTitle');
    userLabel.textContent = tr('menu.userLabel');
    userAvatar.style.backgroundImage = '';
    userAvatar.classList.remove('has-photo');
  }

  function closeAccountModal() {
    if (!accountModal) return;
    accountModal.remove();
    accountModal = null;
  }

  function openAccountModal(user) {
    closeAccountModal();

    const overlay = document.createElement('div');
    overlay.className = 'account-modal';

    const card = document.createElement('div');
    card.className = 'account-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');

    const avatar = document.createElement('div');
    avatar.className = 'account-avatar';

    if (user.picture) {
      avatar.style.backgroundImage = 'url("' + user.picture + '")';
      avatar.classList.add('has-photo');
    } else {
      avatar.innerHTML =
        '<svg class="icon" aria-hidden="true"><use href="/assets/icons/sprite.svg#i-user"></use></svg>';
    }

    const title = document.createElement('h2');
    title.className = 'account-title';
    title.textContent = tr('menu.accountTitle');

    const name = document.createElement('strong');
    name.className = 'account-name';
    name.textContent = user.name;

    const meta = document.createElement('span');
    meta.className = 'account-meta';
    meta.textContent = user.email
      ? user.email
      : auth.providerLabel(user.provider);

    const tabs = document.createElement('div');
    tabs.className = 'account-tabs';
    tabs.setAttribute('role', 'tablist');

    const profileTab = document.createElement('button');
    profileTab.type = 'button';
    profileTab.className = 'account-tab is-active';
    profileTab.setAttribute('role', 'tab');
    profileTab.setAttribute('aria-selected', 'true');
    profileTab.textContent = tr('menu.profileTab');

    const statsTab = document.createElement('button');
    statsTab.type = 'button';
    statsTab.className = 'account-tab';
    statsTab.setAttribute('role', 'tab');
    statsTab.setAttribute('aria-selected', 'false');
    statsTab.textContent = tr('menu.statsTab');

    const securityTab = document.createElement('button');
    securityTab.type = 'button';
    securityTab.className = 'account-tab';
    securityTab.setAttribute('role', 'tab');
    securityTab.setAttribute('aria-selected', 'false');
    securityTab.textContent = tr('menu.securityTab');

    const historyTab = document.createElement('button');
    historyTab.type = 'button';
    historyTab.className = 'account-tab';
    historyTab.setAttribute('role', 'tab');
    historyTab.setAttribute('aria-selected', 'false');
    historyTab.textContent = tr('menu.historyTab');

    tabs.appendChild(profileTab);
    tabs.appendChild(statsTab);
    tabs.appendChild(securityTab);
    tabs.appendChild(historyTab);

    const panes = document.createElement('div');
    panes.className = 'account-panes';

    const profilePane = document.createElement('div');
    profilePane.className = 'account-pane';
    profilePane.setAttribute('role', 'tabpanel');

    const profileForm = document.createElement('form');
    profileForm.className = 'account-form';

    const nameLabel = document.createElement('label');
    nameLabel.className = 'account-field';
    nameLabel.textContent = tr('menu.displayName');

    const nameInput = document.createElement('input');
    nameInput.className = 'input';
    nameInput.type = 'text';
    nameInput.maxLength = 40;
    nameInput.value = user.name;
    nameInput.autocomplete = 'off';
    nameInput.spellcheck = false;
    nameInput.required = true;

    const saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.className = 'btn btn-primary btn-sm';
    saveBtn.textContent = tr('menu.saveName');

    const feedback = document.createElement('p');
    feedback.className = 'account-feedback';
    feedback.setAttribute('aria-live', 'polite');

    nameLabel.appendChild(nameInput);
    profileForm.appendChild(nameLabel);
    profileForm.appendChild(saveBtn);
    profileForm.appendChild(feedback);
    profilePane.appendChild(profileForm);

    const statsPane = document.createElement('div');
    statsPane.className = 'account-pane account-stats';
    statsPane.setAttribute('role', 'tabpanel');
    statsPane.hidden = true;

    [
      [tr('menu.statsGames'), user.gamesPlayed],
      [tr('menu.statsWins'), user.gamesWon],
      [tr('menu.statsBest'), user.bestScore]
    ].forEach(function (entry) {
      const stat = document.createElement('div');
      stat.className = 'account-stat';

      const value = document.createElement('strong');
      value.textContent = String(Number(entry[1]) || 0);

      const label = document.createElement('span');
      label.textContent = entry[0];

      stat.appendChild(value);
      stat.appendChild(label);
      statsPane.appendChild(stat);
    });

    const securityPane = document.createElement('div');
    securityPane.className = 'account-pane account-security';
    securityPane.setAttribute('role', 'tabpanel');
    securityPane.hidden = true;

    const historyPane = document.createElement('div');
    historyPane.className = 'account-pane account-history-pane';
    historyPane.setAttribute('role', 'tabpanel');
    historyPane.hidden = true;

    function makeInput(type, autocomplete, minLength) {
      const input = document.createElement('input');
      input.className = 'input';
      input.type = type;
      input.autocomplete = autocomplete || 'off';
      if (minLength) input.minLength = minLength;
      input.required = true;
      return input;
    }

    function makeField(labelText, input) {
      const label = document.createElement('label');
      label.className = 'account-field';
      label.textContent = labelText;
      label.appendChild(input);
      return label;
    }

    function makeSectionTitle(text, danger) {
      const heading = document.createElement('h3');
      heading.className = 'account-section-title';
      if (danger) heading.classList.add('is-danger');
      heading.textContent = text;
      return heading;
    }

    const securityFeedback = document.createElement('p');
    securityFeedback.className = 'account-feedback';
    securityFeedback.setAttribute('aria-live', 'polite');

    const emailStatus = document.createElement('p');
    emailStatus.className = 'account-security-status';

    function refreshEmailStatus() {
      emailStatus.textContent = user.email
        ? user.emailVerified
          ? tr('menu.emailStatusVerified')
          : tr('menu.emailStatusUnverified')
        : tr('menu.emailStatusUnverified');
      emailStatus.classList.toggle('is-verified', Boolean(user.emailVerified));
    }

    refreshEmailStatus();
    securityPane.appendChild(emailStatus);

    if (user.email && !user.emailVerified) {
      const resendBtn = document.createElement('button');
      resendBtn.type = 'button';
      resendBtn.className = 'btn btn-secondary btn-sm';
      resendBtn.textContent = tr('menu.resendVerification');

      resendBtn.addEventListener('click', async function () {
        playButtonSound();
        resendBtn.disabled = true;
        securityFeedback.textContent = '';
        securityFeedback.classList.remove('is-error');

        try {
          await auth.resendVerification();
          securityFeedback.textContent = tr('menu.verificationSent');
        } catch (error) {
          securityFeedback.textContent = error.message || tr('menu.saveFailed');
          securityFeedback.classList.add('is-error');
        } finally {
          resendBtn.disabled = false;
        }
      });

      securityPane.appendChild(resendBtn);
    }

    const passwordForm = document.createElement('form');
    passwordForm.className = 'account-form';
    passwordForm.appendChild(makeSectionTitle(tr('menu.changePasswordTitle')));

    const currentPasswordInput = makeInput('password', 'current-password', 6);
    const newPasswordInput = makeInput('password', 'new-password', 6);
    passwordForm.appendChild(makeField(tr('menu.currentPassword'), currentPasswordInput));
    passwordForm.appendChild(makeField(tr('menu.newPassword'), newPasswordInput));

    const passwordSubmit = document.createElement('button');
    passwordSubmit.type = 'submit';
    passwordSubmit.className = 'btn btn-primary btn-sm';
    passwordSubmit.textContent = tr('menu.changePasswordBtn');
    passwordForm.appendChild(passwordSubmit);

    passwordForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      playButtonSound();
      securityFeedback.textContent = '';
      securityFeedback.classList.remove('is-error');

      if (newPasswordInput.value.length < 6) {
        securityFeedback.textContent = tr('login.passwordTooShort');
        securityFeedback.classList.add('is-error');
        return;
      }

      passwordSubmit.disabled = true;

      try {
        await auth.changePassword(currentPasswordInput.value, newPasswordInput.value);
        currentPasswordInput.value = '';
        newPasswordInput.value = '';
        securityFeedback.textContent = tr('menu.passwordChanged');
      } catch (error) {
        securityFeedback.textContent = error.message || tr('menu.saveFailed');
        securityFeedback.classList.add('is-error');
      } finally {
        passwordSubmit.disabled = false;
      }
    });

    securityPane.appendChild(passwordForm);

    const emailForm = document.createElement('form');
    emailForm.className = 'account-form';
    emailForm.appendChild(makeSectionTitle(tr('menu.changeEmailTitle')));

    const newEmailInput = makeInput('email', 'email');
    newEmailInput.value = user.email || '';
    const emailPasswordInput = makeInput('password', 'current-password', 6);
    emailForm.appendChild(makeField(tr('menu.newEmail'), newEmailInput));
    emailForm.appendChild(makeField(tr('menu.currentPassword'), emailPasswordInput));

    const emailSubmit = document.createElement('button');
    emailSubmit.type = 'submit';
    emailSubmit.className = 'btn btn-primary btn-sm';
    emailSubmit.textContent = tr('menu.changeEmailBtn');
    emailForm.appendChild(emailSubmit);

    emailForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      playButtonSound();
      securityFeedback.textContent = '';
      securityFeedback.classList.remove('is-error');
      emailSubmit.disabled = true;

      try {
        const updated = await auth.changeEmail(newEmailInput.value.trim(), emailPasswordInput.value);
        user.email = updated.email;
        user.emailVerified = updated.emailVerified;
        meta.textContent = user.email || auth.providerLabel(user.provider);
        emailPasswordInput.value = '';
        refreshEmailStatus();
        securityFeedback.textContent = tr('menu.emailChanged');
      } catch (error) {
        securityFeedback.textContent = error.message || tr('menu.saveFailed');
        securityFeedback.classList.add('is-error');
      } finally {
        emailSubmit.disabled = false;
      }
    });

    securityPane.appendChild(emailForm);

    const logoutAllBtn = document.createElement('button');
    logoutAllBtn.type = 'button';
    logoutAllBtn.className = 'btn btn-secondary btn-sm';
    logoutAllBtn.textContent = tr('menu.logoutAll');

    logoutAllBtn.addEventListener('click', async function () {
      playButtonSound();
      logoutAllBtn.disabled = true;

      try {
        await auth.logoutAll();
        localStorage.removeItem('onlinePlayerName');
        renderUser();
        close();
      } catch (error) {
        securityFeedback.textContent = error.message || tr('menu.saveFailed');
        securityFeedback.classList.add('is-error');
        logoutAllBtn.disabled = false;
      }
    });

    securityPane.appendChild(logoutAllBtn);

    const deleteForm = document.createElement('form');
    deleteForm.className = 'account-form account-danger-zone';
    deleteForm.appendChild(makeSectionTitle(tr('menu.deleteAccountTitle'), true));

    const deleteHelp = document.createElement('p');
    deleteHelp.className = 'account-section-help';
    deleteHelp.textContent = tr('menu.deleteAccountHelp');
    deleteForm.appendChild(deleteHelp);

    const isLocalAccount = user.provider === 'local';
    const deleteInput = makeInput(
      isLocalAccount ? 'password' : 'text',
      isLocalAccount ? 'current-password' : 'off'
    );
    deleteInput.placeholder = isLocalAccount
      ? tr('menu.currentPassword')
      : tr('menu.deleteConfirmWord');
    deleteForm.appendChild(
      makeField(
        isLocalAccount ? tr('menu.currentPassword') : tr('menu.deleteConfirmWord'),
        deleteInput
      )
    );

    const deleteSubmit = document.createElement('button');
    deleteSubmit.type = 'submit';
    deleteSubmit.className = 'btn btn-danger btn-sm';
    deleteSubmit.textContent = tr('menu.deleteAccountBtn');
    deleteForm.appendChild(deleteSubmit);

    deleteForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      playButtonSound();

      if (!window.confirm(tr('menu.deleteAccountConfirm'))) return;

      securityFeedback.textContent = '';
      securityFeedback.classList.remove('is-error');
      deleteSubmit.disabled = true;

      try {
        await auth.deleteAccount(
          isLocalAccount ? { password: deleteInput.value } : { confirm: deleteInput.value }
        );
        localStorage.removeItem('onlinePlayerName');
        securityFeedback.textContent = tr('menu.deleteAccountDone');
        renderUser();
        window.setTimeout(close, 600);
      } catch (error) {
        securityFeedback.textContent = error.message || tr('menu.saveFailed');
        securityFeedback.classList.add('is-error');
        deleteSubmit.disabled = false;
      }
    });

    securityPane.appendChild(deleteForm);
    securityPane.appendChild(securityFeedback);

    const historyFeedback = document.createElement('p');
    historyFeedback.className = 'account-feedback';
    historyFeedback.setAttribute('aria-live', 'polite');

    const historyList = document.createElement('div');
    historyList.className = 'account-history-list';

    let historyLoaded = false;

    function historyModeLabel(mode) {
      if (mode === 'online') return tr('menu.historyModeOnline');
      if (mode === 'local') return tr('menu.historyModeLocal');
      return tr('menu.historyModeComputer');
    }

    function renderHistory(entries) {
      historyList.innerHTML = '';

      if (!entries.length) {
        const empty = document.createElement('p');
        empty.className = 'account-history-empty';
        empty.textContent = tr('menu.historyEmpty');
        historyList.appendChild(empty);
        return;
      }

      entries.forEach(function (entry) {
        const item = document.createElement('div');
        item.className = 'account-history-item';

        const main = document.createElement('div');
        main.className = 'account-history-main';

        const mode = document.createElement('strong');
        mode.textContent = historyModeLabel(entry.mode);

        const date = document.createElement('span');
        const created = new Date(Number(entry.createdAt) || Date.now());
        date.textContent = created.toLocaleDateString();

        main.appendChild(mode);
        main.appendChild(date);

        const result = document.createElement('span');
        result.className = 'account-history-result ' + (entry.won ? 'is-won' : 'is-lost');
        result.textContent = entry.won ? tr('menu.historyWon') : tr('menu.historyLost');

        const score = document.createElement('span');
        score.className = 'account-history-score';
        score.textContent = String(Number(entry.score) || 0) + ' pts';

        item.appendChild(main);
        item.appendChild(result);
        item.appendChild(score);
        historyList.appendChild(item);
      });
    }

    async function loadHistory() {
      if (historyLoaded) return;
      historyLoaded = true;
      historyFeedback.textContent = '';
      historyFeedback.classList.remove('is-error');

      try {
        const entries = await auth.getHistory();
        renderHistory(Array.isArray(entries) ? entries : []);
      } catch (error) {
        historyLoaded = false;
        historyFeedback.textContent = error.message || tr('menu.historyLoadError');
        historyFeedback.classList.add('is-error');
      }
    }

    historyPane.appendChild(historyList);
    historyPane.appendChild(historyFeedback);

    panes.appendChild(profilePane);
    panes.appendChild(statsPane);
    panes.appendChild(securityPane);
    panes.appendChild(historyPane);

    const actions = document.createElement('div');
    actions.className = 'account-actions';

    const switchBtn = document.createElement('button');
    switchBtn.type = 'button';
    switchBtn.className = 'btn btn-secondary btn-sm';
    switchBtn.textContent = tr('menu.switchAccount');

    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'btn btn-danger btn-sm';
    logoutBtn.textContent = tr('menu.logout');

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-ghost btn-sm';
    closeBtn.textContent = tr('menu.close');

    actions.appendChild(switchBtn);
    actions.appendChild(logoutBtn);
    actions.appendChild(closeBtn);
    card.appendChild(avatar);
    card.appendChild(title);
    card.appendChild(name);
    card.appendChild(meta);
    card.appendChild(tabs);
    card.appendChild(panes);
    card.appendChild(actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    accountModal = overlay;

    let closed = false;

    const close = function () {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKeydown);
      closeAccountModal();
    };

    const onKeydown = function (event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };

    const tabMap = [
      { name: 'profile', button: profileTab, pane: profilePane },
      { name: 'stats', button: statsTab, pane: statsPane },
      { name: 'security', button: securityTab, pane: securityPane },
      { name: 'history', button: historyTab, pane: historyPane }
    ];

    function setTab(activeTab) {
      tabMap.forEach(function (entry) {
        const active = entry.name === activeTab;
        entry.button.classList.toggle('is-active', active);
        entry.button.setAttribute('aria-selected', String(active));
        entry.pane.hidden = !active;
      });

      if (activeTab === 'history') {
        loadHistory();
      }
    }

    tabMap.forEach(function (entry) {
      entry.button.addEventListener('click', function () {
        playButtonSound();
        setTab(entry.name);
      });
    });

    profileForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      playButtonSound();

      const nextName = nameInput.value.trim();
      feedback.textContent = '';
      feedback.classList.remove('is-error');

      if (nextName.length < 2) {
        feedback.textContent = tr('menu.nameError');
        feedback.classList.add('is-error');
        nameInput.focus();
        return;
      }

      saveBtn.disabled = true;

      try {
        const updated = await auth.updateProfile(nextName);
        name.textContent = updated.name;
        nameInput.value = updated.name;
        feedback.textContent = tr('menu.nameSaved');
        renderUser();
      } catch (error) {
        feedback.textContent = error.message;
        feedback.classList.add('is-error');
      } finally {
        saveBtn.disabled = false;
      }
    });

    switchBtn.addEventListener('click', function () {
      playButtonSound();
      window.location.href = '/login';
    });

    logoutBtn.addEventListener('click', async function () {
      playButtonSound();
      if (auth) await auth.logout();
      localStorage.removeItem('onlinePlayerName');
      renderUser();
      close();
    });

    closeBtn.addEventListener('click', function () {
      playButtonSound();
      close();
    });

    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) close();
    });

    document.addEventListener('keydown', onKeydown);
    card.scrollTop = 0;
    window.setTimeout(function () {
      closeBtn.focus({ preventScroll: true });
      card.scrollTop = 0;
    }, 50);
  }

  userButton.addEventListener('click', function () {
    playButtonSound();
    const user = currentUser();

    if (user) {
      openAccountModal(user);
      return;
    }

    window.location.href = '/login';
  });

  playVsComputerBtn.addEventListener('click', function () {
    playButtonSound();
    localStorage.setItem('gameMode', 'computer');
    window.location.href = '/categories';
  });

  playMultiplayerBtn.addEventListener('click', function () {
    playButtonSound();
    localStorage.setItem('gameMode', 'online');
    localStorage.setItem('onlineRole', 'host');
    window.location.href = '/setup';
  });

  settingsBtn.addEventListener('click', function () {
    playButtonSound();
    window.location.href = '/options';
  });

  if (sideSettingsBtn) {
    sideSettingsBtn.addEventListener('click', function () {
      playButtonSound();
      window.location.href = '/options';
    });
  }

  exitBtn.addEventListener('click', function () {
    playButtonSound();
    if (!confirm(tr('menu.confirmExit'))) return;

    window.close();
  });
});
