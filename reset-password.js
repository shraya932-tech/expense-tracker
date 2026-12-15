(() => {
  const form = document.getElementById('resetPasswordForm');
  const status = document.getElementById('resetStatus');
  const message = document.getElementById('resetMessage');
  const submitButton = document.getElementById('resetPasswordSubmit');
  if (!form || !status || !message || !submitButton) return;

  const resetId = window.location.pathname.split('/').filter(Boolean).at(-1);

  function showMessage(text, type) {
    message.textContent = text;
    message.className = `notice notice-${type}`;
    message.hidden = false;
  }

  async function checkResetLink() {
    try {
      const response = await window.axios.get(
        `/password/resetpassword/${encodeURIComponent(resetId)}/validate`
      );
      status.textContent = response.data.message;
      form.hidden = false;
    } catch (error) {
      status.textContent = '';
      showMessage(
        error.response?.data?.message || 'This password reset link could not be verified.',
        'error'
      );
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    message.hidden = true;
    const password = document.getElementById('newPassword').value;
    const confirmPassword = document.getElementById('confirmNewPassword').value;
    if (!password || !confirmPassword) {
      showMessage('Enter and confirm your new password.', 'error');
      return;
    }
    if (password !== confirmPassword) {
      showMessage('The password fields must match.', 'error');
      return;
    }
    if (password.length < 8 || new TextEncoder().encode(password).length > 72) {
      showMessage('Use at least 8 characters and no more than 72 UTF-8 bytes.', 'error');
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = 'Updating…';
    try {
      const response = await window.axios.post(
        `/password/resetpassword/${encodeURIComponent(resetId)}`,
        { password, confirmPassword }
      );
      form.reset();
      form.hidden = true;
      status.textContent = '';
      showMessage(response.data.message, 'success');
    } catch (error) {
      showMessage(
        error.response?.data?.message || 'The password could not be reset. Please try again later.',
        'error'
      );
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = 'Reset password';
    }
  });

  checkResetLink();
})();
