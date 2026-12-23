// The payment page. Card details go only to payment-service, which returns a
// token; the order is then paid with that token.
const TEST_CARDS = [['Approved', '4242 4242 4242 4242'], ['Declined', '4000 0000 0000 0002'], ['Not enough funds', '4000 0000 0000 9995']];
const digits = (value) => value.replace(/\D/g, '');

$('test-cards').replaceChildren(...TEST_CARDS.map(([label, number]) => el('button', {
  type: 'button', textContent: label,
  onclick: () => {
    $('number').value = number;
    $('expiry').value = `12/${String(new Date().getFullYear() + 2).slice(2)}`;
    $('cvc').value = '123';
  },
})));
$('number').oninput = (e) => { if (!e.inputType?.startsWith('delete')) e.target.value = digits(e.target.value).slice(0, 16).replace(/(.{4})(?=.)/g, '$1 '); };
$('expiry').oninput = (e) => { if (!e.inputType?.startsWith('delete')) e.target.value = digits(e.target.value).slice(0, 4).replace(/^(\d\d)(?=\d)/, '$1/'); };

async function load() {
  try {
    const [{ products }] = await Promise.all([api('/products'), loadUser()]);
    renderAccount();
    const items = user ? (await api(`/cart/${user.id}`)).items : [];
    const lines = items.map((i) => ({ ...i, ...products.find((p) => p.id === i.productId) }));
    const total = lines.reduce((sum, l) => sum + l.priceCents * l.quantity, 0);
    $('guest').hidden = !user || user.role !== 'guest';
    $('lines').replaceChildren(...(lines.length ? lines.map((l) => el('li', { className: 'plain' },
      el('div', {}, el('b', { textContent: l.name }), el('small', { textContent: `${l.quantity} × ${money(l.priceCents)}` })),
      el('b', { textContent: money(l.priceCents * l.quantity) }))) : [el('li', { className: 'empty', textContent: 'Your cart is empty.' })]));
    $('total').textContent = money(total);
    $('submit').textContent = lines.length ? `Pay ${money(total)}` : 'Pay';
    $('submit').disabled = !lines.length;
  } catch (e) {
    showNotice(`Your cart could not be loaded: ${e.message}. Reload the page to try again.`, true);
  }
}

$('form').onsubmit = async (event) => {
  event.preventDefault();
  const expiry = /^(\d\d)\/(\d\d)$/.exec($('expiry').value);
  if (!expiry) return showNotice('Enter the expiry date as MM/YY.', true);
  const button = $('submit'), label = button.textContent;
  button.disabled = true;
  button.textContent = 'Paying…';
  showNotice('');
  try {
    const card = { number: $('number').value, expMonth: Number(expiry[1]), expYear: 2000 + Number(expiry[2]), cvc: $('cvc').value };
    const { token } = await api('/payments/tokens', card);
    const order = await api('/orders', { paymentToken: token });
    location.href = `/orders?placed=${order.id}`;
  } catch (e) {
    const known = e.status === 400 || e.status === 402;
    showNotice(known ? `${e.message} You have not been charged, and your cart is unchanged.`
      : `The payment did not go through (${e.message}). Check your orders before you try again.`, true);
    button.disabled = false;
    button.textContent = label;
  }
};

load();
