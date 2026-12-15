document.addEventListener('DOMContentLoaded', function () {
  const auth = window.STOP_AUTH;
  const backBtn = document.getElementById('back-to-menu');
  const loginCard = document.getElementById('login-card');
  const loginChoices = document.getElementById('login-choices');
  const localAuth = document.getElementById('local-auth');
  const emailBtn = document.getElementById('email-login');
  const emailBack = document.getElementById('email-back');
  const googleBtn = document.getElementById('google-login');
  const guestBtn = document.getElementById('guest-login');
  const logoutBtn = document.getElementById('logout-btn');
  const note = document.getElementById('login-note');
  const loggedUser = document.getElementById('logged-user');
  const loggedAvatar = document.getElementById('logged-avatar');
  const loggedName = document.getElementById('logged-name');
  const loggedEmail = document.getElementById('logged-email');
  const loggedProvider = document.getElementById('logged-provider');
  const tabLogin = document.getElementById('tab-login');
  const tabRegister = document.getElementById('tab-register');
  const loginForm = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');
  const loginSubmit = document.getElementById('login-submit');
  const registerSubmit = document.getElementById('register-submit');
  const loginEmail = document.getElementById('login-email');
  const loginPassword = document.getElementById('login-password');
  const registerName = document.getElementById('register-name');
  const registerEmail = document.getElementById('register-email');
  const registerPassword = document.getElementById('register-password');
  const registerConfirm = document.getElementById('register-confirm');
  const forgotBtn = document.getElementById('forgot-password');
  const forgotForm = document.getElementById('forgot-form');
  const forgotEmail = document.getElementById('forgot-email');
  const forgotSubmit = document.getElementById('forgot-submit');
  const forgotCancel = document.getElementById('forgot-cancel');
  const resetForm = document.getElementById('reset-form');
  const resetToken = document.getElementById('reset-token');
  const resetPassword = document.getElementById('reset-password');
  const resetSubmit = document.getElementById('reset-submit');
  const resetCancel = document.getElementById('reset-cancel');

  let busy = false;
  let authView = 'choices';
  let providers = { google: false };
  const pendingError = readError();

  function tr(key, params) {
    return window.I18N ? window.I18N.t(key, params) : key;
  }

  if (!auth) {
    setNote(tr('login.authNotLoaded'), 'error');
    return;
  }

  init();

  function playButtonSound() {
    if (window.SoundManager) {
      window.SoundManager.play('button');
    }
  }

  function setNote(message, type) {
    note.textContent = message || '';
    note.className = 'login-note';
    if (type) note.classList.add('is-' + type);
  }

  function readError() {
    const error = new URLSearchParams(window.location.search).get('error');
    if (!error) return null;

    const messages = {
      google_not_configured: 'login.errorGoogleNotConfigured',
      redirect_not_configured: 'login.errorRedirectNotConfigured',
      google_denied: 'login.errorGoogleDenied',
      oauth_state: 'login.errorOauthState',
      oauth_failed: 'login.errorOauthFailed'
    };

    return tr(messages[error] || 'login.errorGeneric');
  }

  async function init() {
    try {
      await auth.refreshSession();
    } catch (error) {
      /* mantém a sessão em cache se o servidor não responder */
    }

    try {
      providers = await auth.getProviders();
    } catch (error) {
      providers = { google: false };
    }

    refresh();

    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get('verify');
    const resetTokenValue = params.get('reset');

    if (verifyToken) {
      await handleVerifyToken(verifyToken);
      return;
    }

    if (resetTokenValue) {
      try {
        await auth.logout();
      } catch (error) {
        /* continuar mesmo sem sessão */
      }
      refresh();
      showAuthForm('reset');
      resetToken.value = resetTokenValue;
      setNote(tr('login.resetHelp'), 'info');
      resetPassword.focus();
      return;
    }

    if (pendingError) {
      setNote(pendingError, 'error');
      return;
    }

    if (!auth.getUser() && !providers.google) {
      setNote(tr('login.infoLocal'), 'info');
    }
  }

  async function handleVerifyToken(token) {
    setNote(tr('login.verifyNotice'), 'info');

    try {
      await auth.verifyEmail(token);
      refresh();
      setNote(tr('login.verifySuccess'), 'success');
    } catch (error) {
      setNote(
        (error && error.message) || tr('login.verifyFailed'),
        'error'
      );
    }

    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('verify');
      window.history.replaceState({}, '', url.pathname + url.search);
    } catch (error) {
      /* ignorar */
    }
  }

  function refresh() {
    const user = auth.getUser();
    const googleReady = providers.google;

    loginSubmit.disabled = busy;
    registerSubmit.disabled = busy;
    forgotSubmit.disabled = busy;
    resetSubmit.disabled = busy;
    tabLogin.disabled = busy;
    tabRegister.disabled = busy;
    guestBtn.disabled = busy;
    logoutBtn.disabled = busy;
    backBtn.disabled = busy;

    googleBtn.disabled = busy || !googleReady;
    googleBtn.title = googleReady ? '' : tr('login.googleUnavailableTitle');
    emailBtn.disabled = busy;
    emailBack.disabled = busy;

    const showForms = !user && authView !== 'choices';
    loginChoices.classList.toggle('hidden', Boolean(user) || authView === 'choices');
    localAuth.classList.toggle('hidden', !showForms);
    loginCard.classList.toggle('is-forms', showForms);
    loggedUser.classList.toggle('hidden', !user);
    logoutBtn.classList.toggle('hidden', !user);

    if (user) {
      loggedName.textContent = user.name;
      loggedEmail.textContent = user.email || auth.providerLabel(user.provider);
      loggedProvider.textContent = auth.providerLabel(user.provider);

      if (user.picture) {
        loggedAvatar.style.backgroundImage = 'url("' + user.picture + '")';
        loggedAvatar.classList.add('has-photo');
      } else {
        loggedAvatar.style.backgroundImage = '';
        loggedAvatar.classList.remove('has-photo');
      }

      return;
    }

    loggedAvatar.style.backgroundImage = '';
    loggedAvatar.classList.remove('has-photo');
  }

  function showAuthForm(name) {
    authView = name;

    const user = auth.getUser();
    const showForms = !user && name !== 'choices';

    loginChoices.classList.toggle('hidden', Boolean(user) || name === 'choices');
    localAuth.classList.toggle('hidden', !showForms);
    loginCard.classList.toggle('is-forms', showForms);

    loginForm.classList.toggle('hidden', name !== 'login');
    registerForm.classList.toggle('hidden', name !== 'register');
    forgotForm.classList.toggle('hidden', name !== 'forgot');
    resetForm.classList.toggle('hidden', name !== 'reset');

    const isLogin = name === 'login';
    const isRegister = name === 'register';

    tabLogin.classList.toggle('ativo', isLogin);
    tabRegister.classList.toggle('ativo', isRegister);
    tabLogin.setAttribute('aria-selected', String(isLogin));
    tabRegister.setAttribute('aria-selected', String(isRegister));
  }

  function showTab(tab) {
    if (busy) return;
    showAuthForm(tab);
  }

  async function handleLogin(event) {
    event.preventDefault();
    if (busy) return;

    const email = loginEmail.value.trim();
    const password = loginPassword.value;

    if (!email || !password) {
      setNote(tr('login.fillEmailPassword'), 'error');
      return;
    }

    playButtonSound();
    busy = true;
    refresh();
    setNote(tr('login.signingIn'), 'info');

    try {
      const user = await auth.login(email, password);
      setNote(tr('login.sessionStarted', { name: user.name }), 'success');
      window.setTimeout(function () {
        window.location.href = '/menu';
      }, 550);
    } catch (error) {
      busy = false;
      refresh();
      setNote(error && error.message ? error.message : tr('login.loginFailed'), 'error');
    }
  }

  async function handleRegister(event) {
    event.preventDefault();
    if (busy) return;

    const name = registerName.value.trim();
    const email = registerEmail.value.trim();
    const password = registerPassword.value;
    const confirm = registerConfirm.value;

    if (!name || !email || !password) {
      setNote(tr('login.fillAll'), 'error');
      return;
    }

    if (password !== confirm) {
      setNote(tr('login.passwordsMismatch'), 'error');
      return;
    }

    playButtonSound();
    busy = true;
    refresh();
    setNote(tr('login.creatingAccount'), 'info');

    try {
      const user = await auth.register(name, email, password);
      setNote(tr('login.accountCreated', { name: user.name }), 'success');
      window.setTimeout(function () {
        window.location.href = '/menu';
      }, 650);
    } catch (error) {
      busy = false;
      refresh();
      setNote(error && error.message ? error.message : tr('login.createFailed'), 'error');
    }
  }

  async function handleForgot(event) {
    event.preventDefault();
    if (busy) return;

    const email = forgotEmail.value.trim();

    if (!email) {
      setNote(tr('login.fillEmailPassword'), 'error');
      return;
    }

    playButtonSound();
    busy = true;
    refresh();
    setNote(tr('login.signingIn'), 'info');

    try {
      const data = await auth.forgotPassword(email);
      busy = false;
      refresh();

      if (data && data.devToken) {
        resetToken.value = data.devToken;
      }

      showAuthForm('reset');
      setNote(tr('login.resetSent'), 'success');
      resetPassword.focus();
    } catch (error) {
      busy = false;
      refresh();
      setNote(
        (error && error.message) || tr('login.resetFailed'),
        'error'
      );
    }
  }

  async function handleReset(event) {
    event.preventDefault();
    if (busy) return;

    const token = resetToken.value.trim();
    const password = resetPassword.value;

    if (!token || !password) {
      setNote(tr('login.fillAll'), 'error');
      return;
    }

    playButtonSound();
    busy = true;
    refresh();
    setNote(tr('login.signingIn'), 'info');

    try {
      await auth.resetPassword(token, password);
      busy = false;
      refresh();
      resetToken.value = '';
      resetPassword.value = '';
      showAuthForm('login');
      setNote(tr('login.resetSuccess'), 'success');
    } catch (error) {
      busy = false;
      refresh();
      setNote(
        (error && error.message) || tr('login.resetFailed'),
        'error'
      );
    }
  }

  function handleProvider(provider) {
    if (busy || !providers.google) return;

    playButtonSound();
    busy = true;
    refresh();
    setNote(tr('login.connectingGoogle'), 'info');
    auth.loginWithProvider(provider);
  }

  /* --------------------------------------------------------
     Caixinha com o nome de utilizador do convidado
     Abre ao escolher "Continuar como convidado" e guarda o
     nome escolhido para o jogador continuar com as mesmas
     escolhas nas próximas vezes.
     -------------------------------------------------------- */
  function askGuestName() {
    return new Promise(function (resolve) {
      const previous = localStorage.getItem('userName');
      const prefilled = previous && previous !== 'CONVIDADO' ? previous : '';

      const overlay = document.createElement('div');
      overlay.className = 'game-modal';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', tr('login.guestTitle'));

      const box = document.createElement('form');
      box.className = 'game-modal-card guest-name-card';
      box.autocomplete = 'off';

      const heading = document.createElement('h2');
      heading.className = 'game-modal-title';
      heading.textContent = tr('login.guestTitle');

      const help = document.createElement('p');
      help.className = 'game-modal-subtitle';
      help.textContent = tr('login.guestHelp');

      const field = document.createElement('label');
      field.className = 'guest-name-field';

      const fieldLabel = document.createElement('span');
      fieldLabel.className = 'auth-label';
      fieldLabel.textContent = tr('login.name');

      const input = document.createElement('input');
      input.className = 'input';
      input.type = 'text';
      input.maxLength = 18;
      input.placeholder = tr('setup.namePlaceholder');
      input.setAttribute('autocomplete', 'nickname');
      input.value = prefilled;

      field.appendChild(fieldLabel);
      field.appendChild(input);

      const errorLine = document.createElement('p');
      errorLine.className = 'guest-name-error';

      const actions = document.createElement('div');
      actions.className = 'confirm-modal-actions';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-ghost';
      cancelBtn.textContent = tr('common.cancel');

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'submit';
      confirmBtn.className = 'btn btn-primary';
      confirmBtn.textContent = tr('common.continue');

      actions.appendChild(cancelBtn);
      actions.appendChild(confirmBtn);
      box.appendChild(heading);
      box.appendChild(help);
      box.appendChild(field);
      box.appendChild(errorLine);
      box.appendChild(actions);
      overlay.appendChild(box);
      document.body.appendChild(overlay);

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
          finish(null);
        }
      }

      box.addEventListener('submit', function (event) {
        event.preventDefault();
        const name = input.value.trim().slice(0, 18);

        if (!name) {
          errorLine.textContent = tr('login.guestNameRequired');
          input.focus();
          return;
        }

        finish(name);
      });

      cancelBtn.addEventListener('click', function () {
        finish(null);
      });

      overlay.addEventListener('click', function (event) {
        if (event.target === overlay) finish(null);
      });

      document.addEventListener('keydown', onKeydown);

      window.setTimeout(function () {
        input.focus();
        input.select();
      }, 40);
    });
  }

  async function continueAsGuest() {
    if (busy) return;

    playButtonSound();

    const name = await askGuestName();
    if (!name) return;

    busy = true;
    refresh();

    try {
      await auth.logout();
    } finally {
      // Guarda o nome escolhido: serve para o modo offline e para
      // o online (que deixa de pedir nome), sempre com as mesmas
      // escolhas.
      localStorage.setItem('userName', name);
      localStorage.removeItem('onlinePlayerName');
      window.location.href = '/menu';
    }
  }

  async function logout() {
    if (busy) return;

    playButtonSound();
    busy = true;
    refresh();

    await auth.logout();

    busy = false;
    loginPassword.value = '';
    registerPassword.value = '';
    registerConfirm.value = '';
    authView = 'choices';
    refresh();
    setNote(tr('login.sessionEnded'), 'info');
  }

  tabLogin.addEventListener('click', function () {
    showTab('login');
  });

  tabRegister.addEventListener('click', function () {
    showTab('register');
  });

  loginForm.addEventListener('submit', handleLogin);
  registerForm.addEventListener('submit', handleRegister);
  forgotForm.addEventListener('submit', handleForgot);
  resetForm.addEventListener('submit', handleReset);

  forgotBtn.addEventListener('click', function () {
    if (busy) return;
    playButtonSound();
    forgotEmail.value = loginEmail.value.trim();
    showAuthForm('forgot');
    setNote(tr('login.forgotHelp'), 'info');
    forgotEmail.focus();
  });

  forgotCancel.addEventListener('click', function () {
    if (busy) return;
    playButtonSound();
    showAuthForm('login');
    setNote('', '');
  });

  resetCancel.addEventListener('click', function () {
    if (busy) return;
    playButtonSound();
    showAuthForm('login');
    setNote('', '');
  });

  googleBtn.addEventListener('click', function () {
    handleProvider('google');
  });

  emailBtn.addEventListener('click', function () {
    if (busy) return;
    playButtonSound();
    showAuthForm('login');
    setNote('', '');
    loginEmail.focus();
  });

  emailBack.addEventListener('click', function () {
    if (busy) return;
    playButtonSound();
    showAuthForm('choices');
    setNote('', '');
  });

  guestBtn.addEventListener('click', continueAsGuest);
  logoutBtn.addEventListener('click', logout);

  backBtn.addEventListener('click', function () {
    playButtonSound();
    window.location.href = '/menu';
  });
});
