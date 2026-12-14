(() => {
  const state = {
    activeTab: 'overview',
    products: [],
    orders: [],
    inquiries: []
  };

  function formatMoney(cents) {
    return `$${((cents || 0) / 100).toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    })}`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      showLogin();
      throw new Error(data.error || 'Session expired.');
    }
    if (!res.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }

  function showLogin() {
    document.getElementById('loginView').classList.remove('hidden');
    document.getElementById('dashboardView').classList.add('hidden');
  }

  function showDashboard() {
    document.getElementById('loginView').classList.add('hidden');
    document.getElementById('dashboardView').classList.remove('hidden');
  }

  function setAiBadge(provider) {
    const map = {
      gemini: 'AI: GEMINI LIVE',
      openai: 'AI: OPENAI LIVE',
      'catalog-fallback': 'AI: CATALOG ENGINE'
    };
    document.getElementById('adminAiBadge').textContent = map[provider] || 'AI: READY';
  }

  async function loadAllData() {
    const [dash, prodRes, ordRes, inqRes] = await Promise.all([
      api('/api/admin/dashboard'),
      api('/api/admin/products'),
      api('/api/admin/orders'),
      api('/api/admin/inquiries')
    ]);

    state.products = prodRes.products || [];
    state.orders = ordRes.orders || [];
    state.inquiries = inqRes.inquiries || [];

    setAiBadge(dash.aiProvider);
    document.getElementById('navProdCount').textContent = String(state.products.length);
    document.getElementById('navOrderCount').textContent = String(state.orders.length);
    document.getElementById('navInqCount').textContent = String(
      state.inquiries.filter((i) => i.status === 'new').length
    );

    renderOverview(dash);
    renderProductsTable();
    renderOrdersTable();
    renderInquiriesTable();
  }

  function renderOverview(dash) {
    const k = dash.kpis;
    document.getElementById('kpiGrid').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label sans">TOTAL REVENUE</div>
        <div class="kpi-value">${formatMoney(k.revenue_cents)}</div>
        <div class="kpi-sub">Excludes cancelled orders</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label sans">ORDERS</div>
        <div class="kpi-value">${k.total_orders}</div>
        <div class="kpi-sub">${k.pending_orders} pending fulfillment</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label sans">ACTIVE PIECES</div>
        <div class="kpi-value">${k.active_products} / ${k.total_products}</div>
        <div class="kpi-sub">${k.low_stock_count} low stock (&le; 5)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label sans">INQUIRIES &amp; AI</div>
        <div class="kpi-value">${k.new_inquiries} new</div>
        <div class="kpi-sub">${k.ai_interactions} AI consultations logged</div>
      </div>
    `;

    // Category revenue bars
    const cats = dash.revenueByCategory || [];
    const maxRev = Math.max(...cats.map((c) => c.revenue_cents), 1);
    document.getElementById('categoryBars').innerHTML = cats.length
      ? cats
          .map(
            (c) => `
            <div class="bar-row">
              <div class="bar-head">
                <span>${escapeHtml(c.category)} (${c.units} sold)</span>
                <span>${formatMoney(c.revenue_cents)}</span>
              </div>
              <div class="bar-track">
                <div class="bar-fill" style="width:${Math.max(6, Math.round((c.revenue_cents / maxRev) * 100))}%"></div>
              </div>
            </div>`
          )
          .join('')
      : '<p style="color:var(--mute);font-style:italic">No completed orders yet.</p>';

    // Low stock
    const low = dash.lowStockProducts || [];
    document.getElementById('lowStockList').innerHTML = low.length
      ? low
          .map(
            (p) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:0.55rem 0;border-bottom:1px solid var(--line-soft)">
              <div>
                <div>${escapeHtml(p.name)}</div>
                <div style="font-size:0.88rem;color:var(--mute)">${escapeHtml(p.category)}</div>
              </div>
              <span class="status-pill status-pending sans">${p.stock} LEFT</span>
            </div>`
          )
          .join('')
      : '<p style="color:var(--ok);font-style:italic">All pieces are comfortably stocked.</p>';

    // Recent orders
    document.getElementById('recentOrdersBody').innerHTML = (dash.recentOrders || [])
      .map(
        (o) => `
        <tr>
          <td class="sans" style="font-size:0.7rem">${escapeHtml(o.order_number)}</td>
          <td>${escapeHtml(o.customer_name)}</td>
          <td>${escapeHtml(o.city)}, ${escapeHtml(o.country)}</td>
          <td>${o.item_count}</td>
          <td>${formatMoney(o.total_cents)}</td>
          <td><span class="status-pill status-${escapeHtml(o.status)} sans">${escapeHtml(o.status)}</span></td>
        </tr>`
      )
      .join('');
  }

  function renderProductsTable() {
    document.getElementById('productsTableBody').innerHTML = state.products
      .map(
        (p) => `
        <tr>
          <td>
            <div class="prod-cell">
              <img class="thumb" src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}">
              <div>
                <div>${escapeHtml(p.name)}</div>
                <div style="font-size:0.9rem;color:var(--mute);font-style:italic">${escapeHtml(p.fabric)}</div>
              </div>
            </div>
          </td>
          <td class="sans" style="font-size:0.65rem">${escapeHtml(p.category)}</td>
          <td>${formatMoney(p.price_cents)}</td>
          <td>
            <span class="status-pill ${p.stock <= 5 ? 'status-pending' : 'status-confirmed'} sans">${p.stock}</span>
          </td>
          <td style="font-size:0.92rem;color:var(--mute)">${escapeHtml((p.sizes || []).join(', '))}</td>
          <td>
            <span class="status-pill ${p.active ? 'status-confirmed' : 'status-archived'} sans">${p.active ? 'ACTIVE' : 'HIDDEN'}</span>
          </td>
          <td>
            <div class="actions-row">
              <button type="button" class="btn btn-muted btn-sm sans" data-edit-prod="${p.id}">EDIT</button>
              <button type="button" class="btn btn-danger btn-sm sans" data-del-prod="${p.id}">DELETE</button>
            </div>
          </td>
        </tr>`
      )
      .join('');
  }

  function renderOrdersTable() {
    const statuses = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'];
    document.getElementById('ordersTableBody').innerHTML = state.orders
      .map(
        (o) => `
        <tr>
          <td>
            <div class="sans" style="font-size:0.7rem">${escapeHtml(o.order_number)}</div>
            <div style="font-size:0.86rem;color:var(--mute)">${escapeHtml(o.created_at)}</div>
          </td>
          <td>
            <div>${escapeHtml(o.customer_name)} &middot; <span style="color:var(--mute)">${escapeHtml(o.customer_email)}</span></div>
            <div style="font-size:0.9rem;color:var(--mute)">${escapeHtml(o.shipping_address)}, ${escapeHtml(o.city)}, ${escapeHtml(o.country)}</div>
            ${o.notes ? `<div style="font-size:0.88rem;font-style:italic;color:var(--champ)">Note: ${escapeHtml(o.notes)}</div>` : ''}
          </td>
          <td>
            ${(o.items || [])
              .map((i) => `<div>${escapeHtml(i.product_name)} (${escapeHtml(i.size)}) &times; ${i.quantity}</div>`)
              .join('')}
          </td>
          <td>${formatMoney(o.total_cents)}</td>
          <td>
            <select class="inline-select" data-order-status="${o.id}" aria-label="Order status for ${escapeHtml(o.order_number)}">
              ${statuses
                .map((s) => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${s.toUpperCase()}</option>`)
                .join('')}
            </select>
          </td>
        </tr>`
      )
      .join('');
  }

  function renderInquiriesTable() {
    document.getElementById('inquiriesTableBody').innerHTML = state.inquiries.length
      ? state.inquiries
          .map(
            (inq) => `
            <tr>
              <td>
                <div>${escapeHtml(inq.name)}</div>
                <a href="mailto:${escapeHtml(inq.email)}?subject=Re:%20${encodeURIComponent(inq.subject)}" style="font-size:0.9rem;color:var(--mute);text-decoration:underline">${escapeHtml(inq.email)}</a>
              </td>
              <td>
                <div style="font-weight:400">${escapeHtml(inq.subject)}</div>
                <div style="color:var(--mute);font-size:0.98rem">${escapeHtml(inq.message)}</div>
              </td>
              <td><span class="status-pill status-${escapeHtml(inq.status)} sans">${escapeHtml(inq.status)}</span></td>
              <td>
                <div class="actions-row">
                  ${inq.status !== 'replied' ? `<button type="button" class="btn btn-muted btn-sm sans" data-inq-status="replied" data-inq-id="${inq.id}">REPLIED</button>` : ''}
                  ${inq.status !== 'archived' ? `<button type="button" class="btn btn-muted btn-sm sans" data-inq-status="archived" data-inq-id="${inq.id}">ARCHIVE</button>` : ''}
                  <button type="button" class="btn btn-danger btn-sm sans" data-inq-del="${inq.id}">DELETE</button>
                </div>
              </td>
            </tr>`
          )
          .join('')
      : '<tr><td colspan="4" style="text-align:center;color:var(--mute);font-style:italic">No customer inquiries yet.</td></tr>';
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.side-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('hidden', p.id !== `tab-${tab}`);
    });
    const titles = {
      overview: 'OVERVIEW',
      products: 'PRODUCTS & INVENTORY',
      orders: 'CLIENT ORDERS',
      inquiries: 'PRIVATE INQUIRIES',
      ai: 'AI ATELIER ADVISOR'
    };
    document.getElementById('pageTitle').textContent = titles[tab] || tab.toUpperCase();
  }

  function openProductModal(product = null) {
    document.getElementById('prodFormStatus').textContent = '';
    document.getElementById('productModalTitle').textContent = product ? 'EDIT PIECE' : 'NEW PIECE';
    document.getElementById('prodId').value = product ? product.id : '';
    document.getElementById('prodName').value = product ? product.name : '';
    document.getElementById('prodCategory').value = product ? product.category : 'Essentials';
    document.getElementById('prodPrice').value = product ? product.price : '';
    document.getElementById('prodStock').value = product ? product.stock : 10;
    document.getElementById('prodFabric').value = product ? product.fabric : '';
    document.getElementById('prodColor').value = product ? product.color : '';
    document.getElementById('prodSizes').value = product ? (product.sizes || []).join(', ') : 'XS, S, M, L';
    document.getElementById('prodImage').value = product ? product.image_url : '/assets/products/merino-knit.jpg';
    document.getElementById('prodDesc').value = product ? product.description : '';
    document.getElementById('prodCare').value = product ? product.care_notes : '';
    document.getElementById('prodFeatured').checked = product ? product.featured : true;
    document.getElementById('prodActive').checked = product ? product.active : true;
    document.getElementById('productModal').classList.remove('hidden');
  }

  function closeProductModal() {
    document.getElementById('productModal').classList.add('hidden');
  }

  async function runAdminAi(prompt) {
    const out = document.getElementById('adminAiOutput');
    const btn = document.getElementById('adminAiSendBtn');
    out.textContent = 'Analyzing live SQLite metrics…';
    btn.disabled = true;
    try {
      const data = await api('/api/admin/ai/assist', {
        method: 'POST',
        body: JSON.stringify({ mode: 'analyst', prompt })
      });
      out.textContent = data.reply;
      setAiBadge(data.provider);
    } catch (err) {
      out.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  }

  function bindEvents() {
    // Login
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('loginError');
      errEl.textContent = '';
      try {
        await fetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: document.getElementById('loginEmail').value.trim(),
            password: document.getElementById('loginPassword').value
          })
        }).then(async (res) => {
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Login failed.');
        });
        showDashboard();
        await loadAllData();
      } catch (err) {
        errEl.textContent = err.message;
      }
    });

    // Logout
    document.getElementById('logoutBtn').addEventListener('click', async () => {
      await fetch('/api/admin/logout', { method: 'POST' });
      showLogin();
    });

    // Sidebar tabs
    document.querySelectorAll('.side-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // New/Edit product modal
    document.getElementById('newProductBtn').addEventListener('click', () => openProductModal(null));
    document.getElementById('closeProdModalBtn').addEventListener('click', closeProductModal);
    document.getElementById('cancelProdModalBtn').addEventListener('click', closeProductModal);

    // AI Write Description inside product modal
    document.getElementById('aiCopyBtn').addEventListener('click', async () => {
      const btn = document.getElementById('aiCopyBtn');
      const status = document.getElementById('prodFormStatus');
      btn.disabled = true;
      btn.textContent = 'WRITING…';
      status.className = 'status-msg';
      status.textContent = '';
      try {
        const data = await api('/api/admin/ai/assist', {
          method: 'POST',
          body: JSON.stringify({
            mode: 'copywrite',
            productDraft: {
              name: document.getElementById('prodName').value.trim(),
              category: document.getElementById('prodCategory').value,
              fabric: document.getElementById('prodFabric').value.trim(),
              color: document.getElementById('prodColor').value.trim()
            }
          })
        });
        if (data.description) document.getElementById('prodDesc').value = data.description;
        if (data.care_notes) document.getElementById('prodCare').value = data.care_notes;
        status.className = 'status-msg ok';
        status.textContent = `Drafted via ${data.provider}.`;
      } catch (err) {
        status.className = 'status-msg err';
        status.textContent = err.message;
      } finally {
        btn.disabled = false;
        btn.textContent = '✦ AI WRITE DESCRIPTION';
      }
    });

    // Save product
    document.getElementById('productForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('prodId').value;
      const status = document.getElementById('prodFormStatus');
      status.className = 'status-msg';
      status.textContent = 'Saving…';

      const payload = {
        name: document.getElementById('prodName').value.trim(),
        category: document.getElementById('prodCategory').value,
        price: Number(document.getElementById('prodPrice').value),
        stock: Number(document.getElementById('prodStock').value),
        fabric: document.getElementById('prodFabric').value.trim(),
        color: document.getElementById('prodColor').value.trim(),
        sizes: document.getElementById('prodSizes').value,
        image_url: document.getElementById('prodImage').value.trim(),
        description: document.getElementById('prodDesc').value.trim(),
        care_notes: document.getElementById('prodCare').value.trim(),
        featured: document.getElementById('prodFeatured').checked,
        active: document.getElementById('prodActive').checked
      };

      try {
        if (id) {
          await api(`/api/admin/products/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
        } else {
          await api('/api/admin/products', { method: 'POST', body: JSON.stringify(payload) });
        }
        closeProductModal();
        await loadAllData();
      } catch (err) {
        status.className = 'status-msg err';
        status.textContent = err.message;
      }
    });

    // Product edit/delete clicks
    document.getElementById('productsTableBody').addEventListener('click', async (e) => {
      const editBtn = e.target.closest('[data-edit-prod]');
      if (editBtn) {
        const prod = state.products.find((p) => p.id === Number(editBtn.dataset.editProd));
        if (prod) openProductModal(prod);
        return;
      }
      const delBtn = e.target.closest('[data-del-prod]');
      if (delBtn) {
        const id = Number(delBtn.dataset.delProd);
        if (!confirm('Delete this piece from the SQLite catalog?')) return;
        await api(`/api/admin/products/${id}`, { method: 'DELETE' });
        await loadAllData();
      }
    });

    // Order status changes
    document.getElementById('ordersTableBody').addEventListener('change', async (e) => {
      const select = e.target.closest('[data-order-status]');
      if (!select) return;
      const id = Number(select.dataset.orderStatus);
      await api(`/api/admin/orders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: select.value })
      });
      await loadAllData();
    });

    // Inquiry actions
    document.getElementById('inquiriesTableBody').addEventListener('click', async (e) => {
      const statusBtn = e.target.closest('[data-inq-status]');
      if (statusBtn) {
        await api(`/api/admin/inquiries/${statusBtn.dataset.inqId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: statusBtn.dataset.inqStatus })
        });
        await loadAllData();
        return;
      }
      const delBtn = e.target.closest('[data-inq-del]');
      if (delBtn) {
        await api(`/api/admin/inquiries/${delBtn.dataset.inqDel}`, { method: 'DELETE' });
        await loadAllData();
      }
    });

    // Admin AI Advisor
    document.getElementById('adminAiForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const prompt = document.getElementById('adminAiPrompt').value.trim();
      if (prompt) runAdminAi(prompt);
    });
    document.querySelectorAll('.ai-quick-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('adminAiPrompt').value = btn.dataset.prompt;
        runAdminAi(btn.dataset.prompt);
      });
    });
  }

  async function init() {
    bindEvents();
    try {
      await api('/api/admin/me');
      showDashboard();
      await loadAllData();
    } catch {
      showLogin();
    }
  }

  init();
})();
