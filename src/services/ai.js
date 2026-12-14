const { getDb, formatProduct } = require('../db/database');

function getActiveProvider() {
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
    return 'gemini';
  }
  if (process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim()) {
    return 'openai';
  }
  return 'catalog-fallback';
}

function logAiInteraction(scope, provider, prompt, response) {
  try {
    const db = getDb();
    db.prepare(
      'INSERT INTO ai_logs (scope, provider, prompt, response) VALUES (?, ?, ?, ?)'
    ).run(scope, provider, String(prompt).slice(0, 1500), String(response).slice(0, 4000));
  } catch {
    // Non-blocking log
  }
}

async function callGemini(systemPrompt, userPrompt) {
  const apiKey = process.env.GEMINI_API_KEY.trim();
  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.6, maxOutputTokens: 600 }
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('').trim();
  if (!text) throw new Error('Empty response from Gemini API');
  return text;
}

async function callOpenAI(systemPrompt, userPrompt) {
  const apiKey = process.env.OPENAI_API_KEY.trim();
  const model = (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim();

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.6,
      max_tokens: 600,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API ${res.status}: ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Empty response from OpenAI API');
  return text;
}

function scoreProductForQuery(product, queryLower) {
  let score = 0;
  const hay = [
    product.name,
    product.category,
    product.fabric,
    product.color,
    product.description
  ]
    .join(' ')
    .toLowerCase();

  const words = queryLower.split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  for (const w of words) {
    if (hay.includes(w)) score += 3;
  }

  // Occasion & style heuristics
  if (/(evening|dinner|gala|party|formal|date|night|cocktail|wedding)/.test(queryLower)) {
    if (product.category === 'Evening') score += 8;
    if (product.slug.includes('tote')) score += 2;
  }
  if (/(everyday|work|office|daily|casual|travel|minimal|layer|winter|cold|warm)/.test(queryLower)) {
    if (product.category === 'Essentials') score += 7;
    if (/(winter|cold|warm|coat|layer)/.test(queryLower) && /(wool|merino|cashmere|coat)/.test(hay)) score += 5;
  }
  if (/(bag|tote|gift|accessory|object|leather|carry)/.test(queryLower)) {
    if (product.category === 'Objects') score += 10;
  }
  if (/(silk|dress|slip|champagne)/.test(queryLower) && hay.includes('silk')) score += 8;
  if (/(blazer|jacket|suit|tailor)/.test(queryLower) && /(blazer|trouser)/.test(hay)) score += 7;

  // Budget filter hint
  const underMatch = queryLower.match(/(?:under|below|less than|<)\s*\$?\s*(\d+)/);
  if (underMatch) {
    const budget = Number(underMatch[1]);
    if (product.price <= budget) score += 6;
    else score -= 6;
  }

  if (product.stock > 0) score += 1;
  return score;
}

function buildFallbackStylistReply(message, products) {
  const q = message.toLowerCase();
  const ranked = products
    .filter((p) => p.active)
    .map((p) => ({ product: p, score: scoreProductForQuery(p, q) }))
    .sort((a, b) => b.score - a.score);

  const recommended = ranked.slice(0, 3).map((r) => r.product);

  if (/(size|sizing|fit|measure)/.test(q)) {
    return {
      reply:
        'ANIRVIA pieces are cut with an unhurried, architectural ease. For tailored silhouettes like the Atelier Double-Faced Overcoat and Nocturne Wool-Silk Blazer, take your usual size for clean layering, or size down one for a closer shoulder. Let me know your height or preferred fit and I can refine the recommendation.',
      recommended
    };
  }

  if (/(care|wash|clean|fabric|wool|silk|leather)/.test(q)) {
    return {
      reply:
        'Every ANIRVIA garment is chosen to soften gracefully over time: air wool outerwear on wide cedar hangers between wears, hand-wash fine merino cold and dry flat, and steam heavy mulberry silk gently from the reverse. Here are the pieces I recommend looking at:',
      recommended
    };
  }

  if (/(evening|dinner|formal|date|night|wedding)/.test(q)) {
    return {
      reply:
        'For an understated evening presence, pair the Champagne Bias Silk Slip with the Nocturne Wool-Silk Blazer draped softly over the shoulders—luminous silk tempered by matte midnight wool. Finish with the Sculpted Atelier Leather Tote if you need quiet structure.',
      recommended
    };
  }

  const names = recommended
    .map((p) => `${p.name} ($${p.price.toFixed(0)} — ${p.fabric})`)
    .join('; ');

  return {
    reply: `Based on what you shared, I would begin with a quiet, tonal pairing from our current atelier selection: ${names}. Each piece is designed to layer effortlessly together without visual noise. Select any piece below to inspect fabric details and available sizes.`,
    recommended
  };
}

async function runStylist(message, history = []) {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM products WHERE active = 1 ORDER BY featured DESC, id ASC').all();
  const products = rows.map(formatProduct);

  const catalogText = products
    .map(
      (p) =>
        `- ${p.name} [slug: ${p.slug}] | Category: ${p.category} | Price: $${p.price} | Color: ${p.color} | Fabric: ${p.fabric} | Sizes: ${p.sizes.join(', ')} | Stock: ${p.stock} | Description: ${p.description}`
    )
    .join('\n');

  const systemPrompt = `You are the private personal stylist for ANIRVIA, a quiet luxury clothing brand ("Quiet things, chosen with care.").
Tone: calm, refined, understated, concise (2-4 sentences). Never pushy or overly salesy.
Always recommend concrete pieces ONLY from the live ANIRVIA catalog below, referencing their exact names and explaining how the fabrics/silhouettes work together.
Live Catalog:
${catalogText}`;

  const recentContext = Array.isArray(history)
    ? history
        .slice(-4)
        .map((h) => `${h.role === 'user' ? 'Client' : 'Stylist'}: ${h.content}`)
        .join('\n')
    : '';
  const fullPrompt = recentContext ? `${recentContext}\nClient: ${message}` : message;

  const provider = getActiveProvider();
  const fallback = buildFallbackStylistReply(message, products);

  if (provider === 'gemini' || provider === 'openai') {
    try {
      const reply =
        provider === 'gemini'
          ? await callGemini(systemPrompt, fullPrompt)
          : await callOpenAI(systemPrompt, fullPrompt);

      // Pick products mentioned in the AI response, else fall back to top ranked matches
      const mentioned = products.filter((p) =>
        reply.toLowerCase().includes(p.name.toLowerCase())
      );
      const recommended = (mentioned.length > 0 ? mentioned : fallback.recommended).slice(0, 3);
      logAiInteraction('stylist', provider, message, reply);
      return { reply, recommended, provider };
    } catch (err) {
      const reply = fallback.reply;
      logAiInteraction('stylist', `${provider}-fallback`, message, `${err.message} | ${reply}`);
      return {
        reply,
        recommended: fallback.recommended,
        provider: 'catalog-fallback',
        notice: `Configured ${provider} key returned an error; served live catalog stylist fallback.`
      };
    }
  }

  logAiInteraction('stylist', 'catalog-fallback', message, fallback.reply);
  return {
    reply: fallback.reply,
    recommended: fallback.recommended,
    provider: 'catalog-fallback'
  };
}

async function runAdminAssistant({ mode, prompt, productDraft }) {
  const db = getDb();
  const products = db.prepare('SELECT * FROM products ORDER BY id ASC').all().map(formatProduct);
  const stats = db
    .prepare(
      `SELECT
        COUNT(*) AS total_orders,
        COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_cents ELSE 0 END), 0) AS revenue_cents,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_orders
      FROM orders`
    )
    .get();
  const lowStock = products.filter((p) => p.stock <= 5);
  const openInquiries = db
    .prepare("SELECT COUNT(*) AS count FROM inquiries WHERE status = 'new'")
    .get().count;

  const provider = getActiveProvider();

  if (mode === 'copywrite' && productDraft) {
    const name = productDraft.name || 'Untitled Garment';
    const category = productDraft.category || 'Essentials';
    const fabric = productDraft.fabric || 'natural luxury fiber';
    const color = productDraft.color || 'muted neutral';

    const systemPrompt =
      'You are the editorial copywriter for ANIRVIA, a quiet luxury clothing brand. Write a refined 2-sentence product description and a 1-sentence care note. Avoid hype words, exclamation marks, and clichés.';
    const userPrompt = `Write copy for:
Name: ${name}
Category: ${category}
Fabric: ${fabric}
Color: ${color}
Return plain JSON with keys "description" and "care_notes".`;

    const fallbackCopy = {
      description: `Tailored from ${fabric} in ${color}, the ${name} brings quiet structure to the ${category} wardrobe. Thoughtfully proportioned for fluid drape and longevity across seasons.`,
      care_notes: `Handle ${fabric.toLowerCase()} with gentle care; air after wear and specialist clean when needed.`
    };

    if (provider === 'gemini' || provider === 'openai') {
      try {
        const raw =
          provider === 'gemini'
            ? await callGemini(systemPrompt, userPrompt)
            : await callOpenAI(systemPrompt, userPrompt);
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
        if (parsed && parsed.description) {
          logAiInteraction('admin', provider, userPrompt, raw);
          return { ...parsed, provider };
        }
      } catch {
        // Fall through to editorial fallback
      }
    }
    logAiInteraction('admin', 'catalog-fallback', userPrompt, JSON.stringify(fallbackCopy));
    return { ...fallbackCopy, provider: 'catalog-fallback' };
  }

  // Store analyst mode
  const summarySnapshot = `Total revenue: $${(stats.revenue_cents / 100).toFixed(2)} across ${stats.total_orders} orders (${stats.pending_orders || 0} pending).
Active products: ${products.filter((p) => p.active).length} total.
Low stock items (<=5): ${lowStock.map((p) => `${p.name} (${p.stock} left)`).join(', ') || 'None'}.
Open customer inquiries: ${openInquiries}.`;

  const systemPrompt = `You are the merchandising and operations advisor for ANIRVIA clothing brand's admin dashboard. Be concise, analytical, and actionable based on these live SQL metrics:\n${summarySnapshot}`;

  const fallbackReply = `Live Atelier Summary:\n• Revenue: $${(stats.revenue_cents / 100).toFixed(2)} across ${stats.total_orders} orders (${stats.pending_orders || 0} pending fulfillment).\n• Inventory Watch: ${lowStock.length ? lowStock.map((p) => `${p.name} (${p.stock} left)`).join(', ') : 'All pieces comfortably stocked.'}\n• Client Inbox: ${openInquiries} new inquiry awaiting response.\n\nRecommendation: Prioritize replenishing low-stock evening tailoring before weekend demand, and feature your highest-margin Essentials alongside Evening pieces in private client replies.`;

  if (provider === 'gemini' || provider === 'openai') {
    try {
      const reply =
        provider === 'gemini'
          ? await callGemini(systemPrompt, prompt || 'Give me an executive store summary.')
          : await callOpenAI(systemPrompt, prompt || 'Give me an executive store summary.');
      logAiInteraction('admin', provider, prompt || 'summary', reply);
      return { reply, provider };
    } catch {
      // fall through
    }
  }

  logAiInteraction('admin', 'catalog-fallback', prompt || 'summary', fallbackReply);
  return { reply: fallbackReply, provider: 'catalog-fallback' };
}

module.exports = {
  getActiveProvider,
  runStylist,
  runAdminAssistant
};
