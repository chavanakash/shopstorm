const CATEGORIES = { audio: 'Audio', desk: 'Desk', kitchen: 'Kitchen', outdoor: 'Outdoor', travel: 'Travel' };

let products = [], cart = [], category = 'all', toastTimer;

const productById = (id) => products.find((p) => p.id === Number(id)) ?? { id, name: `Product ${id}`, priceCents: 0, tags: [] };
const categoryOf = (p) => Object.keys(CATEGORIES).find((c) => p.tags.includes(c)) ?? 'desk';
function picture(p) {
  const box = art(p.id);
  box.classList.add(categoryOf(p));
  return box;
}

/* Catalog */
function renderFilters() {
  $('filters').replaceChildren(...[['all', 'All'], ...Object.entries(CATEGORIES)].map(([key, label]) => {
    const b = el('button', { type: 'button', textContent: label, onclick: () => { category = key; renderFilters(); renderProducts(); $('filters').querySelector('[aria-pressed=true]').focus(); } });
    b.setAttribute('aria-pressed', key === category);
    return b;
  }));
}

function renderProducts() {
  const query = $('search').value.trim().toLowerCase();
  const order = {
    featured: (a, b) => a.id - b.id, low: (a, b) => a.priceCents - b.priceCents,
    high: (a, b) => b.priceCents - a.priceCents, name: (a, b) => a.name.localeCompare(b.name),
  }[$('sort').value];
  const shown = products
    .filter((p) => category === 'all' || p.tags.includes(category))
    .filter((p) => `${p.name} ${p.description} ${p.tags.join(' ')}`.toLowerCase().includes(query))
    .sort(order);

  $('result-count').textContent = `${shown.length} ${shown.length === 1 ? 'product' : 'products'}`;
  if (!shown.length) {
    $('products').replaceChildren(el('div', { className: 'message' }, el('p', { textContent: 'No products match.' }),
      el('button', { className: 'link', textContent: 'Show all products', onclick: () => { $('search').value = ''; category = 'all'; renderFilters(); renderProducts(); } })));
    return;
  }
  $('products').replaceChildren(...shown.map((p) => {
    const add = el('button', { className: 'add', textContent: 'Add to cart', onclick: () => addToCart(p, add) });
    add.setAttribute('aria-label', `Add ${p.name} to cart`);
    return el('article', { className: 'product' }, picture(p), el('h2', { textContent: p.name }), el('p', { textContent: p.description }),
      el('div', { className: 'buy' }, el('span', { className: 'price', textContent: money(p.priceCents) }), add));
  }));
}

/* Cart */
function renderCart() {
  const count = cart.reduce((n, i) => n + i.quantity, 0);
  $('count').textContent = count;
  $('open-cart').setAttribute('aria-label', `Cart, ${count} ${count === 1 ? 'item' : 'items'}`);
  $('cart-foot').hidden = !cart.length;
  $('total').textContent = money(cart.reduce((sum, i) => sum + productById(i.productId).priceCents * i.quantity, 0));
  $('lines').replaceChildren(...(cart.length ? cart.map((i) => {
    const p = productById(i.productId);
    const more = el('button', { className: 'more', textContent: 'Add one', onclick: () => addToCart(p, more) });
    more.setAttribute('aria-label', `Add one more ${p.name}`);
    return el('li', {}, picture(p),
      el('div', {}, el('b', { textContent: p.name }), el('small', { textContent: `${i.quantity} × ${money(p.priceCents)}` })),
      el('div', { className: 'end' }, el('b', { textContent: money(p.priceCents * i.quantity) }), more));
  }) : [el('li', { className: 'empty', textContent: 'Your cart is empty.' })]));
  if (!cart.length) $('recs').hidden = true;
}

async function refreshCart() {
  cart = (await api(`/cart/${user.id}`)).items;
  renderCart();
}

async function addToCart(p, button) {
  button.disabled = true;
  try {
    await ensureUser();
    await api(`/cart/${user.id}`, { productId: p.id, quantity: 1 });
    await refreshCart();
    if ($('cart').open) notice(''); else toast(`${p.name} added to cart`, true);
    recommend(p);
  } catch (e) {
    problem(`Could not add ${p.name}: ${e.message}.`);
  } finally { button.disabled = false; }
}

// Suggestions are optional, so a failure here simply hides them.
async function recommend(p) {
  try {
    const { recommendations } = await api(`/recommendations/${p.id}`);
    $('recs-title').textContent = `Goes with the ${p.name.toLowerCase().replace(/^4k/, '4K')}`;
    $('recs-list').replaceChildren(...recommendations.map((r) => {
      const add = el('button', { className: 'more', textContent: 'Add', onclick: () => addToCart(r, add) });
      add.setAttribute('aria-label', `Add ${r.name} to cart`);
      return el('li', {}, picture(r), el('div', {}, el('b', { textContent: r.name }), el('small', { textContent: money(r.priceCents) })), add);
    }));
    $('recs').hidden = !recommendations.length || !cart.length;
  } catch { $('recs').hidden = true; }
}

async function clearCart() {
  try { await api(`/cart/${user.id}`, null, 'DELETE'); await refreshCart(); notice(''); }
  catch (e) { notice(`Could not empty the cart: ${e.message}.`, true); }
}

/* Messages */
function notice(text, isError = false) {
  $('notice').hidden = !text;
  $('notice').textContent = text;
  $('notice').classList.toggle('error', isError);
}
function toast(text, showCart = false) {
  $('toast-text').textContent = text;
  $('toast-cart').hidden = !showCart;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}
const problem = (text) => ($('cart').open ? notice(text, true) : toast(text));

function openCart() {
  $('toast').hidden = true;
  notice('');
  $('cart').showModal();
}

/* Start */
async function load() {
  $('products').replaceChildren(...Array.from({ length: 8 }, () => el('div', { className: 'skeleton' })));
  try {
    [{ products }] = await Promise.all([api('/products'), loadUser()]);
    renderProducts();
    renderAccount();
    if (user) await refreshCart(); else renderCart();
  } catch (e) {
    $('products').replaceChildren(el('div', { className: 'message' }, el('p', { textContent: `The shop could not be loaded: ${e.message}.` }),
      el('button', { className: 'link', textContent: 'Try again', onclick: load })));
  }
}

$('search').oninput = renderProducts;
$('sort').onchange = renderProducts;
$('open-cart').onclick = $('toast-cart').onclick = openCart;
$('close-cart').onclick = () => $('cart').close();
$('cart').onclick = (e) => { if (e.target === $('cart')) $('cart').close(); };
$('clear').onclick = clearCart;
$('hero-art').append(art(1), art(7), art(10));
renderFilters();
load();
