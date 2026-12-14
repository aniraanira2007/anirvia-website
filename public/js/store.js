(() => {
  const state = {
    products: [],
    activeCategory: 'ALL',
    search: '',
    selectedProduct: null,
    selectedSize: null,
    bag: loadBag(),
    checkoutMode: false,
    lastOrder: null,
    stylistHistory: []
  };

  function loadBag() {
    try {
      const raw = localStorage.getItem('anirvia_bag_v1');
      const parsed = JSON.parse(raw || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveBag() {
    localStorage.setItem('anirvia_bag_v1', JSON.stringify(state.bag));
    updateBagCount();
  }

  function formatMoney(cents) {
    return `$${(cents / 100).toLocaleString('en-US', {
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

  function updateBagCount() {
    const count = state.bag.reduce((sum, item) => sum + item.quantity, 0);
    document.getElementById('bagCount').textContent = String(count);
  }

  async function fetchHealth() {
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      const badge = document.getElementById('aiProviderBadge');
      const map = {
        gemini: 'GEMINI AI CONNECTED',
        openai: 'OPENAI CONNECTED',
        'catalog-fallback': 'ATELIER CATALOG AI'
      };
      badge.textContent = map[data.aiProvider] || 'ATELIER AI';
    } catch {
      document.getElementById('aiProviderBadge').textContent = 'ATELIER AI';
    }
  }

  async function fetchProducts() {
    const params = new URLSearchParams();
    if (state.activeCategory !== 'ALL') params.set('category', state.activeCategory);
    if (state.search.trim()) params.set('q', state.search.trim());

    const grid = document.getElementById('productGrid');
    try {
      const res = await fetch(`/api/products?${params.toString()}`);
      const data = await res.json();
      state.products = data.products || [];
      renderProducts();
    } catch {
      grid.innerHTML = '<div class="empty-state">Unable to load collection. Please refresh.</div>';
    }
  }

  function renderProducts() {
    const grid = document.getElementById('productGrid');
    if (!state.products.length) {
      grid.innerHTML = '<div class="empty-state">No pieces match this filter right now.</div>';
      return;
    }

    grid.innerHTML = state.products
      .map((p) => {
        let badge = '';
        if (p.stock === 0) {
          badge = '<span class="product-badge sold sans">ARCHIVE / SOLD</span>';
        } else if (p.stock <= 5) {
          badge = `<span class="product-badge low sans">${p.stock} LEFT</span>`;
        }
        return `
          <article class="product-card" data-product-id="${p.id}" tabindex="0" role="button" aria-label="View ${escapeHtml(p.name)}">
            <div class="product-media">
              <img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" loading="lazy">
              ${badge}
            </div>
            <div class="product-info">
              <div class="product-meta-row">
                <span class="product-cat sans">${escapeHtml(p.category)}</span>
                <span class="product-price">${formatMoney(p.price_cents)}</span>
              </div>
              <h3 class="product-title">${escapeHtml(p.name)}</h3>
              <p class="product-fabric">${escapeHtml(p.fabric)}</p>
              <div class="product-card-footer sans">
                <span>${escapeHtml(p.color)}</span>
                <span>VIEW PIECE &rarr;</span>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function openProductModal(product) {
    state.selectedProduct = product;
    state.selectedSize = (product.sizes && product.sizes[0]) || 'One Size';

    document.getElementById('modalImg').src = product.image_url;
    document.getElementById('modalImg').alt = product.name;
    document.getElementById('modalCategory').textContent = product.category;
    document.getElementById('modalTitle').textContent = product.name;
    document.getElementById('modalPrice').textContent = formatMoney(product.price_cents);
    document.getElementById('modalDesc').textContent = product.description;
    document.getElementById('modalFabric').textContent = product.fabric || 'Natural fiber';
    document.getElementById('modalColor').textContent = product.color || 'Atelier neutral';
    document.getElementById('modalCare').textContent = product.care_notes || 'Specialist care recommended.';
    document.getElementById('modalStock').textContent =
      product.stock > 0 ? `${product.stock} pieces in atelier` : 'Currently sold out';

    const sizesWrap = document.getElementById('modalSizes');
    sizesWrap.innerHTML = (product.sizes || ['One Size'])
      .map(
        (sz) =>
          `<button type="button" class="size-pill sans ${sz === state.selectedSize ? 'active' : ''}" data-size="${escapeHtml(sz)}">${escapeHtml(sz)}</button>`
      )
      .join('');

    const addBtn = document.getElementById('modalAddBtn');
    addBtn.disabled = product.stock <= 0;
    addBtn.textContent = product.stock > 0 ? 'ADD TO BAG' : 'SOLD OUT';

    document.getElementById('productModalOverlay').classList.remove('hidden');
  }

  function closeProductModal() {
    document.getElementById('productModalOverlay').classList.add('hidden');
  }

  function addToBag(product, size) {
    const existing = state.bag.find(
      (item) => item.product_id === product.id && item.size === size
    );
    if (existing) {
      if (existing.quantity < product.stock) existing.quantity += 1;
    } else {
      state.bag.push({
        product_id: product.id,
        name: product.name,
        price_cents: product.price_cents,
        image_url: product.image_url,
        size,
        quantity: 1
      });
    }
    state.lastOrder = null;
    state.checkoutMode = false;
    saveBag();
    closeProductModal();
    openBagDrawer();
  }

  function openBagDrawer() {
    renderBagDrawer();
    document.getElementById('bagDrawerOverlay').classList.remove('hidden');
  }

  function closeBagDrawer() {
    document.getElementById('bagDrawerOverlay').classList.add('hidden');
  }

  function renderBagDrawer() {
    const body = document.getElementById('bagBody');
    const foot = document.getElementById('bagFoot');

    if (state.lastOrder) {
      const o = state.lastOrder;
      body.innerHTML = `
        <div class="order-receipt">
          <h3>Order Received</h3>
          <p style="margin:0 0 0.8rem">Thank you. Your atelier order has been recorded.</p>
          <p class="sans" style="font-size:0.85rem;color:var(--champ);margin:0 0 1rem">${escapeHtml(o.order_number)}</p>
          <p style="font-size:0.98rem;color:var(--mute);margin:0">
            Status: <strong>${escapeHtml(o.status)}</strong> &middot; Total: <strong>${formatMoney(o.total_cents)}</strong>
          </p>
        </div>
      `;
      foot.innerHTML = `<button type="button" class="btn sans" style="width:100%" id="continueAfterOrder">CONTINUE BROWSING</button>`;
      document.getElementById('continueAfterOrder').onclick = () => {
        state.lastOrder = null;
        closeBagDrawer();
      };
      return;
    }

    if (!state.bag.length) {
      body.innerHTML = '<div class="empty-state">Your bag is quiet and empty.</div>';
      foot.innerHTML = `<button type="button" class="btn btn-muted sans" style="width:100%" id="browseFromBag">EXPLORE COLLECTION</button>`;
      document.getElementById('browseFromBag').onclick = () => {
        closeBagDrawer();
        location.hash = '#collection';
      };
      return;
    }

    const subtotal = state.bag.reduce((sum, i) => sum + i.price_cents * i.quantity, 0);
    const shipping = subtotal >= 40000 ? 0 : 2000;
    const total = subtotal + shipping;

    if (!state.checkoutMode) {
      body.innerHTML = state.bag
        .map(
          (item, idx) => `
            <div class="bag-item">
              <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}">
              <div class="bag-item-info">
                <div class="bag-item-name">${escapeHtml(item.name)}</div>
                <div class="bag-item-meta">Size ${escapeHtml(item.size)} &middot; ${formatMoney(item.price_cents)}</div>
                <div>
                  <span class="qty-controls">
                    <button type="button" data-qty-delta="-1" data-idx="${idx}" aria-label="Decrease quantity">&minus;</button>
                    <span>${item.quantity}</span>
                    <button type="button" data-qty-delta="1" data-idx="${idx}" aria-label="Increase quantity">+</button>
                  </span>
                  <button type="button" class="remove-link sans" data-remove-idx="${idx}">REMOVE</button>
                </div>
              </div>
            </div>
          `
        )
        .join('');

      foot.innerHTML = `
        <div class="summary-line"><span>Subtotal</span><span>${formatMoney(subtotal)}</span></div>
        <div class="summary-line"><span>Courier Shipping</span><span>${shipping === 0 ? 'Complimentary' : formatMoney(shipping)}</span></div>
        <div class="summary-line total"><span>Total</span><span>${formatMoney(total)}</span></div>
        <button type="button" class="btn btn-primary sans" style="width:100%;margin-top:1rem" id="proceedCheckoutBtn">PROCEED TO CHECKOUT</button>
      `;

      document.getElementById('proceedCheckoutBtn').onclick = () => {
        state.checkoutMode = true;
        renderBagDrawer();
      };
    } else {
      body.innerHTML = `
        <button type="button" class="nav-link-btn sans" id="backToBagBtn" style="margin-bottom:1rem">&larr; BACK TO BAG</button>
        <form id="checkoutForm">
          <div class="field">
            <label class="sans" for="chkName">FULL NAME</label>
            <input id="chkName" name="customer_name" required placeholder="Elena Moreau">
          </div>
          <div class="field">
            <label class="sans" for="chkEmail">EMAIL</label>
            <input id="chkEmail" name="customer_email" type="email" required placeholder="elena@example.com">
          </div>
          <div class="field">
            <label class="sans" for="chkAddr">SHIPPING ADDRESS</label>
            <input id="chkAddr" name="shipping_address" required placeholder="Street &amp; apartment">
          </div>
          <div class="form-grid">
            <div class="field">
              <label class="sans" for="chkCity">CITY</label>
              <input id="chkCity" name="city" required placeholder="Paris">
            </div>
            <div class="field">
              <label class="sans" for="chkCountry">COUNTRY</label>
              <input id="chkCountry" name="country" required placeholder="France">
            </div>
          </div>
          <div class="field">
            <label class="sans" for="chkNotes">ATELIER NOTES (OPTIONAL)</label>
            <textarea id="chkNotes" name="notes" rows="2" placeholder="Gift wrap, fit preference, delivery note…"></textarea>
          </div>
          <div id="checkoutError" class="form-status err"></div>
        </form>
      `;

      foot.innerHTML = `
        <div class="summary-line total" style="border-top:none;margin-top:0;padding-top:0">
          <span>Order Total</span><span>${formatMoney(total)}</span>
        </div>
        <button type="submit" form="checkoutForm" class="btn btn-primary sans" style="width:100%;margin-top:0.8rem" id="placeOrderBtn">PLACE ORDER</button>
      `;

      document.getElementById('backToBagBtn').onclick = () => {
        state.checkoutMode = false;
        renderBagDrawer();
      };

      document.getElementById('checkoutForm').onsubmit = handleCheckoutSubmit;
    }
  }

  async function handleCheckoutSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const errEl = document.getElementById('checkoutError');
    const btn = document.getElementById('placeOrderBtn');
    errEl.textContent = '';
    btn.disabled = true;
    btn.textContent = 'RECORDING ORDER…';

    const payload = {
      customer_name: form.customer_name.value.trim(),
      customer_email: form.customer_email.value.trim(),
      shipping_address: form.shipping_address.value.trim(),
      city: form.city.value.trim(),
      country: form.country.value.trim(),
      notes: form.notes.value.trim(),
      items: state.bag.map((i) => ({
        product_id: i.product_id,
        size: i.size,
        quantity: i.quantity
      }))
    };

    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Order failed.');

      state.lastOrder = data.order;
      state.bag = [];
      state.checkoutMode = false;
      saveBag();
      renderBagDrawer();
      fetchProducts(); // Refresh live stock counts from SQLite
    } catch (err) {
      errEl.textContent = err.message;
      btn.disabled = false;
      btn.textContent = 'PLACE ORDER';
    }
  }

  function appendChatMessage(role, text, recommended = []) {
    const box = document.getElementById('stylistMessages');
    const div = document.createElement('div');
    div.className = `chat-msg ${role}`;

    let recsHtml = '';
    if (recommended && recommended.length) {
      recsHtml = `<div class="chat-recs">${recommended
        .map(
          (p) => `
          <button type="button" class="chat-rec-card" data-rec-slug="${escapeHtml(p.slug)}">
            <img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}">
            <span>
              <span class="chat-rec-name">${escapeHtml(p.name)}</span>
              <span class="chat-rec-price">${formatMoney(p.price_cents)}</span>
            </span>
          </button>`
        )
        .join('')}</div>`;
    }

    div.innerHTML = `
      <span class="chat-role sans">${role === 'user' ? 'YOU' : 'ANIRVIA STYLIST'}</span>
      <p class="chat-text">${escapeHtml(text)}</p>
      ${recsHtml}
    `;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  async function askStylist(message) {
    const sendBtn = document.getElementById('stylistSendBtn');
    const input = document.getElementById('stylistInput');
    appendChatMessage('user', message);
    input.value = '';
    sendBtn.disabled = true;
    sendBtn.textContent = '…';

    try {
      const res = await fetch('/api/ai/stylist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history: state.stylistHistory })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Stylist unavailable.');

      state.stylistHistory.push({ role: 'user', content: message });
      state.stylistHistory.push({ role: 'assistant', content: data.reply });
      appendChatMessage('assistant', data.reply, data.recommended || []);
    } catch (err) {
      appendChatMessage('assistant', err.message || 'Unable to reach stylist right now.');
    } finally {
      sendBtn.disabled = false;
      sendBtn.textContent = 'ASK';
    }
  }

  function bindEvents() {
    // Filter tabs
    document.querySelectorAll('.filter-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.filter-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        state.activeCategory = tab.dataset.category;
        fetchProducts();
      });
    });

    // Search debounce
    let searchTimer = null;
    document.getElementById('catalogSearch').addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.search = e.target.value;
        fetchProducts();
      }, 220);
    });

    // Open product modal
    const grid = document.getElementById('productGrid');
    grid.addEventListener('click', (e) => {
      const card = e.target.closest('.product-card');
      if (!card) return;
      const prod = state.products.find((p) => p.id === Number(card.dataset.productId));
      if (prod) openProductModal(prod);
    });
    grid.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const card = e.target.closest('.product-card');
        if (!card) return;
        e.preventDefault();
        const prod = state.products.find((p) => p.id === Number(card.dataset.productId));
        if (prod) openProductModal(prod);
      }
    });

    // Product modal controls
    document.getElementById('closeProductModal').addEventListener('click', closeProductModal);
    document.getElementById('productModalOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'productModalOverlay') closeProductModal();
    });
    document.getElementById('modalSizes').addEventListener('click', (e) => {
      const pill = e.target.closest('.size-pill');
      if (!pill) return;
      state.selectedSize = pill.dataset.size;
      document.querySelectorAll('.size-pill').forEach((el) => el.classList.remove('active'));
      pill.classList.add('active');
    });
    document.getElementById('modalAddBtn').addEventListener('click', () => {
      if (state.selectedProduct) addToBag(state.selectedProduct, state.selectedSize);
    });

    // Bag drawer controls
    document.getElementById('openBagBtn').addEventListener('click', openBagDrawer);
    document.getElementById('closeBagBtn').addEventListener('click', closeBagDrawer);
    document.getElementById('bagDrawerOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'bagDrawerOverlay') closeBagDrawer();
    });
    document.getElementById('bagBody').addEventListener('click', (e) => {
      const deltaBtn = e.target.closest('[data-qty-delta]');
      if (deltaBtn) {
        const idx = Number(deltaBtn.dataset.idx);
        const delta = Number(deltaBtn.dataset.qtyDelta);
        if (state.bag[idx]) {
          state.bag[idx].quantity += delta;
          if (state.bag[idx].quantity <= 0) state.bag.splice(idx, 1);
          saveBag();
          renderBagDrawer();
        }
        return;
      }
      const removeBtn = e.target.closest('[data-remove-idx]');
      if (removeBtn) {
        state.bag.splice(Number(removeBtn.dataset.removeIdx), 1);
        saveBag();
        renderBagDrawer();
      }
    });

    // AI Stylist controls
    document.getElementById('stylistForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('stylistInput').value.trim();
      if (val) askStylist(val);
    });
    document.querySelectorAll('.prompt-chip').forEach((chip) => {
      chip.addEventListener('click', () => askStylist(chip.dataset.prompt));
    });
    document.getElementById('stylistMessages').addEventListener('click', async (e) => {
      const card = e.target.closest('[data-rec-slug]');
      if (!card) return;
      const slug = card.dataset.recSlug;
      let prod = state.products.find((p) => p.slug === slug);
      if (!prod) {
        try {
          const res = await fetch(`/api/products/${encodeURIComponent(slug)}`);
          if (res.ok) prod = (await res.json()).product;
        } catch {
          return;
        }
      }
      if (prod) openProductModal(prod);
    });

    // Contact inquiry form
    document.getElementById('inquiryForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const statusEl = document.getElementById('inquiryStatus');
      statusEl.className = 'form-status';
      statusEl.textContent = 'Sending to atelier…';

      try {
        const res = await fetch('/api/inquiries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: form.name.value.trim(),
            email: form.email.value.trim(),
            subject: form.subject.value.trim() || 'Private Inquiry',
            message: form.message.value.trim()
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not send inquiry.');
        statusEl.className = 'form-status ok';
        statusEl.textContent = 'Thank you. Your inquiry has been received by the ANIRVIA atelier.';
        form.reset();
      } catch (err) {
        statusEl.className = 'form-status err';
        statusEl.textContent = err.message;
      }
    });

    // Order tracking modal
    const trackOverlay = document.getElementById('trackModalOverlay');
    document.getElementById('openTrackBtn').addEventListener('click', () => {
      trackOverlay.classList.remove('hidden');
    });
    document.getElementById('closeTrackModal').addEventListener('click', () => {
      trackOverlay.classList.add('hidden');
    });
    trackOverlay.addEventListener('click', (e) => {
      if (e.target === trackOverlay) trackOverlay.classList.add('hidden');
    });
    document.getElementById('trackForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const orderNum = document.getElementById('trackInput').value.trim();
      const out = document.getElementById('trackResult');
      out.innerHTML = '<span style="color:var(--mute)">Looking up order…</span>';
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(orderNum)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Not found.');
        const o = data.order;
        out.innerHTML = `
          <div style="border:1px solid var(--line);padding:1.1rem;background:var(--deep)">
            <div class="sans" style="font-size:0.72rem;color:var(--champ)">${escapeHtml(o.order_number)} &middot; ${escapeHtml(o.status)}</div>
            <p style="margin:0.4rem 0;color:var(--mute)">${escapeHtml(o.customer_name)} &mdash; ${escapeHtml(o.city)}, ${escapeHtml(o.country)}</p>
            <ul style="margin:0.6rem 0;padding-left:1.2rem;font-size:1rem">
              ${o.items.map((i) => `<li>${escapeHtml(i.product_name)} (${escapeHtml(i.size)}) &times; ${i.quantity}</li>`).join('')}
            </ul>
            <div style="border-top:1px solid var(--line-soft);padding-top:0.6rem">Total: <strong>${formatMoney(o.total_cents)}</strong></div>
          </div>
        `;
      } catch (err) {
        out.innerHTML = `<span class="form-status err">${escapeHtml(err.message)}</span>`;
      }
    });

    // Escape closes modals/drawers
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeProductModal();
        closeBagDrawer();
        trackOverlay.classList.add('hidden');
      }
    });
  }

  updateBagCount();
  bindEvents();
  fetchHealth();
  fetchProducts();
})();
