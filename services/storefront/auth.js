// Runs the sign-in and the sign-up page.
const signingUp = Boolean($('name'));
const asked = new URLSearchParams(location.search).get('next');
// Only known pages, so that a link cannot send people to another site.
const next = ['/checkout', '/orders', '/owner'].includes(asked) ? asked : '/';
if (next !== '/') $('other').href += `?next=${next}`;

/** Signing in to an existing account brings the guest cart along. */
async function guestCart() {
  await loadUser().catch(() => {});
  if (user?.role !== 'guest') return [];
  return (await api(`/cart/${user.id}`).catch(() => ({ items: [] }))).items;
}

$('form').onsubmit = async (event) => {
  event.preventDefault();
  const button = $('submit');
  button.disabled = true;
  showNotice('');
  try {
    const email = $('email').value, password = $('password').value;
    if (signingUp) await api('/users/signup', { name: $('name').value, email, password });
    else {
      const items = await guestCart();
      user = await api('/users/signin', { email, password });
      for (const i of items) await api(`/cart/${user.id}`, { ...i, quantity: Math.min(i.quantity, 20) }).catch(() => {});
    }
    location.href = next;
  } catch (e) {
    showNotice(e.message, true);
    button.disabled = false;
  }
};

loadUser().then(renderAccount).catch(renderAccount);
