// Simulates Black Friday: a quiet morning, the doors opening, a long peak and
// the evening slowdown. Each iteration is one shopper.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://shop.localhost:8080';
const PEAK = Number(__ENV.PEAK || 40); // shoppers arriving per second
const M = Number(__ENV.MINUTES || 6) / 6; // scales every stage
const secs = (s) => `${Math.max(1, Math.round(s * M))}s`;
const checkoutOk = new Rate('checkout_ok');

export const options = {
  scenarios: {
    shoppers: {
      executor: 'ramping-arrival-rate',
      startRate: 2,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 200, // a ceiling, so a slow cluster cannot take the laptop down
      stages: [
        { target: 4, duration: secs(45) },          // quiet morning
        { target: PEAK, duration: secs(30) },       // doors open
        { target: PEAK, duration: secs(150) },      // peak
        { target: Math.round(PEAK / 2), duration: secs(60) }, // afternoon
        { target: 2, duration: secs(75) },          // evening
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<1500'],
    checkout_ok: ['rate>0.90'], // about 1% of shoppers use a card that is declined
  },
};

const params = (name) => ({
  headers: { 'Content-Type': 'application/json', ...(__ENV.HOST_HEADER ? { Host: __ENV.HOST_HEADER } : {}) },
  tags: { name },
  timeout: '10s',
});
const post = (path, body, name) => http.post(`${BASE}/api${path}`, JSON.stringify(body), params(name));
const get = (path, name) => http.get(`${BASE}${path}`, params(name));

export default function () {
  get('/', 'home');
  const list = get('/api/products', 'products');
  if (!check(list, { 'catalog loads': (r) => r.status === 200 })) return;
  const products = list.json('products');
  const pick = products[Math.floor(Math.random() * products.length)].id;
  get(`/api/products/${pick}`, 'product');
  get(`/api/recommendations/${pick}`, 'recommendations');
  sleep(Math.random());
  if (Math.random() > 0.6) return; // the rest only browse

  // The guest session arrives as a cookie, which k6 sends back on its own.
  const user = post('/users', { name: 'Shopper' }, 'create user');
  if (user.status !== 201) return;
  const id = user.json('id');
  post(`/cart/${id}`, { productId: pick, quantity: 1 + Math.floor(Math.random() * 3) }, 'add to cart');
  get(`/api/inventory/${pick}`, 'stock');
  const number = Math.random() < 0.01 ? '4000000000000002' : '4242424242424242';
  const card = post('/payments/tokens', { number, expMonth: 12, expYear: new Date().getFullYear() + 1, cvc: '123' }, 'card');
  checkoutOk.add(card.status === 201 && post('/orders', { paymentToken: card.json('token') }, 'checkout').status === 201);
  get(`/api/notifications/${id}`, 'notifications');
}
