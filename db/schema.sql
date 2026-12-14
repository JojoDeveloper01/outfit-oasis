-- Clean, idempotent schema. It replaces the old sql.db scratch file, which does not apply
-- to an empty database and no longer matched the queries in src/lib/dbFunctions.ts.
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password TEXT NOT NULL, -- scrypt hash
  user_type TEXT NOT NULL CHECK (user_type IN ('client', 'staff')),
  phone INTEGER,
  profile_pic TEXT NOT NULL DEFAULT '/profile_users/default.webp',
  registration_date DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('clothing', 'footwear', 'other')),
  category TEXT NOT NULL,
  size TEXT NOT NULL,
  color TEXT NOT NULL,
  brand TEXT NOT NULL,
  rental_price DECIMAL(5, 2) NOT NULL,
  image TEXT NOT NULL,
  condition TEXT NOT NULL CHECK (condition IN ('new', 'used', 'worn')),
  availability BOOLEAN DEFAULT 1,
  added_date DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- No foreign keys: staff can delete accounts and the rental history must stay.
CREATE TABLE IF NOT EXISTS reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  article_id INTEGER NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reservation_status TEXT NOT NULL CHECK (reservation_status IN ('pending', 'confirmed', 'canceled')),
  reservation_date DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rentals (
  rental_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  article_id INTEGER NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  rental_status TEXT NOT NULL CHECK (rental_status IN ('active', 'completed', 'late')),
  return_date DATE,
  total_cost DECIMAL(7, 2)
);

CREATE TABLE IF NOT EXISTS payments (
  payment_id INTEGER PRIMARY KEY AUTOINCREMENT,
  reservation_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  payment_amount DECIMAL(7, 2) NOT NULL,
  payment_method TEXT NOT NULL,
  payment_intent_id TEXT UNIQUE,
  payment_date DATETIME DEFAULT CURRENT_TIMESTAMP
);
