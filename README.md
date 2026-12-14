# ANIRVIA — Quiet Luxury Clothing Storefront & Atelier Platform

Full-stack clothing brand web application featuring:

1. **Customer Storefront (`/`)** — Live clothing catalog (`Essentials`, `Evening`, `Objects`), category filters & search, product detail modal with size selection & live stock, persistent shopping bag & transactional checkout, order tracking, private contact inquiry form, and an embedded **AI Personal Stylist**.
2. **Node.js + Express Backend (`src/server.js`)** — Clean REST API for catalog, orders, inquiries, AI concierge, and HMAC-authenticated admin management.
3. **SQL Database (`data/anirvia.db`)** — Native SQLite (`node:sqlite`) with normalized relational schema (`users`, `products`, `orders`, `order_items`, `inquiries`, `ai_logs`) and transactional stock management.
4. **AI API (`src/services/ai.js`)** — Plug-and-play support for **Google Gemini** (`GEMINI_API_KEY`) or **OpenAI** (`OPENAI_API_KEY`), plus a built-in live SQL catalog stylist & admin merchandising fallback that works immediately without keys.
5. **Protected Admin Dashboard (`/admin`)** — Live KPIs, category revenue breakdown, low-stock watch, full Product CRUD with **AI Write Description**, Order status management (with automatic stock restoration on cancellation), Inquiries inbox, and **AI Atelier Advisor**.

## Quick Start

```bash
npm install
npm start
```

- **Customer Storefront:** `http://localhost:4000`
- **Admin Dashboard:** `http://localhost:4000/admin`
- **Default Admin Login** (configure in `.env`):
  - Email: `admin@anirvia.com`
  - Password: `anirvia-admin-2026`

## Connecting a Live AI API Key

Edit `.env` (see `.env.example`) and add either key, then restart `npm start`:

```env
GEMINI_API_KEY=your_gemini_key_here
# or
OPENAI_API_KEY=your_openai_key_here
```

## Key API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/products` | List active clothing pieces (`?category=`, `?q=`) |
| `GET` | `/api/products/:slug` | Single piece details |
| `POST` | `/api/orders` | Create transactional order & deduct SQL stock |
| `GET` | `/api/orders/:orderNumber` | Track order status |
| `POST` | `/api/inquiries` | Submit private client inquiry |
| `POST` | `/api/ai/stylist` | AI Personal Stylist grounded in live SQL catalog |
| `POST` | `/api/admin/login` | Admin sign-in (sets `HttpOnly` auth cookie) |
| `GET` | `/api/admin/dashboard` | Live revenue, order, stock & inquiry KPIs |
| `GET/POST/PUT/DELETE` | `/api/admin/products` | Full inventory CRUD |
| `GET/PATCH` | `/api/admin/orders` | Order listing & status updates |
| `GET/PATCH/DELETE` | `/api/admin/inquiries` | Client inquiry inbox management |
| `POST` | `/api/admin/ai/assist` | AI copywriter (`copywrite`) & store analyst (`analyst`) |
