(function () {
  const $  = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);

  const BRANCHES   = ['Некст', 'Ровесник', 'Спарта', 'Волжский'];
  const AGE_RANGES = { 'Старшая': [13, 18], 'Младшая': [7, 12] };
  const NAME_RE    = /^[А-Яа-яЁёA-Za-z\-\s]+$/;
  const PHONE_RE   = /^8\d{10}$/;

  const COLUMNS = [
    { key: 'comments',    label: 'Комментарии',       type: 'text' },
    { key: 'branch',      label: 'Филиал',            type: 'select', options: BRANCHES },
    { key: 'age_group',   label: 'Возрастная группа', type: 'select', options: ['Старшая', 'Младшая'] },
    { key: 'child_name',  label: 'Имя ребенка',       type: 'text' },
    { key: 'child_age',   label: 'Возраст ученика',   type: 'text' },
    { key: 'parent_name', label: 'Имя родителя',      type: 'text' },
    { key: 'parent_phone',label: 'Телефон родителя',  type: 'text' },
    { key: 'date',        label: 'Дата',              type: 'text' }
  ];

  const state = {
    user: null,
    applications: [],
    sort: { key: 'date', dir: 'asc' },
    filters: {}
  };

  /* ================= API ================= */
  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Ошибка сервера');
    return data;
  }

  /* ================= Виды ================= */
  function showView(name) {
    $('#loginView').classList.toggle('hidden', name !== 'login');
    $('#appView').classList.toggle('hidden', name !== 'app');
  }

  function showSection(name) {
    $('#formSection').classList.toggle('hidden', name !== 'form');
    $('#dbSection').classList.toggle('hidden', name !== 'db');
    $('#showFormBtn').classList.toggle('active', name === 'form');
    $('#showDbBtn').classList.toggle('active', name === 'db');
    if (name === 'db') loadApplications();
  }

  /* ================= Авторизация ================= */
  async function checkAuth() {
    try {
      const me = await api('/api/me');
      if (me.loggedIn) {
        state.user = me.username;
        $('#currentUser').textContent = me.username;
        showView('app');
        showSection('form');
      } else {
        showView('login');
      }
    } catch {
      showView('login');
    }
  }

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('#loginError');
    errEl.textContent = '';
    try {
      const data = await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({
          username: $('#loginUsername').value.trim(),
          password: $('#loginPassword').value
        })
      });
      state.user = data.username;
      $('#currentUser').textContent = data.username;
      showView('app');
      showSection('form');
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  $('#logoutBtn').addEventListener('click', async () => {
    try { await api('/api/logout', { method: 'POST' }); } catch {}
    state.user = null;
    $('#loginPassword').value = '';
    showView('login');
  });

  $('#showFormBtn').addEventListener('click', () => showSection('form'));
  $('#showDbBtn').addEventListener('click',   () => showSection('db'));

  /* ================= Форма ================= */
  function populateBranches() {
    $('#branch').innerHTML =
      '<option value="">Выберите филиал</option>' +
      BRANCHES.map(b => `<option value="${b}">${b}</option>`).join('');
  }

  function populateAges(group) {
    const sel = $('#childAge');
    if (!group) {
      sel.innerHTML = '<option value="">Сначала выберите группу</option>';
      sel.disabled = true;
      return;
    }
    const [min, max] = AGE_RANGES[group];
    let html = '<option value="">Выберите возраст</option>';
    for (let a = min; a <= max; a++) html += `<option value="${a}">${a} лет</option>`;
    sel.innerHTML = html;
    sel.disabled = false;
  }

  function getSundaysUntilJuly() {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    let year = now.getFullYear();
    let end = new Date(year, 6, 31, 23, 59, 59);
    if (now > end) { year++; end = new Date(year, 6, 31, 23, 59, 59); }

    const d = new Date(now);
    d.setDate(d.getDate() + (7 - d.getDay()) % 7);

    const res = [];
    while (d <= end) {
      res.push(new Date(d));
      d.setDate(d.getDate() + 7);
    }
    return res;
  }

  const fmtISO = (d) =>
    `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

  const fmtRu = (iso) => {
    const [y, m, d] = iso.split('-');
    return `${d}.${m}.${y}`;
  };

  function populateDates() {
    const sundays = getSundaysUntilJuly();
    $('#date').innerHTML =
      '<option value="">Выберите дату</option>' +
      sundays.map(d => {
        const iso = fmtISO(d);
        return `<option value="${iso}">${fmtRu(iso)} (вс)</option>`;
      }).join('');
  }

  // Маски ввода
  $('#parentName').addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/[^А-Яа-яЁёA-Za-z\-\s]/g, '');
  });
  $('#childName').addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/[^А-Яа-яЁёA-Za-z\-\s]/g, '');
  });
  $('#parentPhone').addEventListener('input', (e) => {
    let v = e.target.value.replace(/\D/g, '').slice(0, 11);
    e.target.value = v;
  });
  $('#comments').addEventListener('input', (e) => {
    $('#commentCounter').textContent = `${e.target.value.length}/200`;
  });
  $('#ageGroup').addEventListener('change', (e) => populateAges(e.target.value));

  function formMessage(text, type = 'error') {
    const el = $('#formMessage');
    el.textContent = text;
    el.className = `message ${type}`;
  }

  $('#applicationForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    formMessage('');

    const payload = {
      branch:      $('#branch').value,
      parentName:  $('#parentName').value.trim(),
      parentPhone: $('#parentPhone').value.trim(),
      childName:   $('#childName').value.trim(),
      ageGroup:    $('#ageGroup').value,
      childAge:    Number($('#childAge').value),
      date:        $('#date').value,
      comments:    $('#comments').value.trim()
    };

    if (!payload.branch)                              return formMessage('Выберите филиал');
    if (!payload.parentName)                          return formMessage('Введите ФИО родителя');
    if (!NAME_RE.test(payload.parentName))            return formMessage('ФИО родителя: только буквы и дефис');
    if (!PHONE_RE.test(payload.parentPhone))          return formMessage('Телефон: 11 цифр, начинается с 8');
    if (!payload.childName)                           return formMessage('Введите ФИО ребенка');
    if (!NAME_RE.test(payload.childName))             return formMessage('ФИО ребенка: только буквы и дефис');
    if (!payload.ageGroup)                            return formMessage('Выберите возрастную группу');
    if (!payload.childAge)                            return formMessage('Выберите возраст ученика');
    if (!payload.date)                                return formMessage('Выберите дату');
    if (payload.comments.length > 200)                return formMessage('Комментарий не более 200 символов');

    try {
      await api('/api/applications', { method: 'POST', body: JSON.stringify(payload) });
      formMessage('✅ Заявка успешно добавлена!', 'success');
      $('#applicationForm').reset();
      $('#commentCounter').textContent = '0/200';
      populateAges('');
    } catch (err) {
      formMessage(err.message);
    }
  });

  /* ================= Таблица ================= */
  function buildTableHeader() {
    const thead = $('#appsTable thead');
    thead.innerHTML = '';

    const headRow = document.createElement('tr');
    COLUMNS.forEach(col => {
      const th = document.createElement('th');
      th.textContent = col.label;
      th.dataset.sortKey = col.key;
      th.classList.add('sortable');
      th.addEventListener('click', () => {
        if (state.sort.key === col.key) {
          state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sort.key = col.key;
          state.sort.dir = 'asc';
        }
        renderTable();
      });
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);

    const filterRow = document.createElement('tr');
    filterRow.className = 'filter-row';
    COLUMNS.forEach(col => {
      const th = document.createElement('th');
      if (col.type === 'select') {
        const sel = document.createElement('select');
        sel.innerHTML = '<option value="">Все</option>' +
          col.options.map(o => `<option>${o}</option>`).join('');
        sel.value = state.filters[col.key] || '';
        sel.addEventListener('change', () => {
          state.filters[col.key] = sel.value;
          renderTable();
        });
        th.appendChild(sel);
      } else {
        const inp = document.createElement('input');
        inp.placeholder = 'Поиск';
        inp.value = state.filters[col.key] || '';
        inp.addEventListener('input', () => {
          state.filters[col.key] = inp.value;
          renderTable();
        });
        th.appendChild(inp);
      }
      filterRow.appendChild(th);
    });
    thead.appendChild(filterRow);
  }

  function updateSortIndicators() {
    $$('#appsTable thead tr:first-child th').forEach(th => {
      th.classList.remove('sort-asc', 'sort-desc');
      if (th.dataset.sortKey === state.sort.key) {
        th.classList.add(state.sort.dir === 'asc' ? 'sort-asc' : 'sort-desc');
      }
    });
  }

  function getFilteredSorted() {
    const rows = state.applications.filter(row =>
      Object.entries(state.filters).every(([key, val]) => {
        if (!val) return true;
        const cell = key === 'date' ? fmtRu(row.date) : String(row[key] ?? '');
        return cell.toLowerCase().includes(String(val).toLowerCase());
      })
    );

    const { key, dir } = state.sort;
    const mult = dir === 'asc' ? 1 : -1;

    rows.sort((a, b) => {
      if (key === 'child_age') {
        return (Number(a[key]) - Number(b[key])) * mult;
      }
      if (key === 'date') {
        return (new Date(a[key]).getTime() - new Date(b[key]).getTime()) * mult;
      }
      const av = String(a[key] ?? '').toLowerCase();
      const bv = String(b[key] ?? '').toLowerCase();
      return av.localeCompare(bv, 'ru') * mult;
    });

    return rows;
  }

  function renderTable() {
    updateSortIndicators();
    const tbody = $('#appsTbody');
    tbody.innerHTML = '';

    const rows = getFilteredSorted();
    if (!rows.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = COLUMNS.length;
      td.className = 'empty';
      td.textContent = 'Нет данных';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    rows.forEach(r => {
      const tr = document.createElement('tr');
      COLUMNS.forEach(col => {
        const td = document.createElement('td');
        td.textContent = col.key === 'date' ? fmtRu(r.date) : (r[col.key] ?? '');
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  async function loadApplications() {
    try {
      state.applications = await api('/api/applications');
      renderTable();
    } catch (err) {
      if (/авторизац/i.test(err.message)) showView('login');
      else alert(err.message);
    }
  }

  /* ================= Excel ================= */
  $('#exportBtn').addEventListener('click', () => {
    const rows = getFilteredSorted();

    // Порядок столбцов: Комментарии, Филиал, Возрастная группа, Имя ребенка,
    // Возраст ученика, Имя родителя, Телефон родителя, Дата
    const data = rows.map(r => ({
      'Комментарии':       r.comments || '',
      'Филиал':            r.branch,
      'Возрастная группа': r.age_group,
      'Имя ребенка':       r.child_name,
      'Возраст ученика':   r.child_age,
      'Имя родителя':      r.parent_name,
      'Телефон родителя':  r.parent_phone,
      'Дата':              fmtRu(r.date)
    }));

    const ws = XLSX.utils.json_to_sheet(data, {
      header: ['Комментарии','Филиал','Возрастная группа','Имя ребенка',
               'Возраст ученика','Имя родителя','Телефон родителя','Дата']
    });
    ws['!cols'] = [
      { wch: 32 }, { wch: 12 }, { wch: 18 }, { wch: 22 },
      { wch: 15 }, { wch: 22 }, { wch: 16 }, { wch: 12 }
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Заявки');
    XLSX.writeFile(wb, `zayavki_${fmtISO(new Date())}.xlsx`);
  });

  /* ================= Старт ================= */
  function init() {
    populateBranches();
    populateAges('');
    populateDates();
    buildTableHeader();
    checkAuth();
  }
  init();
})();
