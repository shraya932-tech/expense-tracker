document.getElementById('expenseForm').addEventListener('submit', function(e) {
  e.preventDefault();

  const amount = document.getElementById('expenseAmount').value;
  const description = document.getElementById('expenseDescription').value;
  const category = document.getElementById('expenseCategory').value;

  const expenseObj = {
    amount: amount,
    description: description,
    category: category
  };

  // Generate unique key for localStorage
  const key = `${description} - ${category}`;

  // Save to LocalStorage as JSON String
  localStorage.setItem(key, JSON.stringify(expenseObj));

  // Render on UI
  showExpenseOnScreen(expenseObj, key);

  // Clear Form Fields
  document.getElementById('expenseForm').reset();
});

function showExpenseOnScreen(expenseObj, key) {
  const expenseList = document.getElementById('expenseList');

  const li = document.createElement('li');
  li.className = 'list-group-item d-flex justify-content-between align-items-center my-1 shadow-sm';
  li.id = key;

  li.innerHTML = `
    <span>${expenseObj.amount} - ${expenseObj.category} - ${expenseObj.description}</span>
    <div>
      <button class="btn btn-danger btn-sm me-2 delete-btn">Delete Expense</button>
      <button class="btn btn-secondary btn-sm edit-btn">Edit Expense</button>
    </div>
  `;

  // Delete Expense Logic
  li.querySelector('.delete-btn').addEventListener('click', function() {
    localStorage.removeItem(key);
    expenseList.removeChild(li);
  });

  // Edit Expense Logic
  li.querySelector('.edit-btn').addEventListener('click', function() {
    // Fill inputs with current data for editing
    document.getElementById('expenseAmount').value = expenseObj.amount;
    document.getElementById('expenseDescription').value = expenseObj.description;
    document.getElementById('expenseCategory').value = expenseObj.category;

    // Remove old record from LocalStorage and UI
    localStorage.removeItem(key);
    expenseList.removeChild(li);
  });

  expenseList.appendChild(li);
}