-- =========================================================================
-- NutriVedha Phase 1 Baseline Seed Data
-- Database: PostgreSQL 16
-- Idempotent: safe to run multiple times (fixed UUIDs + ON CONFLICT DO NOTHING)
-- Requires: database/schema/initial_schema.sql (pgcrypto for password hashing)
-- =========================================================================

BEGIN;

-- -------------------------------------------------------------------------
-- 1. Roles
-- -------------------------------------------------------------------------
INSERT INTO roles (id, name, description) VALUES
  ('11111111-1111-1111-1111-111111111101', 'User',            'Standard health and wellness user'),
  ('11111111-1111-1111-1111-111111111102', 'Doctor',          'Verified telemedicine practitioner'),
  ('11111111-1111-1111-1111-111111111103', 'Nutritionist',    'Verified diet and nutrition expert'),
  ('11111111-1111-1111-1111-111111111104', 'Trainer',         'Fitness partner / trainer / gym owner'),
  ('11111111-1111-1111-1111-111111111105', 'Farmer',          'Organic cultivator and supplier'),
  ('11111111-1111-1111-1111-111111111106', 'DeliveryPartner', 'Logistics and delivery partner'),
  ('11111111-1111-1111-1111-111111111107', 'Admin',           'Platform administrator')
ON CONFLICT DO NOTHING;

-- -------------------------------------------------------------------------
-- 2. Permissions
-- -------------------------------------------------------------------------
INSERT INTO permissions (id, code, description) VALUES
  ('22222222-2222-2222-2222-000000000001', 'users:read',            'View user accounts and profiles'),
  ('22222222-2222-2222-2222-000000000002', 'users:write',           'Create and update user accounts'),
  ('22222222-2222-2222-2222-000000000003', 'users:suspend',         'Suspend or reactivate user accounts'),
  ('22222222-2222-2222-2222-000000000004', 'providers:read',        'View provider directories'),
  ('22222222-2222-2222-2222-000000000005', 'providers:verify',      'Approve or reject provider verification'),
  ('22222222-2222-2222-2222-000000000006', 'doctors:read',          'View doctor records'),
  ('22222222-2222-2222-2222-000000000007', 'doctors:verify',        'Verify doctor licensing'),
  ('22222222-2222-2222-2222-000000000008', 'nutritionists:read',    'View nutritionist records'),
  ('22222222-2222-2222-2222-000000000009', 'nutritionists:verify',  'Verify nutritionist credentials'),
  ('22222222-2222-2222-2222-000000000010', 'trainers:read',         'View fitness partner records'),
  ('22222222-2222-2222-2222-000000000011', 'trainers:verify',       'Verify fitness partner credentials'),
  ('22222222-2222-2222-2222-000000000012', 'farmers:read',          'View farmer and supplier records'),
  ('22222222-2222-2222-2222-000000000013', 'farmers:verify',        'Verify farmer certifications'),
  ('22222222-2222-2222-2222-000000000014', 'delivery:read',         'View delivery partner records'),
  ('22222222-2222-2222-2222-000000000015', 'delivery:verify',       'Verify delivery partner records'),
  ('22222222-2222-2222-2222-000000000016', 'products:read',         'View marketplace products'),
  ('22222222-2222-2222-2222-000000000017', 'products:write',        'Create and update marketplace products'),
  ('22222222-2222-2222-2222-000000000018', 'orders:read',           'View platform orders'),
  ('22222222-2222-2222-2222-000000000019', 'orders:write',          'Update order status'),
  ('22222222-2222-2222-2222-000000000020', 'orders:refund',         'Issue order refunds'),
  ('22222222-2222-2222-2222-000000000021', 'notifications:read',    'View notification history'),
  ('22222222-2222-2222-2222-000000000022', 'notifications:broadcast','Send system-wide broadcasts'),
  ('22222222-2222-2222-2222-000000000023', 'analytics:read',        'View analytics and dashboards'),
  ('22222222-2222-2222-2222-000000000024', 'audit:read',            'View audit logs'),
  ('22222222-2222-2222-2222-000000000025', 'settings:write',        'Modify platform settings')
ON CONFLICT DO NOTHING;

-- Admin role receives every permission; standard user gets a read-only subset.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.name = 'Admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
  'users:read', 'providers:read', 'doctors:read', 'products:read',
  'orders:read', 'notifications:read'
)
WHERE r.name = 'User'
ON CONFLICT DO NOTHING;

-- -------------------------------------------------------------------------
-- 3. Administrator account
--    Demo credentials: admin / Admin@Nutri2026
-- -------------------------------------------------------------------------
INSERT INTO admin_accounts (id, username, email, password_hash, display_name, role, is_active)
VALUES (
  '33333333-3333-3333-3333-333333333301',
  'admin',
  'admin@nutrivedha.local',
  crypt('Admin@Nutri2026', gen_salt('bf', 12)),
  'Platform Administrator',
  'SuperAdmin',
  TRUE
)
ON CONFLICT DO NOTHING;

-- -------------------------------------------------------------------------
-- 4. Demo user + profile + preferences + address
--    Demo credentials: user@nutrivedha.local / User@Nutri2026
-- -------------------------------------------------------------------------
INSERT INTO users (id, email, phone, password_hash, full_name, role_id, is_active, is_verified)
VALUES (
  '44444444-4444-4444-4444-444444444401',
  'user@nutrivedha.local',
  '+919000000001',
  crypt('User@Nutri2026', gen_salt('bf', 12)),
  'Demo User',
  (SELECT id FROM roles WHERE name = 'User'),
  TRUE,
  TRUE
)
ON CONFLICT DO NOTHING;

INSERT INTO user_profiles (
  id, user_id, gender, date_of_birth, height_cm, weight_kg,
  primary_dosha, secondary_dosha, blood_group
)
VALUES (
  '44444444-4444-4444-4444-44444444aa01',
  '44444444-4444-4444-4444-444444444401',
  'Female',
  '1994-06-15',
  165.0,
  62.5,
  'Vata',
  'Pitta',
  'O+'
)
ON CONFLICT DO NOTHING;

INSERT INTO user_preferences (
  user_id, email_notifications, sms_notifications, push_notifications,
  dietary_preference, allergies
)
VALUES (
  '44444444-4444-4444-4444-444444444401',
  TRUE,
  FALSE,
  TRUE,
  'Vegetarian',
  ARRAY[]::TEXT[]
)
ON CONFLICT DO NOTHING;

INSERT INTO user_addresses (
  id, user_id, address_line1, city, state, postal_code, country, is_default
)
VALUES (
  '44444444-4444-4444-4444-44444444ab01',
  '44444444-4444-4444-4444-444444444401',
  '12 Ashoka Residency, MG Road',
  'Bengaluru',
  'Karnataka',
  '560001',
  'India',
  TRUE
)
ON CONFLICT DO NOTHING;

-- -------------------------------------------------------------------------
-- 5. Marketplace categories & sample products
-- -------------------------------------------------------------------------
INSERT INTO product_categories (id, name, slug, description) VALUES
  ('55555555-5555-5555-5555-000000000001', 'Herbs & Botanicals',     'herbs-botanicals',      'Whole, dried, and powdered Ayurvedic herbs'),
  ('55555555-5555-5555-5555-000000000002', 'Ayurvedic Formulations', 'ayurvedic-formulations', 'Traditional churnas and proprietary blends'),
  ('55555555-5555-5555-5555-000000000003', 'Superfoods',             'superfoods',             'Nutrient-dense functional foods'),
  ('55555555-5555-5555-5555-000000000004', 'Oils & Ghee',            'oils-ghee',              'Cold-pressed oils and A2 ghee')
ON CONFLICT DO NOTHING;

INSERT INTO products (
  id, category_id, title, description, price, stock_quantity, unit,
  origin_region, is_organic, is_active
)
VALUES
  ('66666666-6666-6666-6666-000000000001',
   '55555555-5555-5555-5555-000000000001',
   'Nagori Grade-A Ashwagandha Root',
   'Sun-dried Withania somnifera root with 5.4% withanolides, harvested in Wayanad.',
   680.00, 450, 'kg', 'Wayanad, Kerala', TRUE, TRUE),
  ('66666666-6666-6666-6666-000000000002',
   '55555555-5555-5555-5555-000000000001',
   'Lakadong High-Curcumin Turmeric',
   'Jaintia Hills rhizome with 7.9% curcuminoids.',
   420.00, 820, 'kg', 'Jaintia Hills, Meghalaya', TRUE, TRUE),
  ('66666666-6666-6666-6666-000000000003',
   '55555555-5555-5555-5555-000000000001',
   'Wetland Harvested Brahmi Herb',
   'Bacopa monnieri with 8.2% bacosides A & B.',
   350.00, 200, 'kg', 'Periyar Basin, Kerala', TRUE, TRUE),
  ('66666666-6666-6666-6666-000000000004',
   '55555555-5555-5555-5555-000000000002',
   'Triphala Churna',
   'Classical three-fruit blend: amalaki, bibhitaki, haritaki.',
   299.00, 150, '250 g', 'Coimbatore, Tamil Nadu', TRUE, TRUE),
  ('66666666-6666-6666-6666-000000000005',
   '55555555-5555-5555-5555-000000000004',
   'A2 Bilona Cow Ghee',
   'Hand-churned bilona ghee from grass-fed A2 cows.',
   899.00, 90, '500 ml', 'Gir, Gujarat', TRUE, TRUE)
ON CONFLICT DO NOTHING;

-- -------------------------------------------------------------------------
-- 6. Verified doctor directory
-- -------------------------------------------------------------------------
INSERT INTO doctor_profiles (
  id, name, specialization, experience_years, registration_number,
  consultation_fee, rating, is_available
)
VALUES
  ('77777777-7777-7777-7777-000000000001',
   'Dr. Ananya Sharma', 'Ayurveda & Integrative Medicine', 12,
   'REG-AY-2026-001', 799.00, 4.90, TRUE),
  ('77777777-7777-7777-7777-000000000002',
   'Dr. Rohan Mehta', 'Panchakarma & Detoxification', 9,
   'REG-AY-2026-002', 649.00, 4.70, TRUE),
  ('77777777-7777-7777-7777-000000000003',
   'Dr. Kavya Nair', 'Ayurvedic Nutrition & Dietetics', 7,
   'REG-AY-2026-003', 599.00, 4.80, TRUE)
ON CONFLICT DO NOTHING;

-- -------------------------------------------------------------------------
-- 7. Platform settings
-- -------------------------------------------------------------------------
INSERT INTO system_settings (key, value, description) VALUES
  ('platform.maintenance_mode', 'false'::jsonb,       'Whether the platform is in maintenance mode'),
  ('platform.registration_open', 'true'::jsonb,        'Whether new user registration is open'),
  ('platform.support_email', '"support@nutrivedha.local"'::jsonb, 'Support contact email'),
  ('platform.version', '"1.0.0"'::jsonb,               'Current platform version'),
  ('ai.scan_enabled', 'true'::jsonb,                   'Whether AI symptom scan is enabled')
ON CONFLICT DO NOTHING;

COMMIT;
