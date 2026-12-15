(() => {
  const form = document.getElementById('expenseForm');
  if (!form) return;

  const tokenStorageKey = 'expenseTrackerToken';
  const dashboardMessage = document.getElementById('dashboardMessage');
  const expenseMessage = document.getElementById('expenseMessage');
  const descriptionInput = document.getElementById('expenseDescription');
  const amountInput = document.getElementById('expenseAmount');
  const categoryInput = document.getElementById('expenseCategory');
  const submitButton = document.getElementById('expenseSubmit');
  const expenseList = document.getElementById('expenseList');
  const emptyState = document.getElementById('emptyState');
  const logoutButton = document.getElementById('logoutButton');
  const premiumButton = document.getElementById('premiumButton');
  const premiumStatus = document.getElementById('premiumStatus');
  const premiumNotice = document.getElementById('premiumNotice');
  const leaderboardButton = document.getElementById('leaderboardButton');
  const leaderboardSection = document.getElementById('leaderboardSection');
  const leaderboardRows = document.getElementById('leaderboardRows');
  const leaderboardLoading = document.getElementById('leaderboardLoading');
  const leaderboardMessage = document.getElementById('leaderboardMessage');
  const leaderboardEmpty = document.getElementById('leaderboardEmpty');
  const aiCategorySuggestion = document.getElementById('aiCategorySuggestion');
  const insightsButton = document.getElementById('insightsButton');
  const insightsSection = document.getElementById('insightsSection');
  const insightsLoading = document.getElementById('insightsLoading');
  const insightsText = document.getElementById('insightsText');
  let expenses = [];
  let categoryPreviewTimer;

  function showMessage(element, text, type) {
    element.textContent = text;
    element.className = `notice notice-${type}`;
    element.hidden = false;
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'Unknown date'
      : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  }

  function renderExpenses() {
    expenseList.replaceChildren();
    for (const expense of expenses) {
      const row = document.createElement('tr');
      const idCell = document.createElement('td');
      idCell.textContent = String(expense.id);
      const amountCell = document.createElement('td');
      amountCell.className = 'amount-cell';
      amountCell.textContent = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' })
        .format(Number(expense.amount));
      const descriptionCell = document.createElement('td');
      descriptionCell.textContent = expense.description;
      const categoryCell = document.createElement('td');
      const category = document.createElement('span');
      category.className = 'category-pill';
      category.textContent = expense.category;
      categoryCell.append(category);
      const dateCell = document.createElement('td');
      dateCell.textContent = formatDate(expense.createdAt);
      const actionCell = document.createElement('td');
      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'row-action delete';
      deleteButton.textContent = 'Delete';
      deleteButton.setAttribute('aria-label', `Delete expense ${expense.id}`);
      deleteButton.addEventListener('click', () => removeExpense(expense, deleteButton));
      actionCell.append(deleteButton);
      row.append(idCell, amountCell, descriptionCell, categoryCell, dateCell, actionCell);
      expenseList.append(row);
    }

    const total = expenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
    document.getElementById('totalExpenses').textContent = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: 'USD'
    }).format(total);
    document.getElementById('expenseCount').textContent =
      `${expenses.length} ${expenses.length === 1 ? 'entry' : 'entries'}`;
    emptyState.hidden = expenses.length > 0;
  }

  async function parseResponse(response) {
    try {
      return await response.json();
    } catch {
      return { message: 'The server returned an invalid response.' };
    }
  }

  async function authorizedFetch(url, options = {}) {
    const token = sessionStorage.getItem(tokenStorageKey);
    if (!token) {
      window.location.replace('login.html');
      return null;
    }

    const response = await fetch(url, {
      ...options,
      credentials: 'omit',
      headers: {
        ...options.headers,
        Authorization: `Bearer ${token}`
      }
    });
    if (response.status === 401) {
      sessionStorage.removeItem(tokenStorageKey);
      window.location.replace('login.html');
      return null;
    }
    return response;
  }

  async function loadExpenses() {
    try {
      const response = await authorizedFetch('/api/expenses');
      if (!response) return false;
      const result = await parseResponse(response);
      if (!response.ok) {
        showMessage(dashboardMessage, result.message || 'Could not load expenses.', 'error');
        return false;
      }
      expenses = result.expenses;
      renderExpenses();
      return true;
    } catch {
      showMessage(dashboardMessage, 'Unable to connect to the server. Please try again.', 'error');
      return false;
    }
  }

  function renderMembership(isPremium) {
    premiumStatus.textContent = isPremium ? 'Premium membership active' : 'Unlock Premium membership';
    premiumButton.hidden = isPremium;
    premiumNotice.hidden = !isPremium;
  }

  async function loadLeaderboard() {
    leaderboardRows.replaceChildren();
    leaderboardMessage.hidden = true;
    leaderboardEmpty.hidden = true;
    leaderboardLoading.hidden = false;
    try {
      const response = await authorizedFetch('/api/premium/leaderboard');
      if (!response) return;
      const result = await parseResponse(response);
      if (!response.ok) {
        const message = response.status === 403
          ? 'Premium membership is required to view the leaderboard. Upgrade your account to unlock this feature.'
          : result.message || 'Could not load the leaderboard.';
        showMessage(leaderboardMessage, message, 'error');
        return;
      }

      const leaderboard = Array.isArray(result.leaderboard) ? result.leaderboard : [];
      if (leaderboard.length === 0) {
        leaderboardEmpty.hidden = false;
        return;
      }

      const currencyFormatter = new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: 'USD'
      });
      for (const entry of leaderboard) {
        const row = document.createElement('tr');
        const rankCell = document.createElement('td');
        rankCell.textContent = String(entry.rank);
        const nameCell = document.createElement('td');
        nameCell.textContent = entry.userName;
        const totalCell = document.createElement('td');
        totalCell.className = 'amount-cell';
        totalCell.textContent = currencyFormatter.format(Number(entry.totalExpenses));
        row.append(rankCell, nameCell, totalCell);
        leaderboardRows.append(row);
      }

      if (!result.hasExpenses) {
        showMessage(leaderboardMessage, 'No expenses have been recorded yet. Add expenses to populate the leaderboard.', 'info');
      }
    } catch {
      showMessage(leaderboardMessage, 'Unable to connect to the server. Please try again.', 'error');
    } finally {
      leaderboardLoading.hidden = true;
    }
  }

  async function verifyPaymentOrder(orderId, cancelled = false) {
    const response = await authorizedFetch(
      `/api/payments/orders/${encodeURIComponent(orderId)}/verify`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cancelled })
      }
    );
    if (!response) return;
    const result = await parseResponse(response);
    if (!response.ok) {
      showMessage(dashboardMessage, result.message || 'Could not verify the payment.', 'error');
      return;
    }

    if (result.status === 'SUCCESSFUL') {
      renderMembership(result.isPremium);
      showMessage(dashboardMessage, 'Transaction Successful! Welcome to Premium Membership.', 'success');
    } else if (result.status === 'FAILED') {
      showMessage(dashboardMessage, 'TRANSACTION FAILED.', 'error');
    } else {
      showMessage(dashboardMessage, result.message || 'Payment is still pending.', 'info');
    }
  }

  async function buyPremiumMembership() {
    premiumButton.disabled = true;
    premiumButton.textContent = 'Starting checkout…';
    dashboardMessage.hidden = true;
    try {
      const response = await authorizedFetch('/api/payments/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      if (!response) return;
      const order = await parseResponse(response);
      if (!response.ok) {
        showMessage(dashboardMessage, order.message || 'Could not create a payment order.', 'error');
        return;
      }
      if (typeof window.Cashfree !== 'function') {
        showMessage(dashboardMessage, 'Cashfree checkout could not be loaded. Please try again.', 'error');
        return;
      }

      const cashfree = window.Cashfree({ mode: 'sandbox' });
      const checkoutResult = await cashfree.checkout({
        paymentSessionId: order.paymentSessionId,
        redirectTarget: '_modal'
      });
      await verifyPaymentOrder(order.orderId, Boolean(checkoutResult?.error));
    } catch {
      showMessage(dashboardMessage, 'Unable to start or verify the payment. Please try again.', 'error');
    } finally {
      premiumButton.disabled = false;
      premiumButton.textContent = 'Buy Premium Membership';
    }
  }

  async function removeExpense(expense, button) {
    if (!window.confirm(`Delete "${expense.description}"? This cannot be undone.`)) return;
    button.disabled = true;
    try {
      const response = await authorizedFetch(`/api/expenses/${encodeURIComponent(expense.id)}`, {
        method: 'DELETE'
      });
      if (!response) return;
      const result = await parseResponse(response);
      if (!response.ok) {
        showMessage(expenseMessage, result.message || 'Could not delete the expense.', 'error');
        button.disabled = false;
        return;
      }
      expenses = expenses.filter((item) => item.id !== expense.id);
      renderExpenses();
      showMessage(expenseMessage, result.message || 'Expense deleted successfully.', 'success');
      if (!leaderboardSection.hidden) await loadLeaderboard();
    } catch {
      button.disabled = false;
      showMessage(expenseMessage, 'Unable to connect to the server. Please try again.', 'error');
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    expenseMessage.hidden = true;
    const description = descriptionInput.value.trim();
    const amount = Number(amountInput.value);
    const category = categoryInput.value;
    if (!Number.isFinite(amount) || amount <= 0 || !description) {
      showMessage(expenseMessage, 'Enter a positive amount and a description.', 'error');
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = 'Saving…';
    try {
      const response = await authorizedFetch('/api/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: amount.toFixed(2), description, category })
      });
      if (!response) return;
      const result = await parseResponse(response);
      if (!response.ok) {
        showMessage(expenseMessage, result.message || 'Could not add the expense.', 'error');
        return;
      }
      expenses.unshift(result.expense);
      renderExpenses();
      form.reset();
      aiCategorySuggestion.hidden = true;
      showMessage(expenseMessage, result.message || 'Expense added successfully.', 'success');
      if (!leaderboardSection.hidden) await loadLeaderboard();
    } catch {
      showMessage(expenseMessage, 'Unable to connect to the server. Please try again.', 'error');
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = 'Add expense';
    }
  });

  descriptionInput.addEventListener('input', () => {
    window.clearTimeout(categoryPreviewTimer);
    aiCategorySuggestion.hidden = true;
    const description = descriptionInput.value.trim();
    if (description.length < 3) return;
    categoryPreviewTimer = window.setTimeout(async () => {
      try {
        const response = await authorizedFetch('/api/expenses/suggest-category', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ description })
        });
        if (!response) return;
        const result = await parseResponse(response);
        if (!response.ok || !result.category) {
          aiCategorySuggestion.textContent = 'AI suggestion unavailable';
          aiCategorySuggestion.hidden = false;
          return;
        }
        categoryInput.value = result.category;
        aiCategorySuggestion.textContent = `AI Suggested Category: ${result.category}`;
        aiCategorySuggestion.hidden = false;
      } catch {
        aiCategorySuggestion.textContent = 'AI suggestion unavailable';
        aiCategorySuggestion.hidden = false;
      }
    }, 700);
  });

  logoutButton.addEventListener('click', () => {
    sessionStorage.removeItem(tokenStorageKey);
    window.location.replace('login.html');
  });
  premiumButton.addEventListener('click', buyPremiumMembership);
  leaderboardButton.addEventListener('click', async () => {
    if (!leaderboardSection.hidden) {
      leaderboardSection.hidden = true;
      leaderboardButton.textContent = 'Show Leaderboard';
      return;
    }
    leaderboardSection.hidden = false;
    leaderboardButton.textContent = 'Hide Leaderboard';
    await loadLeaderboard();
  });
  insightsButton.addEventListener('click', async () => {
    if (!insightsSection.hidden) {
      insightsSection.hidden = true;
      insightsButton.textContent = 'Monthly AI Insight';
      return;
    }
    insightsSection.hidden = false;
    insightsLoading.hidden = false;
    insightsText.textContent = '';
    insightsButton.textContent = 'Hide AI Insight';
    try {
      const response = await authorizedFetch('/api/expenses/insights/monthly');
      if (!response) return;
      const result = await parseResponse(response);
      if (!response.ok) {
        insightsText.textContent = result.message || 'Could not generate an expense insight.';
        return;
      }
      insightsText.textContent = result.insight;
    } catch {
      insightsText.textContent = 'Unable to connect to the server.';
    } finally {
      insightsLoading.hidden = true;
    }
  });

  async function initializeDashboard() {
    try {
      const response = await authorizedFetch('/api/auth/me');
      if (!response) return;
      const result = await parseResponse(response);
      if (!response.ok) {
        showMessage(dashboardMessage, result.message || 'Could not verify your account.', 'error');
        return;
      }
      document.getElementById('userGreeting').textContent = `Welcome, ${result.user.name}`;
      renderMembership(Boolean(result.user.isPremium));
      const query = new URLSearchParams(window.location.search);
      const orderId = query.get('order_id');
      if (query.get('cashfree_return') === '1' && orderId) {
        window.history.replaceState({}, document.title, window.location.pathname);
        await verifyPaymentOrder(orderId);
      }
      await loadExpenses();
    } catch {
      showMessage(dashboardMessage, 'Unable to verify your account. Check that the server is running.', 'error');
    }
  }

  initializeDashboard();
})();
