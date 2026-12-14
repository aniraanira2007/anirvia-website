require('dotenv').config();
const path = require('node:path');
const express = require('express');
const { getDb } = require('./db/database');
const publicRoutes = require('./routes/public');
const adminRoutes = require('./routes/admin');

const app = express();
const PORT = Number(process.env.PORT) || 4000;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// Initialize SQLite database & seed default catalog/admin on boot
getDb();

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Static assets & storefront
app.use(express.static(PUBLIC_DIR));

// REST API routes
app.use('/api', publicRoutes);
app.use('/api/admin', adminRoutes);

// Friendly page routes
app.get('/admin', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'admin.html'));
});

app.get('/', (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// Fallback JSON 404 for unknown API paths
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.listen(PORT, () => {
  console.log(`ANIRVIA storefront running at http://localhost:${PORT}`);
  console.log(`ANIRVIA admin dashboard at http://localhost:${PORT}/admin`);
});
