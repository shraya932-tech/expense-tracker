(() => {
  const signupForm = document.getElementById('signupForm');
  const loginForm = document.getElementById('loginForm');
  const forgotPasswordForm = document.getElementById('forgotPasswordForm');
  const form = signupForm || loginForm;
  if (!form) return;

  const message = document.getElementById('formMessage');
  const submitButton = document.getElementById('submitButton');
  const apiBase = window.location.origin;
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function showMessage(text, type) {
    message.textContent = text;
    message.className = `notice notice-${type}`;
    message.hidden = false;
  }

  function setLoading(isLoading, idleLabel) {
    submitButton.disabled = isLoading;
    submitButton.textContent = isLoading ? 'Please wait…' : idleLabel;
  }

  document.querySelectorAll('[data-password-toggle]').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const input = document.getElementById(toggle.dataset.passwordToggle);
      const shouldShow = input.type === 'password';
      input.type = shouldShow ? 'text' : 'password';
      toggle.textContent = shouldShow ? 'Hide' : 'Show';
      toggle.setAttribute('aria-label', `${shouldShow ? 'Hide' : 'Show'} ${input.id === 'confirmPassword' ? 'confirm password' : 'password'}`);
    });
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    message.hidden = true;
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const idleLabel = signupForm ? 'Create account' : 'Log in';

    if (!email || !password) {
      showMessage('Enter your email address and password.', 'error');
      return;
    }
    if (!emailPattern.test(email)) {
      showMessage('Enter a valid email address.', 'error');
      return;
    }

    let payload;
    let endpoint;
    if (signupForm) {
      const name = document.getElementById('name').value.trim();
      const confirmPassword = document.getElementById('confirmPassword').value;
      if (!name) {
        showMessage('Enter your full name.', 'error');
        return;
      }
      if (password.length < 8) {
        showMessage('Your password must be at least 8 characters.', 'error');
        return;
      }
      if (password !== confirmPassword) {
        showMessage('Your passwords do not match.', 'error');
        return;
      }
      payload = { name, email, password };
      endpoint = '/api/auth/signup';
    } else {
      payload = { email, password };
      endpoint = '/api/auth/login';
    }

    setLoading(true, idleLabel);
    try {
      const response = await fetch(`${apiBase}${endpoint}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok) {
        showMessage(result.message || 'The request could not be completed. Please try again.', 'error');
        return;
      }

      if (signupForm) {
        showMessage(result.message || 'Your account was created. You can now log in.', 'success');
        form.reset();
        window.setTimeout(() => { window.location.href = 'login.html'; }, 1000);
      } else {
        if (typeof result.token !== 'string' || !result.token) {
          showMessage('The server did not return an authentication token. Please try again.', 'error');
          return;
        }
        sessionStorage.setItem('expenseTrackerToken', result.token);
        window.location.href = 'dashboard.html';
      }
    } catch {
      showMessage('Unable to connect to the server. Check that the backend is running and try again.', 'error');
    } finally {
      setLoading(false, idleLabel);
    }
  });

  if (forgotPasswordForm) {
    const loginView = document.getElementById('loginView');
    const forgotPasswordView = document.getElementById('forgotPasswordView');
    const forgotPasswordLink = document.getElementById('forgotPasswordLink');
    const backToLogin = document.getElementById('backToLogin');
    const forgotEmail = document.getElementById('forgotEmail');
    const forgotPasswordSubmit = document.getElementById('forgotPasswordSubmit');
    const loginEmail = document.getElementById('email');

    forgotPasswordLink.addEventListener('click', () => {
      message.hidden = true;
      forgotEmail.value = loginEmail.value.trim();
      loginView.hidden = true;
      forgotPasswordView.hidden = false;
      forgotEmail.focus();
    });

    backToLogin.addEventListener('click', () => {
      message.hidden = true;
      forgotPasswordView.hidden = true;
      loginView.hidden = false;
    });

    forgotPasswordForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      message.hidden = true;
      const email = forgotEmail.value.trim();
      if (!email || email.length > 254 || !emailPattern.test(email)) {
        showMessage('Enter a valid email address.', 'error');
        return;
      }

      forgotPasswordSubmit.disabled = true;
      forgotPasswordSubmit.textContent = 'Sending…';
      try {
        const result = await window.axios.post('/password/forgotpassword', { email });
        showMessage(
          result.data.message || 'If an account exists for this email, a password reset link will be sent.',
          'success'
        );
      } catch (error) {
        showMessage(
          error.response?.data?.message || 'The email request could not be completed. Please try again later.',
          'error'
        );
      } finally {
        forgotPasswordSubmit.disabled = false;
        forgotPasswordSubmit.textContent = 'Send reset link';
      }
    });
  }
})();
