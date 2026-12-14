const express = require('express');
const { getDb, formatProduct } = require('../db/database');
const { verifyPassword, signToken, requireAdmin } = require('../middleware/auth');
const { runAdminAssistant, getActiveProvider } = require('../services/ai');

const router = express.Router();

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `piece-${Date.now()}`;
}

router.post('/login', (req, res) => {
  const db = getDb();
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }
  const user = db
    .prepare("SELECT * FROM users WHERE email = ? AND role = 'admin'")
    .get(String(email).trim().toLowerCase());

  if (!user || !verifyPassword(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials.' });
  }

  const token = signToken({ id: user.id, email: user.email, name: user.name, role: user.role });
  res.setHeader(
    'Set-Cookie',
    `anirvia_admin_token=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 7}`
  );
  return res.json({
    token,
    admin: { id: user.id, email: user.email, name: user.name },
    aiProvider: getActiveProvider()
  });
});

router.post('/logout', (_req, res) => {
  res.setHeader('Set-Cookie', 'anirvia_admin_token=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
  return res.json({ ok: true });
});

router.use(requireAdmin);

router.get('/me', (req, res) => {
  res.json({
    admin: { id: req.admin.id, email: req.admin.email, name: req.admin.name },
    aiProvider: getActiveProvider()
  });
});

router.get('/dashboard', (_req, res) => {
  const db = getDb();

  const orderStats = db
    .prepare(
      `SELECT
        COUNT(*) AS total_orders,
        COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_cents ELSE 0 END), 0) AS revenue_cents,
        COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_orders
      FROM orders`
    )
    .get();

  const productStats = db
    .prepare(
      `SELECT
        COUNT(*) AS total_products,
        COALESCE(SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END), 0) AS active_products,
        COALESCE(SUM(CASE WHEN stock <= 5 THEN 1 ELSE 0 END), 0) AS low_stock_count
      FROM products`
    )
    .get();

  const inquiryStats = db
    .prepare("SELECT COUNT(*) AS new_inquiries FROM inquiries WHERE status = 'new'")
    .get();

  const aiCount = db.prepare('SELECT COUNT(*) AS total FROM ai_logs').get().total;

  const revenueByCategory = db
    .prepare(
      `SELECT
        COALESCE(p.category, 'Archive') AS category,
        COALESCE(SUM(oi.quantity * oi.unit_price_cents), 0) AS revenue_cents,
        COALESCE(SUM(oi.quantity), 0) AS units
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      LEFT JOIN products p ON p.id = oi.product_id
      WHERE o.status != 'cancelled'
      GROUP BY COALESCE(p.category, 'Archive')
      ORDER BY revenue_cents DESC`
    )
    .all();

  const recentOrders = db
    .prepare(
      `SELECT o.*, (SELECT COALESCE(SUM(quantity), 0) FROM order_items WHERE order_id = o.id) AS item_count
       FROM orders o
       ORDER BY o.created_at DESC, o.id DESC
       LIMIT 8`
    )
    .all();

  const lowStockProducts = db
    .prepare('SELECT * FROM products WHERE stock <= 5 ORDER BY stock ASC, id ASC')
    .all()
    .map(formatProduct);

  res.json({
    kpis: {
      revenue_cents: orderStats.revenue_cents,
      total_orders: orderStats.total_orders,
      pending_orders: orderStats.pending_orders,
      total_products: productStats.total_products,
      active_products: productStats.active_products,
      low_stock_count: productStats.low_stock_count,
      new_inquiries: inquiryStats.new_inquiries,
      ai_interactions: aiCount
    },
    aiProvider: getActiveProvider(),
    revenueByCategory,
    recentOrders,
    lowStockProducts
  });
});

router.get('/products', (_req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM products ORDER BY id DESC').all();
  res.json({ products: rows.map(formatProduct) });
});

router.post('/products', (req, res) => {
  const db = getDb();
  const {
    name,
    slug,
    category,
    price,
    fabric = '',
    color = '',
    sizes = ['XS', 'S', 'M', 'L'],
    stock = 0,
    description = '',
    care_notes = '',
    image_url = '',
    featured = false,
    active = true
  } = req.body || {};

  if (!name || !['Essentials', 'Evening', 'Objects'].includes(category)) {
    return res.status(400).json({ error: 'Valid name and category (Essentials, Evening, Objects) are required.' });
  }
  const priceCents = Math.round(Number(price) * 100);
  const stockNum = Math.max(0, Math.floor(Number(stock) || 0));
  if (!Number.isFinite(priceCents) || priceCents < 0) {
    return res.status(400).json({ error: 'Valid price is required.' });
  }

  const parsedSizes = Array.isArray(sizes)
    ? sizes.map((s) => String(s).trim()).filter(Boolean)
    : String(sizes || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

  let finalSlug = slugify(slug || name);
  const clash = db.prepare('SELECT id FROM products WHERE slug = ?').get(finalSlug);
  if (clash) finalSlug = `${finalSlug}-${Date.now().toString().slice(-4)}`;

  const result = db
    .prepare(
      `INSERT INTO products (
        slug, name, category, price_cents, fabric, color, sizes_json,
        stock, description, care_notes, image_url, featured, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      finalSlug,
      String(name).trim(),
      category,
      priceCents,
      String(fabric).trim(),
      String(color).trim(),
      JSON.stringify(parsedSizes.length ? parsedSizes : ['One Size']),
      stockNum,
      String(description).trim(),
      String(care_notes).trim(),
      String(image_url).trim() || '/assets/products/merino-knit.jpg',
      featured ? 1 : 0,
      active ? 1 : 0
    );

  const created = db.prepare('SELECT * FROM products WHERE id = ?').get(result.lastInsertRowid);
  return res.status(201).json({ product: formatProduct(created) });
});

router.put('/products/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Product not found.' });
  }

  const body = req.body || {};
  const name = body.name !== undefined ? String(body.name).trim() : existing.name;
  const category = body.category !== undefined ? body.category : existing.category;
  if (!name || !['Essentials', 'Evening', 'Objects'].includes(category)) {
    return res.status(400).json({ error: 'Invalid name or category.' });
  }

  const priceCents =
    body.price !== undefined ? Math.round(Number(body.price) * 100) : existing.price_cents;
  const stockNum =
    body.stock !== undefined ? Math.max(0, Math.floor(Number(body.stock))) : existing.stock;

  let sizesJson = existing.sizes_json;
  if (body.sizes !== undefined) {
    const arr = Array.isArray(body.sizes)
      ? body.sizes.map((s) => String(s).trim()).filter(Boolean)
      : String(body.sizes)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
    sizesJson = JSON.stringify(arr.length ? arr : ['One Size']);
  }

  db.prepare(
    `UPDATE products SET
      name = ?, category = ?, price_cents = ?, fabric = ?, color = ?, sizes_json = ?,
      stock = ?, description = ?, care_notes = ?, image_url = ?, featured = ?, active = ?,
      updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    name,
    category,
    priceCents,
    body.fabric !== undefined ? String(body.fabric).trim() : existing.fabric,
    body.color !== undefined ? String(body.color).trim() : existing.color,
    sizesJson,
    stockNum,
    body.description !== undefined ? String(body.description).trim() : existing.description,
    body.care_notes !== undefined ? String(body.care_notes).trim() : existing.care_notes,
    body.image_url !== undefined ? String(body.image_url).trim() : existing.image_url,
    body.featured !== undefined ? (body.featured ? 1 : 0) : existing.featured,
    body.active !== undefined ? (body.active ? 1 : 0) : existing.active,
    id
  );

  const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  return res.json({ product: formatProduct(updated) });
});

router.delete('/products/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const resDel = db.prepare('DELETE FROM products WHERE id = ?').run(id);
  if (resDel.changes === 0) {
    return res.status(404).json({ error: 'Product not found.' });
  }
  return res.json({ ok: true });
});

router.get('/orders', (_req, res) => {
  const db = getDb();
  const orders = db.prepare('SELECT * FROM orders ORDER BY created_at DESC, id DESC').all();
  const getItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
  const enriched = orders.map((o) => ({
    ...o,
    items: getItems.all(o.id)
  }));
  res.json({ orders: enriched });
});

router.patch('/orders/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const { status } = req.body || {};
  const validStatuses = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid order status.' });
  }

  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Order not found.' });
  }

  try {
    db.exec('BEGIN IMMEDIATE');
    // Restore stock if cancelling a previously active order
    if (status === 'cancelled' && existing.status !== 'cancelled') {
      const items = db.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?').all(id);
      const restore = db.prepare("UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?");
      for (const item of items) {
        if (item.product_id) restore.run(item.quantity, item.product_id);
      }
    }
    db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    return res.status(500).json({ error: err.message });
  }

  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(id);
  return res.json({ order: { ...updated, items } });
});

router.get('/inquiries', (_req, res) => {
  const db = getDb();
  const inquiries = db.prepare('SELECT * FROM inquiries ORDER BY created_at DESC, id DESC').all();
  res.json({ inquiries });
});

router.patch('/inquiries/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const { status } = req.body || {};
  if (!['new', 'replied', 'archived'].includes(status)) {
    return res.status(400).json({ error: 'Invalid inquiry status.' });
  }
  const result = db.prepare('UPDATE inquiries SET status = ? WHERE id = ?').run(status, id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Inquiry not found.' });
  }
  const inquiry = db.prepare('SELECT * FROM inquiries WHERE id = ?').get(id);
  return res.json({ inquiry });
});

router.delete('/inquiries/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM inquiries WHERE id = ?').run(id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Inquiry not found.' });
  }
  return res.json({ ok: true });
});

router.post('/ai/assist', async (req, res) => {
  const { mode = 'analyst', prompt = '', productDraft = null } = req.body || {};
  try {
    const result = await runAdminAssistant({ mode, prompt, productDraft });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message || 'AI assistant failed.' });
  }
});

module.exports = router;
