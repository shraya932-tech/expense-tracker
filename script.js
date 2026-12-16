(() => {
  const form = document.getElementById('expenseForm');
  if (!form) return;

  const tokenStorageKey = 'expenseTrackerToken';
  const dashboardMessage = document.getElementById('dashboardMessage');
  const expenseMessage = document.getElementById('expenseMessage');
  const descriptionInput = document.getElementById('expenseDescription');
  const noteInput = document.getElementById('expenseNote');
  const amountInput = document.getElementById('expenseAmount');
  const categoryInput = document.getElementById('expenseCategory');
  const submitButton = document.getElementById('expenseSubmit');
  const expenseList = document.getElementById('expenseList');
  const expensesLoading = document.getElementById('expensesLoading');
  const expensePagination = document.getElementById('expensePagination');
  const previousExpensePageButton = document.getElementById('previousExpensePage');
  const nextExpensePageButton = document.getElementById('nextExpensePage');
  const expensePageNumbers = document.getElementById('expensePageNumbers');
  const expensePageStatus = document.getElementById('expensePageStatus');
  const expenseRange = document.getElementById('expenseRange');
  const expensePageSizeSelect = document.getElementById('expensePageSize');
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
  const reportsButton = document.getElementById('reportsButton');
  const reportsSection = document.getElementById('reportsSection');
  const reportDateInput = document.getElementById('reportDate');
  const reportLoading = document.getElementById('reportLoading');
  const reportResults = document.getElementById('reportResults');
  const reportPeriodLabel = document.getElementById('reportPeriodLabel');
  const reportTransactionRows = document.getElementById('reportTransactionRows');
  const reportEmpty = document.getElementById('reportEmpty');
  const reportEmptyTitle = document.getElementById('reportEmptyTitle');
  const reportEmptyMessage = document.getElementById('reportEmptyMessage');
  const reportRecordCount = document.getElementById('reportRecordCount');
  const downloadReportButton = document.getElementById('downloadReportButton');
  const downloadReportLabel = document.getElementById('downloadReportLabel');
  const reportAccessNote = document.getElementById('reportAccessNote');
  const expensePageSizeStorageKey = 'expenseTrackerPageSize';
  const supportedExpensePageSizes = new Set([5, 10, 25, 50, 100]);
  function getSavedExpensePageSize() {
    try {
      const savedPageSize = window.localStorage.getItem(expensePageSizeStorageKey);
      const parsedPageSize = Number(savedPageSize);
      return String(parsedPageSize) === savedPageSize && supportedExpensePageSizes.has(parsedPageSize)
        ? parsedPageSize
        : 10;
    } catch {
      return 10;
    }
  }

  let expenses = [];
  let totalExpenseAmount = 0;
  let expensePageSize = getSavedExpensePageSize();
  let isLoadingExpenses = false;
  let expenseRequestId = 0;
  expensePageSizeSelect.value = String(expensePageSize);
  let pagination = {
    currentPage: 1,
    totalPages: 0,
    totalExpenses: 0,
    limit: expensePageSize,
    hasNextPage: false,
    hasPreviousPage: false,
    nextPage: null,
    previousPage: null
  };
  let reportExpenses = [];
  let reportDataReady = false;
  let reportDataFailed = false;
  let reportRequestId = 0;
  let isPremiumAccount = false;
  let reportPeriod = 'daily';
  let reportView = 'all';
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

  function renderExpensePagination() {
    const { currentPage, totalPages, totalExpenses, hasNextPage, hasPreviousPage } = pagination;
    const startExpense = totalExpenses === 0 ? 0 : (currentPage - 1) * expensePageSize + 1;
    const endExpense = Math.min(currentPage * expensePageSize, totalExpenses);
    expenseRange.textContent = `Showing ${startExpense}-${endExpense} of ${totalExpenses} expenses`;
    expensePagination.hidden = totalPages === 0;
    expensePageStatus.textContent = `Page ${currentPage} of ${totalPages}`;
    previousExpensePageButton.disabled = isLoadingExpenses || !hasPreviousPage;
    nextExpensePageButton.disabled = isLoadingExpenses || !hasNextPage;
    expensePageSizeSelect.disabled = isLoadingExpenses;

    expensePageNumbers.replaceChildren();
    const visiblePageCount = 5;
    const firstPage = Math.max(
      1,
      Math.min(currentPage - Math.floor(visiblePageCount / 2), totalPages - visiblePageCount + 1)
    );
    const lastPage = Math.min(totalPages, firstPage + visiblePageCount - 1);
    for (let page = firstPage; page <= lastPage; page += 1) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button button-outline button-small expense-page-number';
      button.textContent = String(page);
      button.disabled = isLoadingExpenses || page === currentPage;
      if (page === currentPage) button.setAttribute('aria-current', 'page');
      button.addEventListener('click', () => loadExpenses(page));
      expensePageNumbers.append(button);
    }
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
      const noteCell = document.createElement('td');
      noteCell.textContent = expense.note || '—';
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
      const editNoteButton = document.createElement('button');
      editNoteButton.type = 'button';
      editNoteButton.className = 'row-action';
      editNoteButton.textContent = 'Edit note';
      editNoteButton.setAttribute('aria-label', `Edit note for expense ${expense.id}`);
      editNoteButton.addEventListener('click', () => editExpenseNote(expense, editNoteButton));
      actionCell.append(editNoteButton);
      actionCell.append(deleteButton);
      row.append(idCell, amountCell, descriptionCell, noteCell, categoryCell, dateCell, actionCell);
      expenseList.append(row);
    }

    document.getElementById('totalExpenses').textContent = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: 'USD'
    }).format(totalExpenseAmount);
    document.getElementById('expenseCount').textContent =
      `${pagination.totalExpenses} ${pagination.totalExpenses === 1 ? 'entry' : 'entries'}`;
    emptyState.hidden = expenses.length > 0;
    renderExpensePagination();
    if (!reportsSection.hidden) renderFinancialReport();
  }

  function formatReportDateInput(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function getReportDate() {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(reportDateInput.value);
    if (!match) return null;
    const [, yearText, monthText, dayText] = match;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
      ? date
      : null;
  }

  function getReportRange() {
    const selectedDate = getReportDate();
    if (!selectedDate) return null;
    const start = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
    let end;
    if (reportPeriod === 'weekly') {
      const daysSinceMonday = (start.getDay() + 6) % 7;
      start.setDate(start.getDate() - daysSinceMonday);
      end = new Date(start);
      end.setDate(end.getDate() + 7);
    } else if (reportPeriod === 'monthly') {
      start.setDate(1);
      end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    } else {
      end = new Date(start);
      end.setDate(end.getDate() + 1);
    }
    return { start, end };
  }

  function getPeriodExpenses(range) {
    return reportExpenses
      .map((expense) => ({
        date: new Date(expense.createdAt),
        description: expense.description,
        category: expense.category,
        amount: Number(expense.amount),
        type: 'Expense'
      }))
      .filter((record) =>
        !Number.isNaN(record.date.getTime()) &&
        Number.isFinite(record.amount) &&
        record.date >= range.start &&
        record.date < range.end
      )
      .sort((left, right) => right.date - left.date);
  }

  function toCents(amount) {
    return Math.round(Number(amount) * 100);
  }

  function formatReportCurrency(cents) {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(cents / 100);
  }

  function renderFinancialReport() {
    if (reportsSection.hidden) return;
    if (reportDataFailed) {
      reportLoading.textContent = 'Could not load report data. Please check your connection and reload the dashboard.';
      reportLoading.hidden = false;
      reportResults.hidden = true;
      return;
    }
    if (!reportDataReady) {
      reportLoading.textContent = 'Loading report data…';
      reportLoading.hidden = false;
      reportResults.hidden = true;
      return;
    }

    reportLoading.hidden = true;
    reportResults.hidden = false;
    const range = getReportRange();
    if (!range) {
      reportPeriodLabel.textContent = 'Choose a valid date.';
      reportTransactionRows.replaceChildren();
      reportEmptyTitle.textContent = 'Choose a valid date';
      reportEmptyMessage.textContent = 'Select a date to view its report.';
      reportEmpty.hidden = false;
      reportRecordCount.textContent = '0 entries';
      return;
    }

    const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
    if (reportPeriod === 'daily') {
      reportPeriodLabel.textContent = formatter.format(range.start);
    } else if (reportPeriod === 'weekly') {
      const lastDay = new Date(range.end);
      lastDay.setDate(lastDay.getDate() - 1);
      reportPeriodLabel.textContent = `${formatter.format(range.start)} – ${formatter.format(lastDay)}`;
    } else {
      reportPeriodLabel.textContent = new Intl.DateTimeFormat(undefined, {
        month: 'long',
        year: 'numeric'
      }).format(range.start);
    }

    const periodRecords = getPeriodExpenses(range);
    const expenseTotal = periodRecords.reduce((sum, record) => sum + toCents(record.amount), 0);
    const incomeTotal = 0;
    document.getElementById('reportTotalIncome').textContent = formatReportCurrency(incomeTotal);
    document.getElementById('reportTotalExpenses').textContent = formatReportCurrency(expenseTotal);
    document.getElementById('reportNetBalance').textContent =
      formatReportCurrency(incomeTotal - expenseTotal);

    const visibleRecords = reportView === 'income' ? [] : periodRecords;
    reportTransactionRows.replaceChildren();
    for (const record of visibleRecords) {
      const row = document.createElement('tr');
      const dateCell = document.createElement('td');
      dateCell.textContent = formatter.format(record.date);
      const descriptionCell = document.createElement('td');
      descriptionCell.textContent = record.description || '—';
      const categoryCell = document.createElement('td');
      categoryCell.textContent = record.category || '—';
      const typeCell = document.createElement('td');
      const typeLabel = document.createElement('span');
      typeLabel.className = 'report-type report-type-expense';
      typeLabel.textContent = record.type;
      typeCell.append(typeLabel);
      const amountCell = document.createElement('td');
      amountCell.className = 'amount-cell report-expense-amount';
      amountCell.textContent = `−${formatReportCurrency(toCents(record.amount))}`;
      row.append(dateCell, descriptionCell, categoryCell, typeCell, amountCell);
      reportTransactionRows.append(row);
    }

    const hasRecords = visibleRecords.length > 0;
    reportEmpty.hidden = hasRecords;
    if (!hasRecords) {
      reportEmptyTitle.textContent = reportView === 'income'
        ? 'Income tracking is not available yet'
        : 'No transactions in this period';
      reportEmptyMessage.textContent = reportView === 'income'
        ? 'This app does not currently store income records.'
        : 'Try choosing another date or period.';
    }
    reportRecordCount.textContent =
      `${visibleRecords.length} ${visibleRecords.length === 1 ? 'entry' : 'entries'}`;
    downloadReportButton.disabled = !isPremiumAccount;
    downloadReportLabel.textContent = isPremiumAccount ? 'Download CSV' : 'Download Report · Premium';
    reportAccessNote.hidden = isPremiumAccount;
  }

  function escapeCsvField(value) {
    return `"${String(value ?? '').replaceAll('"', '""')}"`;
  }

  function downloadFinancialReport() {
    if (!isPremiumAccount) return;
    const range = getReportRange();
    if (!range) return;
    const records = reportView === 'income' ? [] : getPeriodExpenses(range);
    const rows = [
      ['Date', 'Description', 'Category', 'Amount', 'Type'],
      ...records.map((record) => [
        formatReportDateInput(record.date),
        record.description || '',
        record.category || '',
        (toCents(record.amount) / 100).toFixed(2),
        record.type
      ])
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(escapeCsvField).join(',')).join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `expense-report-${reportPeriod}-${reportView}-${reportDateInput.value}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 0);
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

  async function loadExpenses(page = 1) {
    const requestId = ++expenseRequestId;
    isLoadingExpenses = true;
    expensesLoading.hidden = false;
    emptyState.hidden = true;
    renderExpensePagination();
    try {
      const response = await authorizedFetch(
        `/api/expenses?page=${encodeURIComponent(page)}&limit=${encodeURIComponent(expensePageSize)}`
      );
      if (!response || requestId !== expenseRequestId) return false;
      const result = await parseResponse(response);
      if (requestId !== expenseRequestId) return false;
      if (!response.ok) {
        showMessage(dashboardMessage, result.message || 'Could not load expenses.', 'error');
        return false;
      }
      if (
        !Array.isArray(result.expenses) ||
        !result.pagination ||
        result.pagination.limit !== expensePageSize ||
        typeof result.totalAmount !== 'string' ||
        !Number.isFinite(Number(result.totalAmount))
      ) {
        throw new Error('The server returned invalid expense pagination data.');
      }
      expenses = result.expenses;
      totalExpenseAmount = Number(result.totalAmount);
      pagination = result.pagination;
      renderExpenses();
      return true;
    } catch (error) {
      if (requestId !== expenseRequestId) return false;
      showMessage(
        dashboardMessage,
        error.message === 'The server returned invalid expense pagination data.'
          ? error.message
          : 'Unable to connect to the server. Please try again.',
        'error'
      );
      return false;
    } finally {
      if (requestId === expenseRequestId) {
        isLoadingExpenses = false;
        expensesLoading.hidden = true;
        renderExpensePagination();
      }
    }
  }

  async function loadReportExpenses() {
    const range = getReportRange();
    if (!range) {
      reportDataReady = true;
      reportDataFailed = false;
      renderFinancialReport();
      return;
    }

    const requestId = ++reportRequestId;
    reportDataReady = false;
    reportDataFailed = false;
    renderFinancialReport();
    try {
      const start = Math.floor(range.start.getTime() / 1000);
      const end = Math.floor(range.end.getTime() / 1000);
      const response = await authorizedFetch(`/api/expenses/report?start=${start}&end=${end}`);
      if (!response || requestId !== reportRequestId) return;
      const result = await parseResponse(response);
      if (!response.ok) {
        throw new Error(result.message || 'Could not load report data.');
      }
      if (!Array.isArray(result.expenses)) {
        throw new Error('The server returned invalid report data.');
      }
      reportExpenses = result.expenses;
      reportDataReady = true;
      renderFinancialReport();
    } catch {
      if (requestId !== reportRequestId) return;
      reportDataFailed = true;
      reportDataReady = true;
      renderFinancialReport();
    }
  }

  function renderMembership(isPremium) {
    isPremiumAccount = Boolean(isPremium);
    premiumStatus.textContent = isPremium ? 'Premium membership active' : 'Unlock Premium membership';
    premiumButton.hidden = isPremium;
    premiumNotice.hidden = !isPremium;
    if (!reportsSection.hidden) renderFinancialReport();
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
      await loadExpenses(pagination.currentPage);
      if (!reportsSection.hidden) await loadReportExpenses();
      showMessage(expenseMessage, result.message || 'Expense deleted successfully.', 'success');
      if (!leaderboardSection.hidden) await loadLeaderboard();
    } catch {
      button.disabled = false;
      showMessage(expenseMessage, 'Unable to connect to the server. Please try again.', 'error');
    }
  }

  async function editExpenseNote(expense, button) {
    const enteredNote = window.prompt('Edit note', expense.note || '');
    if (enteredNote === null) return;

    const note = enteredNote.trim();
    if (note.length > 500) {
      showMessage(expenseMessage, 'Enter a note of up to 500 characters.', 'error');
      return;
    }

    button.disabled = true;
    try {
      const response = await authorizedFetch(`/api/expenses/${encodeURIComponent(expense.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note })
      });
      if (!response) return;
      const result = await parseResponse(response);
      if (!response.ok) {
        showMessage(expenseMessage, result.message || 'Could not update the expense note.', 'error');
        button.disabled = false;
        return;
      }

      await loadExpenses(pagination.currentPage);
      showMessage(expenseMessage, result.message || 'Expense note updated successfully.', 'success');
    } catch {
      button.disabled = false;
      showMessage(expenseMessage, 'Unable to connect to the server. Please try again.', 'error');
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    expenseMessage.hidden = true;
    const description = descriptionInput.value.trim();
    const note = noteInput.value.trim();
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
        body: JSON.stringify({ amount: amount.toFixed(2), description, note, category })
      });
      if (!response) return;
      const result = await parseResponse(response);
      if (!response.ok) {
        showMessage(expenseMessage, result.message || 'Could not add the expense.', 'error');
        return;
      }
      await loadExpenses(1);
      if (!reportsSection.hidden) await loadReportExpenses();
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
  previousExpensePageButton.addEventListener('click', () => {
    if (pagination.hasPreviousPage) loadExpenses(pagination.previousPage);
  });
  nextExpensePageButton.addEventListener('click', () => {
    if (pagination.hasNextPage) loadExpenses(pagination.nextPage);
  });
  expensePageSizeSelect.addEventListener('change', () => {
    const selectedPageSize = Number(expensePageSizeSelect.value);
    if (!supportedExpensePageSizes.has(selectedPageSize)) {
      expensePageSizeSelect.value = String(expensePageSize);
      showMessage(expenseMessage, 'Choose a supported number of expenses per page.', 'error');
      return;
    }

    expensePageSize = selectedPageSize;
    try {
      window.localStorage.setItem(expensePageSizeStorageKey, String(expensePageSize));
    } catch {
      showMessage(expenseMessage, 'The page size could not be saved in this browser.', 'error');
    }
    loadExpenses(1);
  });
  premiumButton.addEventListener('click', buyPremiumMembership);
  reportsButton.addEventListener('click', () => {
    const isOpening = reportsSection.hidden;
    reportsSection.hidden = !isOpening;
    reportsButton.setAttribute('aria-expanded', String(isOpening));
    reportsButton.textContent = isOpening ? 'Hide Reports' : 'Financial Reports';
    if (isOpening) {
      loadReportExpenses();
      reportsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
  document.querySelectorAll('[data-report-period]').forEach((button) => {
    button.addEventListener('click', () => {
      reportPeriod = button.dataset.reportPeriod;
      document.querySelectorAll('[data-report-period]').forEach((tab) => {
        tab.setAttribute('aria-pressed', String(tab === button));
      });
      if (!reportsSection.hidden) loadReportExpenses();
    });
  });
  document.querySelectorAll('[data-report-view]').forEach((button) => {
    button.addEventListener('click', () => {
      reportView = button.dataset.reportView;
      document.querySelectorAll('[data-report-view]').forEach((tab) => {
        tab.setAttribute('aria-pressed', String(tab === button));
      });
      renderFinancialReport();
    });
  });
  reportDateInput.addEventListener('change', loadReportExpenses);
  downloadReportButton.addEventListener('click', downloadFinancialReport);
  reportDateInput.value = formatReportDateInput(new Date());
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
