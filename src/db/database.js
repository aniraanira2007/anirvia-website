const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('../middleware/auth');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'anirvia.db');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

let dbInstance = null;

function formatProduct(row) {
  if (!row) return null;
  let sizes = [];
  try {
    sizes = JSON.parse(row.sizes_json || '[]');
  } catch {
    sizes = [];
  }
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    price_cents: row.price_cents,
    price: Number((row.price_cents / 100).toFixed(2)),
    fabric: row.fabric,
    color: row.color,
    sizes,
    stock: row.stock,
    description: row.description,
    care_notes: row.care_notes,
    image_url: row.image_url,
    featured: Boolean(row.featured),
    active: Boolean(row.active),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function seedIfEmpty(db) {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@anirvia.com').toLowerCase().trim();
  const adminPassword = process.env.ADMIN_PASSWORD || 'anirvia-admin-2026';

  const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
  if (!existingAdmin) {
    db.prepare(
      'INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)'
    ).run(adminEmail, 'ANIRVIA Atelier', hashPassword(adminPassword), 'admin');
  }

  const productCount = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;
  if (productCount === 0) {
    const initialProducts = [
      {
        slug: 'sable-merino-crewneck',
        name: 'Sable Merino Crewneck',
        category: 'Essentials',
        price_cents: 29000,
        fabric: '100% Extra-Fine Italian Merino Wool',
        color: 'Oatmeal Champagne',
        sizes: ['XS', 'S', 'M', 'L', 'XL'],
        stock: 18,
        description:
          'Knitted in a quiet 14-gauge stitch for year-round weight. Slightly dropped shoulder and fine-ribbed cuffs that hold their shape through years of wear.',
        care_notes: 'Hand wash cold with mild wool detergent; reshape and dry flat.',
        image_url: '/assets/products/merino-knit.jpg',
        featured: 1
      },
      {
        slug: 'atelier-double-faced-overcoat',
        name: 'Atelier Double-Faced Overcoat',
        category: 'Essentials',
        price_cents: 78000,
        fabric: '90% Virgin Wool, 10% Cashmere',
        color: 'Deep Slate Charcoal',
        sizes: ['XS', 'S', 'M', 'L'],
        stock: 7,
        description:
          'Unlined architectural silhouette hand-finished with invisible seams. Cut with generous room to layer effortlessly over knitwear or tailoring.',
        care_notes: 'Specialist dry clean only. Air between wears on a wide cedar hanger.',
        image_url: '/assets/products/wool-coat.jpg',
        featured: 1
      },
      {
        slug: 'pleated-virgin-wool-trouser',
        name: 'Pleated Virgin Wool Trouser',
        category: 'Essentials',
        price_cents: 34000,
        fabric: '100% Compact Virgin Wool Twill',
        color: 'Warm Charcoal Taupe',
        sizes: ['XS', 'S', 'M', 'L', 'XL'],
        stock: 14,
        description:
          'High-waisted wide-leg trouser with deep forward pleats and a clean concealed hook closure. Engineered for fluid movement and crisp drape.',
        care_notes: 'Dry clean or gentle steam vertically.',
        image_url: '/assets/products/wide-trousers.jpg',
        featured: 1
      },
      {
        slug: 'champagne-bias-silk-slip',
        name: 'Champagne Bias Silk Slip',
        category: 'Evening',
        price_cents: 52000,
        fabric: '100% 30-Momme Heavy Mulberry Silk',
        color: 'Liquid Champagne',
        sizes: ['XS', 'S', 'M', 'L'],
        stock: 9,
        description:
          'Cut on the true bias from heavy liquid silk charmeuse so it skims the body without clinging. Finished with French seams and slender rolled straps.',
        care_notes: 'Dry clean only. Steam lightly from the reverse side.',
        image_url: '/assets/products/silk-slip.jpg',
        featured: 1
      },
      {
        slug: 'nocturne-wool-silk-blazer',
        name: 'Nocturne Wool-Silk Blazer',
        category: 'Evening',
        price_cents: 64000,
        fabric: '72% Barathea Wool, 28% Mulberry Silk',
        color: 'Midnight Slate',
        sizes: ['XS', 'S', 'M', 'L', 'XL'],
        stock: 4,
        description:
          'Softly structured evening jacket with muted silk peak lapels and horn buttons. Composed enough for formal dinners, relaxed enough over a knit.',
        care_notes: 'Specialist dry clean only.',
        image_url: '/assets/products/tailored-blazer.jpg',
        featured: 1
      },
      {
        slug: 'sculpted-atelier-leather-tote',
        name: 'Sculpted Atelier Leather Tote',
        category: 'Objects',
        price_cents: 59000,
        fabric: 'Full-Grain Vegetable-Tanned Calfskin',
        color: 'Espresso Charcoal',
        sizes: ['One Size'],
        stock: 6,
        description:
          'Minimal architectural carryall crafted from matte full-grain leather with tonal suede lining and brushed champagne hardware. Ages with a quiet patina.',
        care_notes: 'Wipe with a dry soft cloth; store stuffed in its cotton dust bag.',
        image_url: '/assets/products/atelier-tote.jpg',
        featured: 1
      }
    ];

    const insertProduct = db.prepare(`
      INSERT INTO products (
        slug, name, category, price_cents, fabric, color, sizes_json,
        stock, description, care_notes, image_url, featured, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    for (const p of initialProducts) {
      insertProduct.run(
        p.slug,
        p.name,
        p.category,
        p.price_cents,
        p.fabric,
        p.color,
        JSON.stringify(p.sizes),
        p.stock,
        p.description,
        p.care_notes,
        p.image_url,
        p.featured
      );
    }
  }

  const orderCount = db.prepare('SELECT COUNT(*) AS count FROM orders').get().count;
  if (orderCount === 0) {
    const coat = db.prepare('SELECT id, name, price_cents FROM products WHERE slug = ?').get('atelier-double-faced-overcoat');
    const knit = db.prepare('SELECT id, name, price_cents FROM products WHERE slug = ?').get('sable-merino-crewneck');
    const slip = db.prepare('SELECT id, name, price_cents FROM products WHERE slug = ?').get('champagne-bias-silk-slip');

    if (coat && knit && slip) {
      const insertOrder = db.prepare(`
        INSERT INTO orders (
          order_number, customer_name, customer_email, shipping_address,
          city, country, notes, subtotal_cents, shipping_cents, total_cents, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertItem = db.prepare(`
        INSERT INTO order_items (order_id, product_id, product_name, size, quantity, unit_price_cents)
        VALUES (?, ?, ?, ?, ?, ?)
      `);

      const o1 = insertOrder.run(
        'ANV-2026-0101',
        'Clara Lindqvist',
        'clara.lindqvist@example.com',
        '14 Nybrogatan',
        'Stockholm',
        'Sweden',
        'Please include cedar garment bag.',
        coat.price_cents + knit.price_cents,
        0,
        coat.price_cents + knit.price_cents,
        'delivered',
        '2026-12-08 14:22:00'
      );
      insertItem.run(o1.lastInsertRowid, coat.id, coat.name, 'M', 1, coat.price_cents);
      insertItem.run(o1.lastInsertRowid, knit.id, knit.name, 'M', 1, knit.price_cents);

      const o2 = insertOrder.run(
        'ANV-2026-0102',
        'Elena Moreau',
        'elena.moreau@example.com',
        '28 Rue des Francs-Bourgeois',
        'Paris',
        'France',
        'Evening dinner on Friday.',
        slip.price_cents,
        0,
        slip.price_cents,
        'confirmed',
        '2026-12-12 18:05:00'
      );
      insertItem.run(o2.lastInsertRowid, slip.id, slip.name, 'S', 1, slip.price_cents);
    }
  }

  const inquiryCount = db.prepare('SELECT COUNT(*) AS count FROM inquiries').get().count;
  if (inquiryCount === 0) {
    const insertInq = db.prepare(`
      INSERT INTO inquiries (name, email, subject, message, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertInq.run(
      'Kenji Sato',
      'kenji.sato@example.com',
      'ANIRVIA — Private Fitting',
      'Hello, I would love to inquire about sizing and sleeve measurements for the Atelier Double-Faced Overcoat in size L.',
      'new',
      '2026-12-13 09:40:00'
    );
    insertInq.run(
      'Maya Alverez',
      'maya.alverez@example.com',
      'ANIRVIA — Evening Styling',
      'Could you advise whether the Champagne Bias Silk Slip pairs well under the Nocturne Wool-Silk Blazer?',
      'replied',
      '2026-12-11 16:15:00'
    );
  }
}

function getDb() {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  dbInstance = new DatabaseSync(DB_PATH);
  const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
  dbInstance.exec(schema);
  seedIfEmpty(dbInstance);
  return dbInstance;
}

module.exports = {
  getDb,
  formatProduct,
  DB_PATH
};
