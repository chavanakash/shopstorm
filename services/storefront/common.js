// Shared by every page: requests, the current user and the account links.
const $ = (id) => document.getElementById(id);
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (cents) => usd.format(cents / 100);
let user = null;

async function api(path, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const text = data.error ?? (typeof data.detail === 'string' ? data.detail : `request failed (${res.status})`);
    throw Object.assign(new Error(text), { status: res.status });
  }
  return data;
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** Sets `user` from the session cookie, or to null for a new visitor. */
async function loadUser() {
  user = await api('/users/me').catch((e) => { if (e.status === 401) return null; throw e; });
}

/** Visitors become guests when they first need a cart. */
async function ensureUser() {
  user ??= await api('/users', { name: 'Guest' });
}

function renderAccount() {
  const links = [];
  if (user?.role === 'owner') links.push(el('a', { href: '/owner', textContent: 'Sales' }));
  if (user) links.push(el('a', { href: '/orders', textContent: 'Orders' }));
  if (user && user.role !== 'guest') {
    links.push(el('button', { type: 'button', textContent: 'Sign out', title: `Signed in as ${user.name}`, onclick: signOut }));
  } else links.push(el('a', { href: '/signin', textContent: 'Sign in' }));
  $('account').replaceChildren(...links);
}

async function signOut() {
  await api('/users/signout', {});
  location.href = '/';
}

function showNotice(text, isError = false) {
  $('notice').hidden = !text;
  $('notice').textContent = text;
  $('notice').classList.toggle('error', isError);
}
