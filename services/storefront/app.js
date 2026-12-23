const $ = (id) => document.getElementById(id);
const money = (cents) => `$${(cents / 100).toFixed(2)}`;
let user, products = [];

async function api(path, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function list(el, items, empty) {
  el.replaceChildren(...(items.length ? items : [empty]).map((text) => {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  }));
}

const nameOf = (id) => products.find((p) => p.id === Number(id))?.name ?? `Product ${id}`;

async function refreshCart() {
  const { items } = await api(`/cart/${user.id}`);
  list($('cart'), items.map((i) => `${i.quantity} × ${nameOf(i.productId)}`), 'Your cart is empty.');
  $('checkout').disabled = items.length === 0;
}

async function addToCart(id) {
  try {
    await api(`/cart/${user.id}`, { productId: id, quantity: 1 });
    await refreshCart();
    const { recommendations } = await api(`/recommendations/${id}`);
    list($('recs'), recommendations.map((r) => `${r.name}, ${money(r.priceCents)}`), 'No suggestions.');
  } catch (e) { $('status').textContent = e.message; }
}

function renderProducts() {
  $('products').replaceChildren(...products.map((p) => {
    const card = document.createElement('article');
    card.className = 'card';
    const h = document.createElement('h3'); h.textContent = p.name;
    const d = document.createElement('p'); d.textContent = p.description;
    const price = document.createElement('strong'); price.textContent = money(p.priceCents);
    const b = document.createElement('button'); b.textContent = 'Add to cart';
    b.onclick = () => addToCart(p.id);
    card.append(h, d, price, b);
    return card;
  }));
}

$('checkout').onclick = async () => {
  $('checkout').disabled = true;
  $('status').textContent = 'Placing order…';
  try {
    const o = await api('/orders', { userId: user.id });
    $('status').textContent = `Order ${o.id} confirmed: ${money(o.totalCents)}`;
    const { notifications } = await api(`/notifications/${user.id}`);
    list($('notes'), notifications.map((n) => n.message), 'No orders yet.');
  } catch (e) { $('status').textContent = e.message; }
  await refreshCart().catch(() => {});
};

(async () => {
  try {
    user = JSON.parse(localStorage.getItem('user') || 'null');
    if (user) user = await api(`/users/${user.id}`).catch(() => null);
    if (!user) {
      user = await api('/users', { name: `Guest ${Math.floor(Math.random() * 9000 + 1000)}` });
      localStorage.setItem('user', JSON.stringify(user));
    }
    $('who').textContent = `Shopping as ${user.name}`;
    ({ products } = await api('/products'));
    renderProducts();
    await refreshCart();
  } catch (e) { $('status').textContent = `Could not load the shop: ${e.message}`; }
})();
