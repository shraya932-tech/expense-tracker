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
  let expenses = [];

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
    if (!Number.isFinite(amount) || amount <= 0 || !description || !category) {
      showMessage(expenseMessage, 'Enter a positive amount, a description, and a category.', 'error');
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
      showMessage(expenseMessage, result.message || 'Expense added successfully.', 'success');
    } catch {
      showMessage(expenseMessage, 'Unable to connect to the server. Please try again.', 'error');
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = 'Add expense';
    }
  });

  logoutButton.addEventListener('click', () => {
    sessionStorage.removeItem(tokenStorageKey);
    window.location.replace('login.html');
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
      await loadExpenses();
    } catch {
      showMessage(dashboardMessage, 'Unable to verify your account. Check that the server is running.', 'error');
    }
  }

  initializeDashboard();
})();
