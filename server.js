const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'photoschool.db'));
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  branch TEXT NOT NULL,
  parent_name TEXT NOT NULL,
  parent_phone TEXT NOT NULL,
  child_name TEXT NOT NULL,
  age_group TEXT NOT NULL,
  child_age INTEGER NOT NULL,
  date TEXT NOT NULL,
  comments TEXT DEFAULT '',
  manager TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);

/* ---------- Два менеджера (логин/пароль можно поменять здесь) ---------- */
const SEED_MANAGERS = [
  { username: 'manager1', password: 'photo123' },
  { username: 'manager2', password: 'photo456' }
];
const findUser = db.prepare('SELECT id FROM users WHERE username = ?');
const addUser  = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)');
for (const m of SEED_MANAGERS) {
  if (!findUser.get(m.username)) {
    addUser.run(m.username, bcrypt.hashSync(m.password, 10));
  }
}

/* ---------- Валидация ---------- */
const BRANCHES   = ['Некст', 'Ровесник', 'Спарта', 'Волжский'];
const AGE_RANGES = { 'Старшая': [13, 18], 'Младшая': [7, 12] };
const NAME_RE    = /^[А-Яа-яЁёA-Za-z\-\s]+$/;
const PHONE_RE   = /^8\d{10}$/;

function validateApplication(b) {
  const e = [];
  const { branch, parentName, parentPhone, childName, ageGroup, childAge, date, comments } = b || {};

  if (!BRANCHES.includes(branch)) e.push('Некорректный филиал');

  if (typeof parentName !== 'string' || !parentName.trim() || !NAME_RE.test(parentName.trim()))
    e.push('ФИО родителя: только буквы и дефис');
  if (typeof childName !== 'string' || !childName.trim() || !NAME_RE.test(childName.trim()))
    e.push('ФИО ребенка: только буквы и дефис');

  if (typeof parentPhone !== 'string' || !PHONE_RE.test(parentPhone))
    e.push('Телефон: 11 цифр, начинается с 8 (пример: 89000000000)');

  if (!AGE_RANGES[ageGroup]) {
    e.push('Некорректная возрастная группа');
  } else {
    const [min, max] = AGE_RANGES[ageGroup];
    const age = Number(childAge);
    if (!Number.isInteger(age) || age < min || age > max)
      e.push('Возраст не соответствует возрастной группе');
  }

  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    e.push('Некорректная дата');
  } else {
    const d = new Date(date + 'T00:00:00');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    if (isNaN(d.getTime())) e.push('Некорректная дата');
    else {
      if (d.getDay() !== 0) e.push('Дата должна быть воскресеньем');
      if (d.getMonth() !== 6) e.push('Дата должна быть в июле');
      if (d < today) e.push('Дата не может быть в прошлом');
    }
  }

  if (comments != null && String(comments).length > 200)
    e.push('Комментарий не более 200 символов');

  return e;
}

/* ---------- Middleware ---------- */
app.use(express.json());
app.use(session({
  name: 'photoschool.sid',
  secret: process.env.SESSION_SECRET || 'change-me-to-random-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 }
}));

function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Требуется авторизация' });
  next();
}

/* ---------- API ---------- */
app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password)
    return res.status(400).json({ error: 'Введите логин и пароль' });

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim());
  if (!user || !bcrypt.compareSync(String(password), user.password_hash))
    return res.status(401).json({ error: 'Неверный логин или пароль' });

  req.session.userId = user.id;
  req.session.username = user.username;
  res.json({ ok: true, username: user.username });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/me', (req, res) => {
  if (!req.session.userId) return res.json({ loggedIn: false });
  res.json({ loggedIn: true, username: req.session.username });
});

app.get('/api/applications', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT id, branch, parent_name, parent_phone, child_name,
           age_group, child_age, date, comments, manager, created_at
    FROM applications
    ORDER BY date ASC, id ASC
  `).all();
  res.json(rows);
});

app.post('/api/applications', requireAuth, (req, res) => {
  const b = req.body || {};
  const errors = validateApplication(b);
  if (errors.length) return res.status(400).json({ error: errors.join('; ') });

  const info = db.prepare(`
    INSERT INTO applications
      (branch, parent_name, parent_phone, child_name, age_group, child_age, date, comments, manager)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    b.branch,
    b.parentName.trim(),
    b.parentPhone,
    b.childName.trim(),
    b.ageGroup,
    Number(b.childAge),
    b.date,
    (b.comments || '').trim(),
    req.session.username
  );

  res.json({ ok: true, id: info.lastInsertRowid });
});

app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
  console.log(`✅ Фотошкола запущена: http://localhost:${PORT}`);
  console.log('👤 Менеджеры: manager1 / photo123, manager2 / photo456');
});
