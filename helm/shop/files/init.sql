CREATE TABLE products (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL,
  price_cents BIGINT NOT NULL CHECK (price_cents > 0),
  tags        TEXT[] NOT NULL
);
CREATE TABLE users (
  id   SERIAL PRIMARY KEY,
  name TEXT NOT NULL
);
CREATE TABLE orders (
  id          BIGSERIAL PRIMARY KEY,
  user_id     INT NOT NULL,
  ref         UUID NOT NULL UNIQUE,
  total_cents BIGINT NOT NULL,
  status      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX orders_user_id ON orders (user_id, id DESC);

INSERT INTO products (name, description, price_cents, tags) VALUES
  ('Wireless headphones', 'Over-ear, 40 hour battery',          7999,  '{audio,wireless}'),
  ('Bluetooth speaker',   'Waterproof, pocket sized',           3999,  '{audio,wireless,outdoor}'),
  ('Studio microphone',   'USB condenser with stand',           8999,  '{audio,desk}'),
  ('Mechanical keyboard', 'Hot-swappable switches',             9999,  '{desk,computer}'),
  ('Ergonomic mouse',     'Vertical grip, two devices',         4999,  '{desk,computer,wireless}'),
  ('4K monitor',          '27 inch panel with USB-C',           29999, '{desk,computer}'),
  ('Espresso machine',    '15 bar pump, milk frother',          19999, '{kitchen,appliance}'),
  ('Air fryer',           '5 litre basket',                     8999,  '{kitchen,appliance}'),
  ('Chef knife',          '20 cm forged steel',                 5999,  '{kitchen}'),
  ('Trail backpack',      '35 litres with rain cover',          6999,  '{outdoor,travel}'),
  ('Camping lantern',     'Rechargeable, 400 lumens',           2999,  '{outdoor,wireless}'),
  ('Cabin suitcase',      'Hard shell, four wheels',            12999, '{travel}');
