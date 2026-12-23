const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const message = (text, href, link) => el('div', { className: 'message' }, el('p', { textContent: text }), el('a', { href, textContent: link }));

function card(o) {
  const paid = o.cardLast4 ? `Paid with ${o.cardBrand} ending ${o.cardLast4}` : 'Paid';
  return el('article', { className: 'order' },
    el('div', { className: 'order-head' }, el('h2', { textContent: `Order ${o.id}` }), el('b', { textContent: money(o.totalCents) })),
    el('p', { textContent: `${when.format(new Date(o.createdAt))}. ${paid}.` }),
    el('ul', {}, ...o.items.map((i) => el('li', {}, el('span', { textContent: `${i.quantity} × ${i.name}` }), el('span', { textContent: money(i.priceCents * i.quantity) })))));
}

async function load() {
  try {
    await loadUser();
    renderAccount();
    if (!user) return $('orders').replaceChildren(message('Sign in to see your orders.', '/signin?next=/orders', 'Sign in'));
    const { orders } = await api('/orders');
    const placed = orders.find((o) => String(o.id) === new URLSearchParams(location.search).get('placed'));
    if (placed) showNotice(`Thank you. Order ${placed.id} is confirmed, and ${money(placed.totalCents)} was paid.`);
    $('orders').replaceChildren(...(orders.length ? orders.map(card) : [message('You have no orders yet.', '/', 'Start shopping')]));
    if (user.role === 'guest' && orders.length) {
      $('orders').append(el('p', {}, 'These orders are kept only in this browser. ', el('a', { href: '/signup?next=/orders', textContent: 'Create an account' }), ' to keep them.'));
    }
  } catch (e) {
    $('orders').replaceChildren(message(`Your orders could not be loaded: ${e.message}.`, '/orders', 'Try again'));
  }
}
load();
