// HARD_WHERE? - Express API + MariaDB/MySQL + auth + weather integration + analytics
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const mysql = require('mysql2/promise');

// Database settings (XAMPP defaults). Change here or with environment variables.
const DB = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'hard_where'
};

const app = express();
let pool;
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const q = async (sql, params) => (await pool.query(sql, params))[0];
const h = fn => (req, res, next) => fn(req, res).catch(next);   // sends errors to the error handler
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const dayStr = (offset = 0) => new Date(Date.now() - offset * 864e5).toISOString().slice(0, 10);

// ---------- Auth (token sessions) ----------
const sessions = new Map();
app.post('/api/login', h(async (req, res) => {
  const { username, password } = req.body || {};
  const [u] = await q('SELECT * FROM users WHERE username=?', [username || '']);
  if (!u || hash(password || '', u.salt) !== u.hash) return res.status(401).json({ error: 'Wrong username or password.' });
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { id: u.id, username: u.username });
  res.json({ token, username: u.username });
}));
app.post('/api/register', h(async (req, res) => {
  const { username, password } = req.body || {};
  const u = (username || '').trim();
  if (!/^[A-Za-z0-9_.-]{3,30}$/.test(u)) return res.status(400).json({ error: 'Username must be 3 to 30 characters: letters, numbers, dot, dash or underscore.' });
  if (!password || password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  const salt = crypto.randomBytes(8).toString('hex');
  let uid;
  try { uid = (await pool.query('INSERT INTO users(username,salt,hash) VALUES(?,?,?)', [u, salt, hash(password, salt)]))[0].insertId; }
  catch (e) { if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That username is already taken.' }); throw e; }
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { id: uid, username: u });
  res.status(201).json({ token, username: u });
}));
app.use('/api', (req, res, next) => {
  if (['/login', '/register'].includes(req.path)) return next();
  const me = sessions.get((req.headers.authorization || '').replace('Bearer ', ''));
  if (!me) return res.status(401).json({ error: 'Please log in.' });
  req.user = me;                       // every query below is limited to this user's own data
  next();
});

// ---------- Products CRUD ----------
const SELECT_P = `SELECT p.*, CAST(COALESCE((SELECT SUM(qty) FROM movements m WHERE m.product_id=p.id AND m.type='OUT' AND m.date>=? AND COALESCE(m.note,'')<>'Stock adjustment'),0) AS SIGNED) AS sold30 FROM products p WHERE p.user_id=?`;
app.get('/api/products', h(async (req, res) => res.json(await q(SELECT_P + ' ORDER BY name', [dayStr(30), req.user.id]))));
const okDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !isNaN(Date.parse(d)) && d <= dayStr(-1);
const validProduct = b =>
  !b.sku || !b.name || !b.category ? 'SKU, name and category are required.'
  : !(Number(b.price) >= 0) || !(Number(b.stock || 0) >= 0) || !(Number(b.reorder_level) >= 0) ? 'Price, stock and reorder level must be 0 or more.'
  : b.date_added && !okDate(b.date_added) ? 'Please enter a valid date that is not in the future.' : null;

app.post('/api/products', h(async (req, res) => {
  const b = req.body, err = validProduct(b);
  if (err) return res.status(400).json({ error: err });
  try {
    const r = await pool.query('INSERT INTO products(user_id,sku,name,category,unit,price,stock,reorder_level,date_added) VALUES(?,?,?,?,?,?,?,?,?)',
      [req.user.id, b.sku.trim(), b.name.trim(), b.category.trim(), b.unit || 'pc', +b.price, +b.stock || 0, +b.reorder_level, b.date_added || dayStr()]);
    const id = r[0].insertId;
    if (+b.stock > 0) await pool.query("INSERT INTO movements(product_id,type,qty,date,note) VALUES(?,'IN',?,?,'Opening stock')", [id, +b.stock, b.date_added || dayStr()]);
    res.status(201).json({ id });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That SKU already exists.' });
    throw e;
  }
}));
app.put('/api/products/:id', h(async (req, res) => {
  const b = req.body, err = validProduct(b);
  if (err) return res.status(400).json({ error: err });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[p]] = await conn.query('SELECT * FROM products WHERE id=? AND user_id=? FOR UPDATE', [req.params.id, req.user.id]);
    if (!p) { await conn.rollback(); return res.status(404).json({ error: 'Product not found.' }); }
    await conn.query('UPDATE products SET sku=?,name=?,category=?,unit=?,price=?,reorder_level=?,date_added=COALESCE(?,date_added) WHERE id=?',
      [b.sku, b.name, b.category, b.unit || 'pc', +b.price, +b.reorder_level, b.date_added || null, p.id]);
    if (b.stock !== undefined && b.stock !== '') {                  // edited stock is saved as an adjustment record, so the history stays correct
      const target = parseInt(b.stock, 10), diff = target - p.stock;
      if (!(target >= 0)) { await conn.rollback(); return res.status(400).json({ error: 'Stock must be 0 or more.' }); }
      if (diff !== 0) {
        await conn.query("INSERT INTO movements(product_id,type,qty,date,note) VALUES(?,?,?,?,'Stock adjustment')", [p.id, diff > 0 ? 'IN' : 'OUT', Math.abs(diff), dayStr()]);
        await conn.query('UPDATE products SET stock=? WHERE id=?', [target, p.id]);
      }
    }
    await conn.commit();
    res.json({ ok: true });
  } catch (e) {
    await conn.rollback();
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That SKU already exists.' });
    throw e;
  } finally { conn.release(); }
}));
app.delete('/api/products/:id', h(async (req, res) => {
  await q('DELETE FROM products WHERE id=? AND user_id=?', [req.params.id, req.user.id]);
  res.json({ ok: true });
}));

// ---------- Stock movements ----------
app.get('/api/movements', h(async (req, res) => res.json(await q(
  'SELECT m.*, p.name, p.sku FROM movements m JOIN products p ON p.id=m.product_id WHERE p.user_id=? ORDER BY m.date DESC, m.id DESC LIMIT 100', [req.user.id]))));
app.post('/api/movements', h(async (req, res) => {
  const { product_id, type, qty, note, date } = req.body || {};
  const n = parseInt(qty, 10);
  const day = date ? date : dayStr();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || isNaN(Date.parse(day))) return res.status(400).json({ error: 'Please enter a valid date.' });
  if (day > dayStr(-1)) return res.status(400).json({ error: 'Date cannot be in the future.' });
  if (!['IN', 'OUT'].includes(type) || !(n > 0)) return res.status(400).json({ error: 'Choose IN or OUT and a quantity above 0.' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[p]] = await conn.query('SELECT * FROM products WHERE id=? AND user_id=? FOR UPDATE', [product_id, req.user.id]);
    if (!p) { await conn.rollback(); return res.status(404).json({ error: 'Product not found.' }); }
    if (type === 'OUT' && n > p.stock) { await conn.rollback(); return res.status(400).json({ error: `Only ${p.stock} ${p.unit} in stock.` }); }
    await conn.query('INSERT INTO movements(product_id,type,qty,date,note) VALUES(?,?,?,?,?)', [p.id, type, n, day, note || '']);
    await conn.query('UPDATE products SET stock=stock+? WHERE id=?', [type === 'IN' ? n : -n, p.id]);
    await conn.commit();
    res.status(201).json({ ok: true });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

// Edit any field of a recorded movement. The stock counts are corrected automatically.
app.put('/api/movements/:id', h(async (req, res) => {
  const { product_id, type, qty, note, date } = req.body || {};
  const pid = parseInt(product_id, 10), n = parseInt(qty, 10), day = date || '';
  if (!(pid > 0)) return res.status(400).json({ error: 'Please choose a product.' });
  if (!['IN', 'OUT'].includes(type) || !(n > 0)) return res.status(400).json({ error: 'Choose IN or OUT and a quantity above 0.' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || isNaN(Date.parse(day))) return res.status(400).json({ error: 'Please enter a valid date.' });
  if (day > dayStr(-1)) return res.status(400).json({ error: 'Date cannot be in the future.' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[m]] = await conn.query('SELECT m.* FROM movements m JOIN products p ON p.id=m.product_id WHERE m.id=? AND p.user_id=? FOR UPDATE', [req.params.id, req.user.id]);
    if (!m) { await conn.rollback(); return res.status(404).json({ error: 'Movement not found.' }); }
    const ids = [...new Set([m.product_id, pid])].sort((x, y) => x - y);
    const [ps] = await conn.query('SELECT * FROM products WHERE id IN (?) AND user_id=? ORDER BY id FOR UPDATE', [ids, req.user.id]);
    if (!ps.find(p => p.id === pid)) { await conn.rollback(); return res.status(404).json({ error: 'Product not found.' }); }
    const stock = Object.fromEntries(ps.map(p => [p.id, p.stock]));
    stock[m.product_id] += m.type === 'IN' ? -m.qty : m.qty;      // undo the old record
    stock[pid] += type === 'IN' ? n : -n;                          // apply the new record
    const bad = ps.find(p => stock[p.id] < 0);
    if (bad) { await conn.rollback(); return res.status(400).json({ error: `This change would make the stock of ${bad.name} negative (${stock[bad.id]}).` }); }
    await conn.query('UPDATE movements SET product_id=?, type=?, qty=?, date=?, note=? WHERE id=?', [pid, type, n, day, note || '', m.id]);
    for (const p of ps) await conn.query('UPDATE products SET stock=? WHERE id=?', [stock[p.id], p.id]);
    await conn.commit();
    res.json({ ok: true });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

// Delete a recorded movement. The product's stock is corrected automatically.
app.delete('/api/movements/:id', h(async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[m]] = await conn.query('SELECT m.* FROM movements m JOIN products p ON p.id=m.product_id WHERE m.id=? AND p.user_id=? FOR UPDATE', [req.params.id, req.user.id]);
    if (!m) { await conn.rollback(); return res.status(404).json({ error: 'Movement not found.' }); }
    const [[p]] = await conn.query('SELECT * FROM products WHERE id=? FOR UPDATE', [m.product_id]);
    const stock = p.stock + (m.type === 'IN' ? -m.qty : m.qty);   // undo this record's effect
    if (stock < 0) { await conn.rollback(); return res.status(400).json({ error: `Cannot delete this record: the stock of ${p.name} would become negative (${stock}). Edit or delete the later sales first.` }); }
    await conn.query('DELETE FROM movements WHERE id=?', [m.id]);
    await conn.query('UPDATE products SET stock=? WHERE id=?', [stock, p.id]);
    await conn.commit();
    res.json({ ok: true });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

// ---------- Analytics (range: 7, 30 or 90 days) ----------
app.get('/api/analytics', h(async (req, res) => {
  const days = [7, 30, 90].includes(+req.query.days) ? +req.query.days : 30;
  const ps = (await q(SELECT_P, [dayStr(days), req.user.id])).map(p => {
    const daily = p.sold30 / days;                       // sold30 = units sold inside the chosen range
    const daysLeft = daily > 0 ? Math.floor(p.stock / daily) : null;
    let suggest = Math.max(0, Math.ceil(daily * 30) - p.stock);          // enough for the next 30 days
    if (p.stock <= p.reorder_level) suggest = Math.max(suggest, p.reorder_level * 2 - p.stock);
    return { ...p, daysLeft, suggest };
  });
  const low = ps.filter(p => p.stock <= p.reorder_level || (p.daysLeft !== null && p.daysLeft <= 7))
    .sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));
  const sellers = ps.filter(p => p.sold30 > 0).sort((a, b) => b.sold30 - a.sold30);
  const fastCut = sellers.length ? sellers[Math.floor(sellers.length / 4)].sold30 : 0;
  const fast = sellers.filter(p => p.sold30 >= fastCut).slice(0, 5);
  const slowAll = ps.filter(p => p.stock > 0 && p.sold30 <= days / 10);
  const slow = [...slowAll].sort((a, b) => a.sold30 - b.sold30 || b.stock * b.price - a.stock * a.price).slice(0, 5);
  const topRev = ps.filter(p => p.sold30 > 0).map(p => ({ name: p.name, revenue: p.sold30 * p.price }))
    .sort((a, b) => b.revenue - a.revenue).slice(0, 5);
  const trendRows = (await q(`SELECT m.date AS date, SUM(CASE WHEN m.type='OUT' THEN m.qty ELSE 0 END) AS out_qty, SUM(CASE WHEN m.type='IN' THEN m.qty ELSE 0 END) AS in_qty
    FROM movements m JOIN products p ON p.id=m.product_id WHERE p.user_id=? AND m.date>=? AND COALESCE(m.note,'')<>'Stock adjustment' GROUP BY m.date ORDER BY m.date`, [req.user.id, dayStr(days - 1)])).map(r => ({ date: r.date, out_qty: Number(r.out_qty), in_qty: Number(r.in_qty) }));
  const tmap = Object.fromEntries(trendRows.map(r => [r.date, r]));      // one point for every day, even days with no movement
  const trend = Array.from({ length: days + 1 }, (_, i) => { const d = dayStr(days - 1 - i); return tmap[d] || { date: d, out_qty: 0, in_qty: 0 }; });
  const byCat = (await q('SELECT category, ROUND(SUM(stock*price),2) AS value FROM products WHERE user_id=? GROUP BY category ORDER BY value DESC', [req.user.id])).map(r => ({ category: r.category, value: Number(r.value) }));
  res.json({
    days,
    totals: { products: ps.length, units: ps.reduce((s, p) => s + p.stock, 0), value: ps.reduce((s, p) => s + p.stock * p.price, 0),
      lowCount: low.length, deadValue: slowAll.reduce((s, p) => s + p.stock * p.price, 0) },
    low, fast, slow, topRev, trend, byCat });
}));

// ---------- External API integration: Open-Meteo weather (no key) ----------
app.get('/api/insights/weather', async (req, res) => {
  try {
    const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=13.76&longitude=121.06&daily=precipitation_sum&forecast_days=7&timezone=Asia%2FManila');
    if (!r.ok) throw new Error('bad response');
    const d = (await r.json()).daily;
    const rain = d.precipitation_sum.reduce((a, b) => a + b, 0);
    const wet = rain > 40;
    const cats = wet ? ['Roofing', 'Paint', 'Plumbing'] : ['Construction', 'Lumber'];
    const items = await q('SELECT name, stock, reorder_level FROM products WHERE category IN (?) AND stock <= reorder_level*2 AND user_id=?', [cats, req.user.id]);
    res.json({ rain: Math.round(rain), wet, categories: cats, items,
      tip: wet ? 'Heavy rain expected this week. Roofing, sealant and drainage items usually sell faster.' : 'Dry week ahead. Construction and lumber work usually picks up.' });
  } catch (e) { res.status(502).json({ error: 'Weather service is not reachable. Other features still work.' }); }
});

// ---------- CSV report export ----------
app.get('/api/report.csv', h(async (req, res) => {
  const rows = await q(SELECT_P, [dayStr(30), req.user.id]);
  const csv = ['SKU,Name,Category,Price,Stock,Reorder Level,Sold (30d),Status']
    .concat(rows.map(p => [p.sku, `"${p.name}"`, p.category, p.price, p.stock, p.reorder_level, p.sold30, p.stock <= p.reorder_level ? 'LOW' : 'OK'].join(','))).join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="inventory-report.csv"');
  res.send(csv);
}));

app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Something went wrong on the server.' }); });

// ---------- Start: create database + tables, then listen ----------
async function init() {
  const root = await mysql.createConnection({ host: DB.host, user: DB.user, password: DB.password });
  await root.query(`CREATE DATABASE IF NOT EXISTS \`${DB.database}\``);
  await root.end();
  pool = mysql.createPool({ ...DB, dateStrings: true, connectionLimit: 10 });
  await pool.query(`CREATE TABLE IF NOT EXISTS users(id INT AUTO_INCREMENT PRIMARY KEY, username VARCHAR(50) UNIQUE NOT NULL, salt VARCHAR(32) NOT NULL, hash VARCHAR(64) NOT NULL)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS products(
    id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NULL, sku VARCHAR(40) NOT NULL, name VARCHAR(120) NOT NULL, category VARCHAR(60) NOT NULL,
    unit VARCHAR(20) DEFAULT 'pc', price DOUBLE NOT NULL, stock INT NOT NULL DEFAULT 0, reorder_level INT NOT NULL DEFAULT 10, date_added DATE NULL, UNIQUE KEY uq_user_sku (user_id, sku),
    CHECK (price>=0), CHECK (stock>=0))`);
  await pool.query(`CREATE TABLE IF NOT EXISTS movements(
    id INT AUTO_INCREMENT PRIMARY KEY, product_id INT NOT NULL, type ENUM('IN','OUT') NOT NULL, qty INT NOT NULL,
    date DATE NOT NULL, note VARCHAR(200), CHECK (qty>0),
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE)`);
  try {   // older databases: add the date column and fill existing products with today's date
    await pool.query('ALTER TABLE products ADD COLUMN date_added DATE NULL');
    await pool.query('UPDATE products SET date_added=CURDATE() WHERE date_added IS NULL');
  } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  if (!(await q('SELECT 1 FROM users LIMIT 1')).length) {
    const salt = crypto.randomBytes(8).toString('hex');
    await pool.query('INSERT INTO users(username,salt,hash) VALUES(?,?,?)', ['admin', salt, hash('admin123', salt)]);
  }
  // Per-user data: older databases get a user_id column; existing products go to the first (admin) account
  try { await pool.query('ALTER TABLE products ADD COLUMN user_id INT NULL'); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  await pool.query('UPDATE products SET user_id=(SELECT id FROM users ORDER BY id LIMIT 1) WHERE user_id IS NULL');
  try { await pool.query('ALTER TABLE products DROP INDEX sku'); } catch (e) { /* already removed */ }
  try { await pool.query('ALTER TABLE products ADD UNIQUE KEY uq_user_sku (user_id, sku)'); } catch (e) { if (e.code !== 'ER_DUP_KEYNAME') throw e; }
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`HARD_WHERE? running at http://localhost:${PORT}  (login: admin / admin123)`));
}
init().catch(e => {
  console.error('\nCould not connect to MariaDB/MySQL. Open XAMPP and click Start next to MySQL, then run npm start again.\nDetails:', e.message);
  process.exit(1);
});