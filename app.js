/* ═══════════════════════════════════════════════════
   SpendSmart – app.js
   Covers: Arrays, Objects, JSON, localStorage,
   DOM manipulation, Events, Arrow functions,
   Promises, Async/Await, Fetch API, Error handling,
   Destructuring, Array methods, jQuery, Chart.js
   ═══════════════════════════════════════════════════ */

"use strict";

// ────────────────────────────────────────────────
// 1. STATE — expenses array (array of objects)
// ────────────────────────────────────────────────
let expenses = [];
let deleteTargetId = null;
let editTargetId   = null;
let searchQuery    = "";        // live search term
let searchDebounce = null;      // debounce timer handle

// Global Object to track explicit instances of Chart.js elements
const charts = {
  pie: null,
  bar: null,
  line: null
};

const CATEGORY_EMOJI = {
  Food: "🍛", Transport: "🚌", Books: "📚",
  Entertainment: "🎮", Health: "💊", Clothing: "👕", Other: "📦"
};

const VALID_CATEGORIES = new Set(Object.keys(CATEGORY_EMOJI));

// ────────────────────────────────────────────────
// 2. CACHED DOM ELEMENTS
//    Single lookup per element, reused everywhere.
// ────────────────────────────────────────────────
const elements = {
  // Navbar
  themeToggle:   document.getElementById("themeToggle"),
  usdRate:       document.getElementById("usdRate"),

  // Summary cards
  totalSpent:     document.getElementById("totalSpent"),
  highestExpense: document.getElementById("highestExpense"),
  entryCount:     document.getElementById("entryCount"),

  // Add-expense form
  expDesc:       document.getElementById("expDesc"),
  expAmount:     document.getElementById("expAmount"),
  expCategory:   document.getElementById("expCategory"),
  expDate:       document.getElementById("expDate"),
  addBtn:        document.getElementById("addBtn"),
  descError:     document.getElementById("descError"),
  amountError:   document.getElementById("amountError"),
  categoryError: document.getElementById("categoryError"),

  // Category breakdown
  categoryBreakdown: document.getElementById("categoryBreakdown"),

  // Expense table
  expenseTableBody: document.getElementById("expenseTableBody"),
  emptyState:       document.getElementById("emptyState"),
  emptyStateText:   document.getElementById("emptyStateText"),
  filterCategory:   document.getElementById("filterCategory"),
  sortBy:           document.getElementById("sortBy"),
  clearAllBtn:      document.getElementById("clearAllBtn"),

  // Delete modal
  deleteModal:      document.getElementById("deleteModal"),
  deleteItemName:   document.getElementById("deleteItemName"),
  confirmDeleteBtn: document.getElementById("confirmDeleteBtn"),

  // Edit modal
  editModal:         document.getElementById("editModal"),
  editDesc:          document.getElementById("editDesc"),
  editAmount:        document.getElementById("editAmount"),
  editCategory:      document.getElementById("editCategory"),
  editDate:          document.getElementById("editDate"),
  confirmEditBtn:    document.getElementById("confirmEditBtn"),
  editDescError:     document.getElementById("editDescError"),
  editAmountError:   document.getElementById("editAmountError"),
  editCategoryError: document.getElementById("editCategoryError"),
  editDateError:     document.getElementById("editDateError"),

  // Toast
  toastMsg:  document.getElementById("toastMsg"),
  toastText: document.getElementById("toastText"),

  // Live search
  searchInput: document.getElementById("searchInput"),
  searchClear: document.getElementById("searchClear")
};

// Form field groups, built from cached elements (no repeated lookups)
const FORM_FIELDS = {
  add: {
    desc: elements.expDesc, amount: elements.expAmount, category: elements.expCategory,
    descErr: elements.descError, amtErr: elements.amountError, catErr: elements.categoryError
  },
  edit: {
    desc: elements.editDesc, amount: elements.editAmount, category: elements.editCategory, date: elements.editDate,
    descErr: elements.editDescError, amtErr: elements.editAmountError,
    catErr: elements.editCategoryError, dateErr: elements.editDateError
  }
};

// ────────────────────────────────────────────────
// 3. LOAD FROM localStorage (JSON.parse)
// ────────────────────────────────────────────────
const isValidId = (id) => typeof id === "string" && id.length > 0;

const sanitizeExpense = (item) => {
  if (!item || typeof item !== "object") return null;

  const desc = typeof item.desc === "string" ? item.desc.trim() : "";
  const amount = Number(item.amount);
  const category = VALID_CATEGORIES.has(item.category) ? item.category : null;
  const date =
    typeof item.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
      ? item.date
      : getLocalDateString();

  // Accept legacy numeric ids (older saved data) and modern UUID strings alike.
  let id = item.id;
  if (typeof id === "number" && Number.isFinite(id) && id > 0) {
    id = String(id);
  }

  if (!desc || desc.length < 2 || !Number.isFinite(amount) || amount <= 0 || !category) return null;
  if (!isValidId(id)) return null;

  return { id, desc, amount, category, date };
};

const loadFromStorage = () => {
  try {
    const raw = localStorage.getItem("spendsmart_expenses");
    const parsed = raw ? JSON.parse(raw) : [];

    if (!Array.isArray(parsed)) {
      expenses = [];
      saveToStorage();
      return;
    }

    const cleaned = parsed.map(sanitizeExpense).filter(Boolean);
    const seenIds = new Set();
    let idsFixed = false;

    expenses = cleaned.map((expense) => {
      if (seenIds.has(expense.id)) {
        idsFixed = true;
        return { ...expense, id: crypto.randomUUID() };
      }
      seenIds.add(expense.id);
      return expense;
    });

    if (cleaned.length !== parsed.length || idsFixed) {
      saveToStorage();
    }
  } catch (err) {
    console.error("Storage read error:", err);
    expenses = [];
  }
};

// ────────────────────────────────────────────────
// 4. SAVE TO localStorage (JSON.stringify)
// ────────────────────────────────────────────────
const saveToStorage = () => {
  try {
    localStorage.setItem("spendsmart_expenses", JSON.stringify(expenses));
  } catch (err) {
    console.error("Storage write error:", err);
  }
};

// ────────────────────────────────────────────────
// 5. VALIDATION HELPERS
// ────────────────────────────────────────────────
const setFieldError = (fieldEl, errorEl, message) => {
  fieldEl.classList.add("is-invalid");
  errorEl.textContent = message;
  errorEl.style.display = "block";
};

const clearFieldError = (fieldEl, errorEl) => {
  fieldEl.classList.remove("is-invalid");
  errorEl.style.display = "none";
  errorEl.textContent = "";
};

const validateForm = (desc, amount, category, formKey = "add", date = null) => {
  let valid = true;
  const f = FORM_FIELDS[formKey];

  const checks = [
    { field: f.desc, error: f.descErr },
    { field: f.amount, error: f.amtErr },
    { field: f.category, error: f.catErr }
  ];
  if (formKey === "edit") checks.push({ field: f.date, error: f.dateErr });

  // Reset all fields before re-validating
  checks.forEach(({ field, error }) => clearFieldError(field, error));

  if (!desc.trim() || desc.trim().length < 2) {
    setFieldError(f.desc, f.descErr, "Description must be at least 2 characters.");
    valid = false;
  }

  const parsedAmt = parseFloat(amount);
  if (isNaN(parsedAmt) || parsedAmt <= 0) {
    setFieldError(f.amount, f.amtErr, "Enter a valid amount greater than 0.");
    valid = false;
  }

  if (!category) {
    setFieldError(f.category, f.catErr, "Please select a category.");
    valid = false;
  }

  if (formKey === "edit" && !date) {
    setFieldError(f.date, f.dateErr, "Please select a date.");
    valid = false;
  }

  return valid;
};

// ────────────────────────────────────────────────
// 6. ADD EXPENSE
// ────────────────────────────────────────────────
const addExpense = () => {
  const desc     = elements.expDesc.value;
  const amount   = elements.expAmount.value;
  const category = elements.expCategory.value;
  const date     = elements.expDate.value || getLocalDateString();

  if (!validateForm(desc, amount, category)) return;

  const newExpense = {
    id:       crypto.randomUUID(),
    desc:     desc.trim(),
    amount:   parseFloat(amount),
    category,
    date
  };

  expenses.push(newExpense);
  saveToStorage();
  renderAll();
  clearForm();
  showToast(`"${newExpense.desc}" added!`, "success");
};

// ────────────────────────────────────────────────
// 7. DELETE EXPENSE
// ────────────────────────────────────────────────
const requestDelete = (id) => {
  deleteTargetId = id;
  const expense = expenses.find(e => e.id === id);
  if (expense) {
    elements.deleteItemName.textContent = `"${expense.desc}"`;
  }
  showModal(elements.deleteModal);
};

const showModal = (modalEl) => {
  bootstrap.Modal.getOrCreateInstance(modalEl).show();
};

const hideModal = (modalEl) => {
  bootstrap.Modal.getInstance(modalEl)?.hide();
};

elements.confirmDeleteBtn.addEventListener("click", () => {
  if (deleteTargetId === null) return;
  expenses = expenses.filter(e => e.id !== deleteTargetId);
  saveToStorage();
  renderAll();
  hideModal(elements.deleteModal);
  showToast("Expense deleted.", "danger");
  deleteTargetId = null;
});

// ────────────────────────────────────────────────
// 8. EDIT EXPENSE
// ────────────────────────────────────────────────
const EDIT_FIELD_GROUP = [
  { field: elements.editDesc, error: elements.editDescError },
  { field: elements.editAmount, error: elements.editAmountError },
  { field: elements.editCategory, error: elements.editCategoryError },
  { field: elements.editDate, error: elements.editDateError }
];

const requestEdit = (id) => {
  editTargetId = id;
  const expense = expenses.find(e => e.id === id);
  // Guard against missing expense — destructuring undefined throws a runtime error
  if (!expense) {
    showToast("Expense not found.", "danger");
    editTargetId = null;
    return;
  }

  const { desc, amount, category, date } = expense;
  elements.editDesc.value     = desc;
  elements.editAmount.value   = amount;
  elements.editCategory.value = category;
  elements.editDate.value     = date;

  EDIT_FIELD_GROUP.forEach(({ field, error }) => clearFieldError(field, error));

  showModal(elements.editModal);
};

elements.confirmEditBtn.addEventListener("click", () => {
  if (editTargetId === null) return;
  const desc     = elements.editDesc.value;
  const amount   = elements.editAmount.value;
  const category = elements.editCategory.value;
  const date     = elements.editDate.value;

  if (!validateForm(desc, amount, category, "edit", date)) return;

  const trimmedDesc = desc.trim();
  const parsedAmt   = parseFloat(amount);

  expenses = expenses.map(e =>
    e.id === editTargetId ? { ...e, desc: trimmedDesc, amount: parsedAmt, category, date } : e
  );

  saveToStorage();
  renderAll();
  hideModal(elements.editModal);
  showToast("Expense updated!", "success");
  editTargetId = null;
});

// ────────────────────────────────────────────────
// 9. CLEAR ALL
// ────────────────────────────────────────────────
elements.clearAllBtn.addEventListener("click", () => {
  if (expenses.length === 0) { showToast("Nothing to clear!", "danger"); return; }
  if (!confirm("Delete ALL expenses? This cannot be undone.")) return;
  expenses = [];
  // Reset search state so empty state message is correct
  searchQuery = "";
  elements.searchInput.value = "";
  elements.searchClear.style.display = "none";
  saveToStorage();
  renderAll();
  showToast("All expenses cleared.", "danger");
});

// ────────────────────────────────────────────────
// 10. RENDER EXPENSE TABLE — DOM manipulation
// ────────────────────────────────────────────────
const getFilteredSorted = () => {
  const filterVal = elements.filterCategory.value;
  const sortVal   = elements.sortBy.value;
  const q         = searchQuery.trim().toLowerCase();

  let list = filterVal === "all" ? [...expenses] : expenses.filter(e => e.category === filterVal);

  // Apply live search across description and category
  if (q) {
    list = list.filter(e =>
      e.desc.toLowerCase().includes(q) ||
      e.category.toLowerCase().includes(q)
    );
  }

  list.sort((a, b) => {
    if (sortVal === "newest")  return b.date.localeCompare(a.date) || b.id.localeCompare(a.id);
    if (sortVal === "oldest")  return a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
    if (sortVal === "highest") return b.amount - a.amount;
    if (sortVal === "lowest")  return a.amount - b.amount;
    return 0;
  });

  return list;
};

const buildExpenseRow = (expense, serial) => {
  const { id, desc, amount, category, date } = expense;
  const emoji = CATEGORY_EMOJI[category] || "📦";
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td><span class="serial-num">${serial}</span></td>
    <td>${escapeHTML(desc)}</td>
    <td><span class="cat-pill">${emoji} ${category}</span></td>
    <td>${formatDate(date)}</td>
    <td class="amount-cell">₹${amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
    <td>
      <button type="button" class="btn-row-edit me-1" data-action="edit" data-id="${id}" aria-label="Edit item expense row targeting ${escapeHTML(desc)}"><i class="bi bi-pencil" aria-hidden="true"></i></button>
      <button type="button" class="btn-row-del" data-action="delete" data-id="${id}" aria-label="Delete item expense row targeting ${escapeHTML(desc)}"><i class="bi bi-trash3" aria-hidden="true"></i></button>
    </td>
  `;
  return tr;
};

const updateEmptyStateMessage = (filterVal) => {
  const q = searchQuery.trim();
  if (expenses.length === 0) {
    elements.emptyStateText.innerHTML = "No expenses yet.<br/>Start tracking above!";
  } else if (q) {
    elements.emptyStateText.innerHTML = `No results for <strong>"${escapeHTML(q)}"</strong>.<br/>Try a different search term.`;
  } else if (filterVal !== "all") {
    elements.emptyStateText.innerHTML = `No expenses in <strong>${escapeHTML(filterVal)}</strong>.<br/>Try another filter.`;
  } else {
    elements.emptyStateText.textContent = "No expenses match your current view.";
  }
};

const renderTable = () => {
  const filterVal = elements.filterCategory.value;
  const list = getFilteredSorted();

  elements.expenseTableBody.innerHTML = "";

  if (list.length === 0) {
    updateEmptyStateMessage(filterVal);
    elements.emptyState.style.display = "flex";
    return;
  }
  elements.emptyState.style.display = "none";

  const fragment = document.createDocumentFragment();
  list.forEach((expense, index) => {
    fragment.appendChild(buildExpenseRow(expense, index + 1));
  });
  elements.expenseTableBody.appendChild(fragment);
};

// ────────────────────────────────────────────────
// 11. RENDER SUMMARY CARDS — Array reduce
// ────────────────────────────────────────────────
const formatRupees = (value, options = { minimumFractionDigits: 2 }) =>
  `₹${value.toLocaleString("en-IN", options)}`;

const renderSummary = () => {
  const total   = expenses.reduce((acc, e) => acc + e.amount, 0);
  const highest = expenses.length ? Math.max(...expenses.map(e => e.amount)) : 0;

  elements.totalSpent.textContent     = formatRupees(total);
  elements.highestExpense.textContent = formatRupees(highest);
  elements.entryCount.textContent     = expenses.length;
};

// ────────────────────────────────────────────────
// 12. RENDER CATEGORY BREAKDOWN TEXT BARS
// ────────────────────────────────────────────────
const renderBreakdown = () => {
  if (expenses.length === 0) {
    elements.categoryBreakdown.innerHTML = `<p class="text-muted-custom small">No data yet. Add some expenses!</p>`;
    return;
  }

  const totals = expenses.reduce((acc, { category, amount }) => {
    acc[category] = (acc[category] || 0) + amount;
    return acc;
  }, {});

  const grandTotal = Object.values(totals).reduce((a, b) => a + b, 0);
  const sorted = Object.entries(totals).sort((a, b) => b[1] - a[1]);

  elements.categoryBreakdown.innerHTML = sorted.map(([cat, amt]) => {
    const pct   = grandTotal > 0 ? ((amt / grandTotal) * 100).toFixed(1) : 0;
    const emoji = CATEGORY_EMOJI[cat] || "📦";
    return `
      <div class="cat-bar-row">
        <span class="cat-bar-label">${emoji} ${cat}</span>
        <div class="cat-bar-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${cat} category usage tracking percent bounds">
          <div class="cat-bar-fill" style="width: ${pct}%"></div>
        </div>
        <span class="cat-bar-amount">${formatRupees(amt, { maximumFractionDigits: 0 })}</span>
      </div>
    `;
  }).join("");
};

// ────────────────────────────────────────────────
// 12B. RENDER INTERACTIVE VISUAL CHARTS (Chart.js)
// ────────────────────────────────────────────────
const renderCharts = () => {
  // Capture dynamic variables matching functional states cleanly
  const styleStyles = getComputedStyle(document.documentElement);
  const accentColor = styleStyles.getPropertyValue('--accent').trim() || '#f5a623';
  const textColor   = styleStyles.getPropertyValue('--text-primary').trim() || '#e8eaf0';
  const borderColor = styleStyles.getPropertyValue('--border').trim() || '#2a3350';
  const panelColor  = styleStyles.getPropertyValue('--bg-panel').trim() || '#1c2233';

  // Fallback structural datasets loops if array parameters drop empty
  if (expenses.length === 0) {
    Object.keys(charts).forEach(key => {
      if (charts[key]) {
        charts[key].destroy();
        charts[key] = null;
      }
    });
    return;
  }

  // A. PIE CHART DATA (Spending distribution by functional categories)
  const categoryTotals = expenses.reduce((acc, { category, amount }) => {
    acc[category] = (acc[category] || 0) + amount;
    return acc;
  }, {});

  const pieLabels = Object.keys(categoryTotals);
  const pieData = Object.values(categoryTotals);
  const pieColors = [
    '#f5a623', '#4caf82', '#e05c5c', '#3a86ff', '#8338ec', '#ff006e', '#00f5d4'
  ];

  if (charts.pie) charts.pie.destroy();
  const ctxPie = document.getElementById('categoryPieChart').getContext('2d');
  charts.pie = new Chart(ctxPie, {
    type: 'pie',
    data: {
      labels: pieLabels,
      datasets: [{
        data: pieData,
        backgroundColor: pieColors.slice(0, pieLabels.length),
        borderWidth: 1,
        borderColor: panelColor
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: textColor, font: { family: 'DM Sans' } } }
      }
    }
  });

  // B. BAR CHART DATA (Monthly Accumulations Tracking)
  const monthlyTotals = expenses.reduce((acc, { date, amount }) => {
    if (!date) return acc;
    const parts = date.split('-');
    const yearMonth = `${parts[0]}-${parts[1]}`; // YYYY-MM
    acc[yearMonth] = (acc[yearMonth] || 0) + amount;
    return acc;
  }, {});

  // Sort months chronologically
  const sortedMonths = Object.keys(monthlyTotals).sort();
  const barData = sortedMonths.map(m => monthlyTotals[m]);
  const barLabels = sortedMonths.map(m => {
    const [y, mIdx] = m.split('-');
    const monthsName = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    return `${monthsName[parseInt(mIdx, 10) - 1]} ${y}`;
  });

  if (charts.bar) charts.bar.destroy();
  const ctxBar = document.getElementById('monthlyBarChart').getContext('2d');
  charts.bar = new Chart(ctxBar, {
    type: 'bar',
    data: {
      labels: barLabels,
      datasets: [{
        label: 'Monthly Total (₹)',
        data: barData,
        backgroundColor: accentColor,
        borderRadius: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false }
      },
      scales: {
        x: { grid: { color: borderColor }, ticks: { color: textColor } },
        y: { grid: { color: borderColor }, ticks: { color: textColor } }
      }
    }
  });

  // C. LINE CHART DATA (Chronological Timeline Sequence Progression Track)
  const timelineTotals = expenses.reduce((acc, { date, amount }) => {
    acc[date] = (acc[date] || 0) + amount;
    return acc;
  }, {});

  const sortedDates = Object.keys(timelineTotals).sort();
  const lineLabels = sortedDates.map(d => formatDate(d));
  const lineData = sortedDates.map(d => timelineTotals[d]);

  if (charts.line) charts.line.destroy();
  const ctxLine = document.getElementById('trendLineChart').getContext('2d');
  charts.line = new Chart(ctxLine, {
    type: 'line',
    data: {
      labels: lineLabels,
      datasets: [{
        label: 'Daily Spending (₹)',
        data: lineData,
        borderColor: '#4caf82',
        backgroundColor: 'rgba(76, 175, 130, 0.1)',
        fill: true,
        tension: 0.2,
        pointBackgroundColor: '#4caf82'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { color: textColor } },
        y: { grid: { color: borderColor }, ticks: { color: textColor } }
      }
    }
  });
};

// ────────────────────────────────────────────────
// 13. RENDER ALL
// ────────────────────────────────────────────────
const renderAll = () => {
  renderTable();
  renderSummary();
  renderBreakdown();
  renderCharts();
};

// ────────────────────────────────────────────────
// 14. FORM EVENTS
// ────────────────────────────────────────────────
elements.addBtn.addEventListener("click", addExpense);

// Allow Enter key on form
elements.expAmount.addEventListener("keydown", (e) => {
  if (e.key === "Enter") addExpense();
});

elements.filterCategory.addEventListener("change", renderTable);
elements.sortBy.addEventListener("change", renderTable);

// ── LIVE SEARCH ──
const handleSearchInput = () => {
  searchQuery = elements.searchInput.value;
  // Show/hide clear button
  elements.searchClear.style.display = searchQuery.length > 0 ? "flex" : "none";
  // Debounce: wait 200 ms after user stops typing before re-rendering
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(renderTable, 200);
};

elements.searchInput.addEventListener("input", handleSearchInput);

elements.searchClear.addEventListener("click", () => {
  elements.searchInput.value = "";
  searchQuery = "";
  elements.searchClear.style.display = "none";
  elements.searchInput.focus();
  renderTable();
});

// ────────────────────────────────────────────────
// 15. CLEAR FORM
// ────────────────────────────────────────────────
const clearForm = () => {
  elements.expDesc.value     = "";
  elements.expAmount.value   = "";
  elements.expCategory.value = "";
  elements.expDate.value     = getLocalDateString();
};

// ────────────────────────────────────────────────
// 16. TOAST
// ────────────────────────────────────────────────
const showToast = (message, type = "success") => {
  elements.toastText.textContent = message;
  elements.toastMsg.classList.remove("toast-success", "toast-danger");
  elements.toastMsg.classList.add(`toast-${type}`);

  // Let Bootstrap Toast manage the "show" class
  const toastInstance = bootstrap.Toast.getOrCreateInstance(elements.toastMsg, { delay: 2500 });
  toastInstance.show();
};

// ────────────────────────────────────────────────
// 17. THEME TOGGLE
// ────────────────────────────────────────────────
const applyTheme = (theme) => {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("spendsmart_theme", theme);
  const icon = elements.themeToggle.querySelector("i");
  icon.className = theme === "dark" ? "bi bi-moon-stars-fill" : "bi bi-sun-fill";
  
  // Refresh graph visuals configuration profiles matches changed palettes colors values smoothly
  if (expenses.length > 0) {
    renderCharts();
  }
};

elements.themeToggle.addEventListener("click", () => {
  const current = document.documentElement.getAttribute("data-theme") || "dark";
  applyTheme(current === "dark" ? "light" : "dark");
});

// ────────────────────────────────────────────────
// 18. FETCH API — Async/Await
//     Fetches USD→INR rate from open exchange API
// ────────────────────────────────────────────────
const fetchCurrencyRate = async () => {
  try {
    const response = await fetch("https://api.exchangerate-api.com/v4/latest/USD");
    if (!response.ok) throw new Error(`HTTP error: ${response.status}`);
    const data = await response.json();
    const rate = data.rates?.INR;
    if (rate) {
      elements.usdRate.textContent = `1 USD = ₹${rate.toFixed(2)}`;
    } else {
      throw new Error("INR rate not found");
    }
  } catch (err) {
    console.warn("Currency fetch failed:", err.message);
    elements.usdRate.textContent = "Rate unavailable";
  }
};

// ────────────────────────────────────────────────
// 19. UTILITY FUNCTIONS
// ────────────────────────────────────────────────
const escapeHTML = (str) => {
  const div = document.createElement("div");
  div.appendChild(document.createTextNode(str));
  return div.innerHTML;
};

const formatDate = (dateStr) => {
  if (!dateStr) return "—";
  try {
    const [y, m, d] = dateStr.split("-");
    const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    return `${d} ${months[parseInt(m, 10) - 1]} ${y}`;
  } catch {
    return dateStr;
  }
};

// Local calendar date — toISOString() uses UTC and can pick the wrong day in India (UTC+5:30)
const getLocalDateString = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

// ────────────────────────────────────────────────
// 20. TABLE ROW ACTIONS — event delegation (one listener for all rows)
// ────────────────────────────────────────────────
const bindTableActions = () => {
  elements.expenseTableBody.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const { id, action } = btn.dataset;
    if (action === "edit") requestEdit(id);
    if (action === "delete") requestDelete(id);
  });
};

// ────────────────────────────────────────────────
// 21. INIT
// ────────────────────────────────────────────────
const init = () => {
  // Set today's date as default (local timezone)
  elements.expDate.value = getLocalDateString();

  bindTableActions();

  elements.deleteModal.addEventListener("hidden.bs.modal", () => {
    deleteTargetId = null;
  });
  elements.editModal.addEventListener("hidden.bs.modal", () => {
    editTargetId = null;
  });

  // Theme: applied on DOM ready (no longer dependent on jQuery)
  const savedTheme = localStorage.getItem("spendsmart_theme") || "dark";
  applyTheme(savedTheme);

  // Load data
  loadFromStorage();
  renderAll();

  // Fetch live currency rate (Async/Await + Fetch API)
  fetchCurrencyRate();
};

// Run on DOM ready
document.addEventListener("DOMContentLoaded", init);