const express = require('express');
const crypto = require('node:crypto');
const { getDb, formatProduct } = require('../db/database');
const { runStylist, getActiveProvider } = require('../services/ai');

const router = express.Router();

const FREE_SHIPPING_THRESHOLD_CENTS = 40000;
const FLAT_SHIPPING_CENTS = 2000;

router.get('/health', (_req, res) => {
  const db = getDb();
  const productCount = db.prepare('SELECT COUNT(*) AS count FROM products WHERE active = 1').get().count;
  res.json({
    ok: true,
    brand: 'ANIRVIA',
    database: 'sqlite',
    aiProvider: getActiveProvider(),
    activeProducts: productCount
  });
});

router.get('/products', (req, res) => {
  const db = getDb();
  const { category, q, featured } = req.query;

  const where = ['active = 1'];
  const params = [];

  if (category && ['Essentials', 'Evening', 'Objects'].includes(category)) {
    where.push('category = ?');
    params.push(category);
  }
  if (featured === '1' || featured === 'true') {
    where.push('featured = 1');
  }
  if (q && String(q).trim()) {
    const term = `%${String(q).trim().toLowerCase()}%`;
    where.push(
      '(LOWER(name) LIKE ? OR LOWER(fabric) LIKE ? OR LOWER(color) LIKE ? OR LOWER(description) LIKE ?)'
    );
    params.push(term, term, term, term);
  }

  const sql = `SELECT * FROM products WHERE ${where.join(' AND ')} ORDER BY featured DESC, id ASC`;
  const rows = db.prepare(sql).all(...params);
  res.json({ products: rows.map(formatProduct) });
});

router.get('/products/:slug', (req, res) => {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM products WHERE slug = ? AND active = 1')
    .get(req.params.slug);
  if (!row) {
    return res.status(404).json({ error: 'Piece not found.' });
  }
  return res.json({ product: formatProduct(row) });
});

router.post('/orders', (req, res) => {
  const db = getDb();
  const {
    customer_name,
    customer_email,
    shipping_address,
    city,
    country,
    notes = '',
    items
  } = req.body || {};

  if (!customer_name || !customer_email || !shipping_address || !city || !country) {
    return res.status(400).json({ error: 'Please complete all shipping fields.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(customer_email).trim())) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Your bag is empty.' });
  }

  try {
    db.exec('BEGIN IMMEDIATE');
    const resolvedItems = [];
    let subtotalCents = 0;

    for (const item of items) {
      const productId = Number(item.product_id);
      const qty = Math.floor(Number(item.quantity));
      const size = String(item.size || 'M').trim().slice(0, 24);

      if (!Number.isInteger(productId) || !Number.isInteger(qty) || qty < 1 || qty > 20) {
        throw new Error('Invalid bag item or quantity.');
      }

      const product = db
        .prepare('SELECT id, name, price_cents, stock, active FROM products WHERE id = ?')
        .get(productId);
      if (!product || !product.active) {
        throw new Error('One of the pieces in your bag is no longer available.');
      }
      if (product.stock < qty) {
        throw new Error(`Only ${product.stock} remaining for ${product.name}.`);
      }

      subtotalCents += product.price_cents * qty;
      resolvedItems.push({
        product_id: product.id,
        product_name: product.name,
        size,
        quantity: qty,
        unit_price_cents: product.price_cents
      });
    }

    const shippingCents = subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS ? 0 : FLAT_SHIPPING_CENTS;
    const totalCents = subtotalCents + shippingCents;
    const orderNumber = `ANV-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;

    const orderResult = db
      .prepare(
        `INSERT INTO orders (
          order_number, customer_name, customer_email, shipping_address,
          city, country, notes, subtotal_cents, shipping_cents, total_cents, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
      )
      .run(
        orderNumber,
        String(customer_name).trim(),
        String(customer_email).trim().toLowerCase(),
        String(shipping_address).trim(),
        String(city).trim(),
        String(country).trim(),
        String(notes || '').trim(),
        subtotalCents,
        shippingCents,
        totalCents
      );

    const orderId = orderResult.lastInsertRowid;
    const insertItem = db.prepare(
      `INSERT INTO order_items (order_id, product_id, product_name, size, quantity, unit_price_cents)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const deductStock = db.prepare(
      "UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?"
    );

    for (const ri of resolvedItems) {
      insertItem.run(orderId, ri.product_id, ri.product_name, ri.size, ri.quantity, ri.unit_price_cents);
      deductStock.run(ri.quantity, ri.product_id);
    }

    db.exec('COMMIT');

    return res.status(201).json({
      order: {
        id: Number(orderId),
        order_number: orderNumber,
        status: 'pending',
        subtotal_cents: subtotalCents,
        shipping_cents: shippingCents,
        total_cents: totalCents,
        items: resolvedItems
      }
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback error if no active tx
    }
    return res.status(400).json({ error: err.message || 'Could not place order.' });
  }
});

router.get('/orders/:orderNumber', (req, res) => {
  const db = getDb();
  const order = db
    .prepare(
      'SELECT order_number, customer_name, city, country, subtotal_cents, shipping_cents, total_cents, status, created_at FROM orders WHERE order_number = ?'
    )
    .get(String(req.params.orderNumber || '').trim().toUpperCase());

  if (!order) {
    return res.status(404).json({ error: 'Order number not found.' });
  }
  const fullOrder = db
    .prepare('SELECT id FROM orders WHERE order_number = ?')
    .get(order.order_number);
  const items = db
    .prepare('SELECT product_name, size, quantity, unit_price_cents FROM order_items WHERE order_id = ?')
    .all(fullOrder.id);

  return res.json({ order: { ...order, items } });
});

router.post('/inquiries', (req, res) => {
  const db = getDb();
  const { name, email, subject = 'Private Inquiry', message } = req.body || {};

  if (!name || !email || !message) {
    return res.status(400).json({ error: 'Name, email, and message are required.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  const result = db
    .prepare(
      'INSERT INTO inquiries (name, email, subject, message, status) VALUES (?, ?, ?, ?, ?)'
    )
    .run(
      String(name).trim(),
      String(email).trim().toLowerCase(),
      String(subject || 'Private Inquiry').trim().slice(0, 140),
      String(message).trim().slice(0, 2000),
      'new'
    );

  return res.status(201).json({
    inquiry: {
      id: Number(result.lastInsertRowid),
      status: 'new'
    }
  });
});

router.post('/ai/stylist', async (req, res) => {
  const { message, history = [] } = req.body || {};
  if (!message || !String(message).trim()) {
    return res.status(400).json({ error: 'Please share a question or occasion for our stylist.' });
  }
  try {
    const result = await runStylist(String(message).trim().slice(0, 800), history);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Stylist is momentarily unavailable.' });
  }
});

module.exports = router;
