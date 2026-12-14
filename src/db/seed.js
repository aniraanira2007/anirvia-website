require('dotenv').config();
const { getDb, DB_PATH } = require('./database');

const db = getDb();
const products = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
const orders = db.prepare('SELECT COUNT(*) AS c FROM orders').get().c;
const inquiries = db.prepare('SELECT COUNT(*) AS c FROM inquiries').get().c;
console.log(`ANIRVIA SQLite ready at ${DB_PATH}`);
console.log(`Seeded: ${products} products, ${orders} orders, ${inquiries} inquiries.`);
