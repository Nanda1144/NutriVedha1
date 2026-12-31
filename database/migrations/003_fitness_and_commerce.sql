-- Member 3: commerce and user fitness. Extends the base-schema tables and is safe to re-run.
-- Depends on schema/initial_schema.sql only. Rollback: drop the new tables; added columns are nullable or defaulted.

ALTER TABLE product_categories
  ADD COLUMN IF NOT EXISTS icon VARCHAR(60) NOT NULL DEFAULT 'leaf',
  ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES product_categories(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS display_order INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS status VARCHAR(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','HIDDEN')),
  ADD COLUMN IF NOT EXISTS product_group VARCHAR(30) NOT NULL DEFAULT 'HERBAL_SUPPLEMENTS';
UPDATE product_categories SET product_group = CASE slug
    WHEN 'herbs-botanicals' THEN 'ORGANIC_CROPS' WHEN 'superfoods' THEN 'AYURVEDIC_FOODS'
    WHEN 'oils-ghee' THEN 'WELLNESS_OILS' ELSE product_group END;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS sku VARCHAR(60),
  ADD COLUMN IF NOT EXISTS sanskrit_name VARCHAR(150) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS discount_price NUMERIC(10,2) CHECK (discount_price >= 0),
  ADD COLUMN IF NOT EXISTS rating NUMERIC(3,2) NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
  ADD COLUMN IF NOT EXISTS review_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sales_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dosha_tags TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS ingredients TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS farmer_name VARCHAR(150),
  ADD COLUMN IF NOT EXISTS harvest_date DATE,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
UPDATE products SET sku = 'NV-' || UPPER(SUBSTR(REPLACE(id::text, '-', ''), 21)) WHERE sku IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uniq_products_sku ON products(sku);
CREATE INDEX IF NOT EXISTS idx_products_listing ON products(category_id, created_at DESC) WHERE is_active AND deleted_at IS NULL;
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_stock_not_negative;
ALTER TABLE products ADD CONSTRAINT products_stock_not_negative CHECK (stock_quantity >= 0) NOT VALID;

CREATE SEQUENCE IF NOT EXISTS order_number_seq START 10001;
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_method VARCHAR(30) NOT NULL DEFAULT 'UPI',
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100),
  ADD COLUMN IF NOT EXISTS address_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS tracking_number VARCHAR(80),
  ADD COLUMN IF NOT EXISTS carrier VARCHAR(80);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_orders_idempotency ON orders(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_tracking_events_order ON tracking_events(order_id, event_time);
ALTER TABLE order_items
  ADD COLUMN IF NOT EXISTS product_title VARCHAR(255),
  ADD COLUMN IF NOT EXISTS product_image TEXT;
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS refund_reference VARCHAR(100),
  ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS stock_reservations (
  idempotency_key VARCHAR(100) PRIMARY KEY,
  items JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sellers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  full_name VARCHAR(150) NOT NULL, business_name VARCHAR(200), email VARCHAR(255) NOT NULL UNIQUE,
  mobile VARCHAR(20) NOT NULL DEFAULT '', city VARCHAR(100) NOT NULL DEFAULT '', state VARCHAR(100) NOT NULL DEFAULT '',
  specialty VARCHAR(150) NOT NULL DEFAULT '', experience_years INTEGER NOT NULL DEFAULT 0, rating NUMERIC(3,2) NOT NULL DEFAULT 0,
  commission_pct NUMERIC(5,2) NOT NULL DEFAULT 10 CHECK (commission_pct BETWEEN 0 AND 100),
  vehicle_type VARCHAR(60), service_zones TEXT[] NOT NULL DEFAULT '{}',
  status VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','SUSPENDED','INACTIVE')),
  notes TEXT, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), approved_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS delivery_partners (LIKE sellers INCLUDING ALL);
CREATE TABLE IF NOT EXISTS seller_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  label VARCHAR(150) NOT NULL, file_name VARCHAR(255) NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), verified BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE IF NOT EXISTS delivery_partner_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES delivery_partners(id) ON DELETE CASCADE,
  label VARCHAR(150) NOT NULL, file_name VARCHAR(255) NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), verified BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE IF NOT EXISTS commerce_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind VARCHAR(20) NOT NULL, provider_id UUID NOT NULL,
  previous_status VARCHAR(12) NOT NULL, new_status VARCHAR(12) NOT NULL,
  changed_by VARCHAR(100) NOT NULL, reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_commerce_history ON commerce_status_history(kind, provider_id, created_at);

ALTER TABLE fitness_logs
  ADD COLUMN IF NOT EXISTS workout_id UUID,
  ADD COLUMN IF NOT EXISTS perceived_exertion SMALLINT CHECK (perceived_exertion BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS notes TEXT;
CREATE INDEX IF NOT EXISTS idx_fitness_logs_user ON fitness_logs(user_id, completed_at DESC);

CREATE TABLE IF NOT EXISTS workouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(150) NOT NULL UNIQUE, category VARCHAR(60) NOT NULL, description TEXT NOT NULL DEFAULT '',
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0), calories INTEGER NOT NULL CHECK (calories >= 0),
  intensity VARCHAR(15) NOT NULL CHECK (intensity IN ('Gentle','Moderate','Invigorating')),
  asanas TEXT[] NOT NULL DEFAULT '{}', target_goal VARCHAR(40) NOT NULL, is_active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS yoga_asanas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sanskrit_name VARCHAR(100) NOT NULL UNIQUE, english_name VARCHAR(100) NOT NULL,
  difficulty VARCHAR(15) NOT NULL CHECK (difficulty IN ('Beginner','Intermediate','Advanced')),
  target_dosha TEXT[] NOT NULL DEFAULT '{}', primary_benefit TEXT NOT NULL, duration_minutes INTEGER NOT NULL,
  steps TEXT[] NOT NULL, contraindications TEXT[] NOT NULL DEFAULT '{}', image_url TEXT NOT NULL DEFAULT ''
);

INSERT INTO workouts (title, category, description, duration_minutes, calories, intensity, asanas, target_goal) VALUES
 ('Sunrise Circadian Flow','Circadian Flow','Gentle morning movement.',20,90,'Gentle','{Tadasana,Balasana}','Stress Relief'),
 ('Vata Grounding Yoga','Vata Balancing Yoga','Slow, steady standing and seated poses.',30,110,'Gentle','{Tadasana,Vrikshasana}','Stress Relief'),
 ('Pitta Cooling Sequence','Pitta Cooling Flow','Relaxed forward folds without overheating.',30,120,'Moderate','{Balasana,Paschimottanasana}','Digestive Agni'),
 ('Kapha Energizer','Kapha Energizing Workout','Dynamic sequence that builds warmth.',35,260,'Invigorating','{Virabhadrasana II,Bhujangasana}','Weight Balance'),
 ('Pranayama and Meditation','Pranayama & Meditation','Seated breathing practice.',15,40,'Gentle','{Sukhasana}','Stress Relief')
ON CONFLICT (title) DO NOTHING;
INSERT INTO yoga_asanas (sanskrit_name, english_name, difficulty, target_dosha, primary_benefit, duration_minutes, steps, contraindications) VALUES
 ('Tadasana','Mountain Pose','Beginner','{Vata,Kapha}','Posture and balance',3,'{"Stand with feet together","Lengthen the spine","Breathe evenly"}','{Dizziness}'),
 ('Balasana','Child''s Pose','Beginner','{Vata,Pitta}','Rest and gentle back release',5,'{"Kneel and sit on the heels","Fold forward","Rest the forehead"}','{"Knee injury",Pregnancy}'),
 ('Vrikshasana','Tree Pose','Beginner','{Vata}','Focus and balance',3,'{"Stand tall","Place one foot on the inner leg, not the knee","Hold, then switch"}','{"Recent ankle injury"}'),
 ('Bhujangasana','Cobra Pose','Beginner','{Kapha}','Opens the chest',3,'{"Lie face down","Place hands under shoulders","Lift the chest gently"}','{"Back injury",Pregnancy}')
ON CONFLICT (sanskrit_name) DO NOTHING;
