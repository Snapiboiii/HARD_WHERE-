// Loads realistic sample data: 32 products in 8 connected categories with 90 days of sales and deliveries.
// Run:  npm run seed            -> loads the data into the 'admin' account
//       npm run seed -- maria   -> loads it into the account named 'maria'
// WARNING: replaces that account's current products and stock movements
const mysql = require('mysql2/promise');
const DB = {
  host: process.env.DB_HOST || '127.0.0.1', user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '', database: process.env.DB_NAME || 'hard_where'
};
const dayStr = d => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
let seed = 11; const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// [sku, name, category, unit, price, reorder level, average sales per day, profile, days ago it was added]
// profiles: fast / steady / slow / rising / rain (sells more in rainy weeks) / dead (stopped selling ~50 days ago) / low (ends below reorder level) / new
const P = [
  ['FST-001', 'Common Wire Nail 3"', 'Fasteners', 'kg', 95, 30, 9, 'fast', 90],
  ['FST-002', 'Concrete Nail 2"', 'Fasteners', 'kg', 110, 20, 5, 'steady', 90],
  ['FST-003', 'Roofing Nail with Washer', 'Fasteners', 'kg', 125, 15, 4, 'rain', 90],
  ['FST-004', 'Wood Screw #8 (box)', 'Fasteners', 'box', 180, 10, 2, 'steady', 90],
  ['FST-005', 'Tie Wire #16', 'Fasteners', 'kg', 98, 25, 6, 'fast', 90],
  ['CON-001', 'Portland Cement 40kg', 'Construction', 'bag', 265, 40, 14, 'fast', 90],
  ['CON-002', 'Deformed Bar 10mm', 'Construction', 'pc', 215, 50, 12, 'fast', 90],
  ['CON-003', 'Deformed Bar 12mm', 'Construction', 'pc', 310, 30, 6, 'rising', 90],
  ['CON-004', 'Hollow Blocks 4"', 'Construction', 'pc', 17, 200, 60, 'fast', 90],
  ['LBR-001', 'Plywood 1/2" Marine', 'Lumber', 'sheet', 690, 10, 3, 'steady', 90],
  ['LBR-002', 'Coco Lumber 2x3x10', 'Lumber', 'pc', 180, 15, 3, 'low', 90],
  ['LBR-003', 'Plywood 3/4" Marine', 'Lumber', 'sheet', 1100, 8, 1.5, 'slow', 75],
  ['LBR-004', 'Phenolic Board', 'Lumber', 'sheet', 1250, 5, .4, 'slow', 60],
  ['PNT-001', 'Acrylic Latex White 4L', 'Paint', 'can', 640, 10, 3, 'rain', 90],
  ['PNT-002', 'Flat Wall Enamel 4L', 'Paint', 'can', 720, 8, 2, 'steady', 90],
  ['PNT-003', 'Paint Brush 3"', 'Paint', 'pc', 75, 10, 2, 'dead', 90],
  ['PNT-004', 'Paint Roller Set', 'Paint', 'set', 190, 8, 2, 'new', 22],
  ['PLB-001', 'PVC Pipe 1/2" Orange', 'Plumbing', 'pc', 58, 25, 8, 'fast', 90],
  ['PLB-002', 'PVC Pipe 3/4" Orange', 'Plumbing', 'pc', 78, 20, 5, 'steady', 90],
  ['PLB-003', 'Gate Valve 1/2"', 'Plumbing', 'pc', 210, 8, 1, 'dead', 90],
  ['PLB-004', 'Lavatory Faucet', 'Plumbing', 'pc', 350, 6, 1.2, 'slow', 90],
  ['PLB-005', 'Pipe Cement 100ml', 'Plumbing', 'can', 45, 15, 3, 'steady', 90],
  ['ELC-001', 'THHN Wire 2.0mm 75m', 'Electrical', 'roll', 3150, 5, 1.5, 'low', 90],
  ['ELC-002', 'THHN Wire 3.5mm 75m', 'Electrical', 'roll', 4800, 3, .4, 'slow', 90],
  ['ELC-003', 'LED Bulb 9W', 'Electrical', 'pc', 85, 20, 6, 'steady', 90],
  ['ELC-004', 'Electrical Tape', 'Electrical', 'pc', 70, 20, 5, 'steady', 90],
  ['ELC-005', 'Circuit Breaker 20A', 'Electrical', 'pc', 260, 8, 2, 'rising', 45],
  ['ROF-001', 'Corrugated GI Sheet 8ft', 'Roofing', 'sheet', 420, 20, 7, 'rain', 90],
  ['ROF-002', 'Roof Sealant 1L', 'Roofing', 'can', 380, 8, 2.5, 'rain', 90],
  ['ROF-003', 'Roof Flashing 1m', 'Roofing', 'pc', 150, 10, 3, 'rain', 90],
  ['ROF-004', 'Ridge Roll 10ft', 'Roofing', 'pc', 330, 8, .6, 'slow', 90],
  ['TLS-001', 'Claw Hammer 16oz', 'Tools', 'pc', 320, 6, 1, 'dead', 90],
  ['TLS-002', 'Padlock 50mm', 'Tools', 'pc', 260, 8, 2, 'steady', 90],
  ['TLS-003', 'Hand Saw 22"', 'Tools', 'pc', 395, 5, .5, 'slow', 90],
  ['TLS-004', 'Measuring Tape 5m', 'Tools', 'pc', 145, 10, 3, 'new', 30],
  ['TLS-005', 'Cutting Disc 4"', 'Tools', 'pc', 55, 30, 7, 'rising', 90]];

const DOW = [.6, .9, .9, 1, 1, 1.15, 1.5];                       // Sun..Sat: busiest on Saturday
const RAIN = d => (d >= 14 && d <= 19) || (d >= 2 && d <= 6);     // two rainy spells
function simulate([sku, name, cat, unit, price, reorder, base, mode, added]) {
  const first = Math.min(added, 90), open = Math.max(Math.ceil(base * 25), reorder * 3);
  let stock = open; const rows = [['IN', open, dayStr(first), 'Opening stock']];
  for (let d = first - 1; d >= 0; d--) {
    const date = dayStr(d), dow = DOW[new Date(date).getUTCDay()], dom = +date.slice(8);
    let lam = base * dow * (dom === 15 || dom === 30 ? 1.3 : 1) * (1 + .15 * (90 - d) / 90);   // payday bump and slow growth
    if (mode === 'rising' || mode === 'new') lam *= .5 + (first - d) / first;                    // keeps growing
    if (mode === 'rain') lam *= RAIN(d) ? 1.9 : .85;
    if (name.startsWith('Portland') || name.startsWith('Hollow')) lam *= RAIN(d) ? .75 : 1;       // construction slows in rain
    if (mode === 'dead' && d <= 50) lam = 0;
    let n = lam < 1 ? (rnd() < lam ? 1 : 0) : Math.round(lam * (.6 + .8 * rnd()));
    n = Math.min(n, stock);
    if (n > 0) { stock -= n; rows.push(['OUT', n, date, n >= 20 ? 'Contractor order' : rnd() < .5 ? 'Walk-in sale' : 'Sale']); }
    const restock = mode === 'low' ? d > 25 : mode !== 'dead' || d > 50;
    if (restock && stock <= reorder && rnd() < .7) { const q = Math.max(Math.ceil(base * 20), reorder * 3); stock += q; rows.push(['IN', q, date, 'Supplier delivery']); }
  }
  if (mode === 'low' && stock > reorder) { const cut = stock - Math.floor(reorder * .5); stock -= cut; rows.push(['OUT', cut, dayStr(1), 'Contractor order']); }
  if (rnd() < .3 && stock > 3) { const q = 1 + Math.floor(rnd() * 2); stock -= q; rows.push(['OUT', q, dayStr(5 + Math.floor(rnd() * 40)), 'Stock adjustment']); }   // damaged / counting fix
  rows.sort((a, b) => a[2].localeCompare(b[2]));
  return { stock, rows, date_added: dayStr(first) };
}

(async () => {
  const pool = mysql.createPool({ ...DB, dateStrings: true });
  let user;
  try {
    const [found] = await pool.query('SELECT id FROM users WHERE username=?', [process.argv[2] || 'admin']);
    user = found[0];
    if (!user) { console.error(`No account named "${process.argv[2] || 'admin'}". Create it on the login page first.`); process.exit(1); }
    await pool.query('DELETE FROM movements WHERE product_id IN (SELECT id FROM products WHERE user_id=?)', [user.id]);
    await pool.query('DELETE FROM products WHERE user_id=?', [user.id]);
  } catch (e) { console.error('Tables not found. Run "npm start" once first, stop it, then run "npm run seed".\n', e.message); process.exit(1); }
  let total = 0;
  for (const p of P) {
    const s = simulate(p);
    const [r] = await pool.query('INSERT INTO products(user_id,sku,name,category,unit,price,stock,reorder_level,date_added) VALUES(?,?,?,?,?,?,?,?,?)', [user.id, p[0], p[1], p[2], p[3], p[4], s.stock, p[5], s.date_added]);
    await pool.query('INSERT INTO movements(product_id,type,qty,date,note) VALUES ?', [s.rows.map(x => [r.insertId, ...x])]);
    total += s.rows.length;
  }
  console.log(`Done. Loaded ${P.length} products and ${total} stock movements covering the last 90 days. Reload the website.`);
  await pool.end();
})().catch(e => { console.error('Seed failed:', e.message); process.exit(1); });