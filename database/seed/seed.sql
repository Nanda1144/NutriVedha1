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

-- Additional demo patients for provider assignments, plans and reviews.
-- Demo credentials: patient2@nutrivedha.local / User@Nutri2026
-- Demo credentials: patient3@nutrivedha.local / User@Nutri2026
INSERT INTO users (id, email, phone, password_hash, full_name, role_id, is_active, is_verified) VALUES
  ('44444444-4444-4444-4444-444444444402', 'patient2@nutrivedha.local', '+919000000002',
   crypt('User@Nutri2026', gen_salt('bf', 12)), 'Aarav Patel',
   (SELECT id FROM roles WHERE name = 'User'), TRUE, TRUE),
  ('44444444-4444-4444-4444-444444444403', 'patient3@nutrivedha.local', '+919000000003',
   crypt('User@Nutri2026', gen_salt('bf', 12)), 'Sneha Reddy',
   (SELECT id FROM roles WHERE name = 'User'), TRUE, TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO user_profiles (
  id, user_id, gender, date_of_birth, height_cm, weight_kg,
  primary_dosha, secondary_dosha, blood_group
) VALUES
  ('44444444-4444-4444-4444-44444444aa02', '44444444-4444-4444-4444-444444444402',
   'Male', '1988-11-03', 175.0, 78.0, 'Kapha', 'Vata', 'B+'),
  ('44444444-4444-4444-4444-44444444aa03', '44444444-4444-4444-4444-444444444403',
   'Female', '1991-02-19', 160.0, 55.0, 'Pitta', 'Kapha', 'A+')
ON CONFLICT DO NOTHING;

INSERT INTO user_preferences (
  user_id, email_notifications, sms_notifications, push_notifications,
  dietary_preference, allergies
) VALUES
  ('44444444-4444-4444-4444-444444444402', TRUE, FALSE, TRUE, 'Vegetarian', ARRAY['Peanuts']::TEXT[]),
  ('44444444-4444-4444-4444-444444444403', TRUE, TRUE, TRUE, 'Vegetarian', ARRAY[]::TEXT[])
ON CONFLICT DO NOTHING;

INSERT INTO user_addresses (
  id, user_id, address_line1, city, state, postal_code, country, is_default
) VALUES
  ('44444444-4444-4444-4444-44444444ab02', '44444444-4444-4444-4444-444444444402',
   '18 Kalyani Nagar, East Avenue', 'Pune', 'Maharashtra', '411006', 'India', TRUE),
  ('44444444-4444-4444-4444-44444444ab03', '44444444-4444-4444-4444-444444444403',
   '7 Jubilee Hills, Road No. 12', 'Hyderabad', 'Telangana', '500033', 'India', TRUE)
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
-- 6. Verified doctor directory (canonical post-migration schema)
--    Demo credentials: dr.ananya@nutrivedha.local / Doctor@Nutri2026
-- -------------------------------------------------------------------------
INSERT INTO users (id, email, phone, password_hash, full_name, role_id, is_active, is_verified) VALUES
  ('88888888-8888-8888-8888-000000000001', 'dr.ananya@nutrivedha.local', '+919000000101',
   crypt('Doctor@Nutri2026', gen_salt('bf', 12)), 'Dr. Ananya Sharma',
   (SELECT id FROM roles WHERE name = 'Doctor'), TRUE, TRUE),
  ('88888888-8888-8888-8888-000000000002', 'dr.rohan@nutrivedha.local', '+919000000102',
   crypt('Doctor@Nutri2026', gen_salt('bf', 12)), 'Dr. Rohan Mehta',
   (SELECT id FROM roles WHERE name = 'Doctor'), TRUE, TRUE),
  ('88888888-8888-8888-8888-000000000003', 'dr.kavya@nutrivedha.local', '+919000000103',
   crypt('Doctor@Nutri2026', gen_salt('bf', 12)), 'Dr. Kavya Nair',
   (SELECT id FROM roles WHERE name = 'Doctor'), TRUE, TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO doctor_profiles (
  id, user_id, full_name, email, mobile, specialization, qualifications,
  registration_number, experience_years, hospital, clinic_address, city, state,
  languages, bio, consultation_fee, consultation_modes, working_hours, council,
  year_of_registration, rating, review_count, verification_status, submitted_at,
  reviewed_at, approved_at, is_available
) VALUES
  ('77777777-7777-7777-7777-000000000001',
   '88888888-8888-8888-8888-000000000001',
   'Dr. Ananya Sharma', 'dr.ananya@nutrivedha.local', '+919000000101',
   'Ayurveda & Integrative Medicine', 'BAMS, MD (Ayu)',
   'REG-AY-2026-001', 12, 'Vedha Ayurveda Hospital',
   '14 Residency Road, Bengaluru', 'Bengaluru', 'Karnataka',
   ARRAY['English','Hindi','Kannada']::TEXT[],
   'Integrative Ayurvedic physician focused on gut health, metabolic balance and preventive care.',
   799.00, ARRAY['Video','Chat']::TEXT[], 'Mon-Fri 09:00-17:00', 'Karnataka Board of Indian Medicine',
   '2014', 4.90, 128, 'APPROVED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE),
  ('77777777-7777-7777-7777-000000000002',
   '88888888-8888-8888-8888-000000000002',
   'Dr. Rohan Mehta', 'dr.rohan@nutrivedha.local', '+919000000102',
   'Panchakarma & Detoxification', 'BAMS, PG Diploma in Panchakarma',
   'REG-AY-2026-002', 9, 'Prakriti Panchakarma Centre',
   '22 Lake View Road, Pune', 'Pune', 'Maharashtra',
   ARRAY['English','Hindi','Marathi']::TEXT[],
   'Panchakarma specialist with extensive experience in supervised detox and chronic pain management.',
   649.00, ARRAY['Video']::TEXT[], 'Mon-Fri 10:00-18:00', 'Maharashtra Council of Indian Medicine',
   '2017', 4.70, 84, 'APPROVED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE),
  ('77777777-7777-7777-7777-000000000003',
   '88888888-8888-8888-8888-000000000003',
   'Dr. Kavya Nair', 'dr.kavya@nutrivedha.local', '+919000000103',
   'Ayurvedic Nutrition & Dietetics', 'BAMS, MSc Clinical Nutrition',
   'REG-AY-2026-003', 7, 'Satva Integrative Clinic',
   '8 Marine Drive, Kochi', 'Kochi', 'Kerala',
   ARRAY['English','Malayalam','Tamil']::TEXT[],
   'Combines classical Ayurvedic nutrition with evidence-based dietetics for sustainable lifestyle change.',
   599.00, ARRAY['Video','In-Clinic']::TEXT[], 'Mon-Fri 09:00-17:00', 'Kerala Council of Indian Medicine',
   '2019', 4.80, 67, 'APPROVED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, TRUE)
ON CONFLICT (id) DO UPDATE SET
  user_id = EXCLUDED.user_id,
  full_name = EXCLUDED.full_name,
  email = EXCLUDED.email,
  mobile = EXCLUDED.mobile,
  specialization = EXCLUDED.specialization,
  qualifications = EXCLUDED.qualifications,
  registration_number = EXCLUDED.registration_number,
  experience_years = EXCLUDED.experience_years,
  hospital = EXCLUDED.hospital,
  clinic_address = EXCLUDED.clinic_address,
  city = EXCLUDED.city,
  state = EXCLUDED.state,
  languages = EXCLUDED.languages,
  bio = EXCLUDED.bio,
  consultation_fee = EXCLUDED.consultation_fee,
  consultation_modes = EXCLUDED.consultation_modes,
  working_hours = EXCLUDED.working_hours,
  council = EXCLUDED.council,
  year_of_registration = EXCLUDED.year_of_registration,
  rating = EXCLUDED.rating,
  review_count = EXCLUDED.review_count,
  verification_status = EXCLUDED.verification_status,
  submitted_at = EXCLUDED.submitted_at,
  reviewed_at = EXCLUDED.reviewed_at,
  approved_at = EXCLUDED.approved_at,
  is_available = EXCLUDED.is_available;

-- Varying slot_minutes exercise configured-duration booking validation.
INSERT INTO doctor_availability (
  id, doctor_id, day_of_week, start_time, end_time, break_start, break_end,
  mode, slot_minutes, is_active
) VALUES
  ('77777777-7777-7777-7777-000000000101', '77777777-7777-7777-7777-000000000001', 'Monday',    '09:00', '17:00', '13:00', '14:00', 'Video', 30, TRUE),
  ('77777777-7777-7777-7777-000000000102', '77777777-7777-7777-7777-000000000001', 'Tuesday',   '09:00', '17:00', '13:00', '14:00', 'Video', 30, TRUE),
  ('77777777-7777-7777-7777-000000000103', '77777777-7777-7777-7777-000000000001', 'Wednesday', '09:00', '17:00', '13:00', '14:00', 'Video', 30, TRUE),
  ('77777777-7777-7777-7777-000000000104', '77777777-7777-7777-7777-000000000001', 'Thursday',  '09:00', '17:00', '13:00', '14:00', 'Video', 30, TRUE),
  ('77777777-7777-7777-7777-000000000105', '77777777-7777-7777-7777-000000000001', 'Friday',    '09:00', '17:00', '13:00', '14:00', 'Video', 30, TRUE),
  ('77777777-7777-7777-7777-000000000201', '77777777-7777-7777-7777-000000000002', 'Monday',    '10:00', '18:00', '14:00', '15:00', 'Video', 45, TRUE),
  ('77777777-7777-7777-7777-000000000202', '77777777-7777-7777-7777-000000000002', 'Tuesday',   '10:00', '18:00', '14:00', '15:00', 'Video', 45, TRUE),
  ('77777777-7777-7777-7777-000000000203', '77777777-7777-7777-7777-000000000002', 'Wednesday', '10:00', '18:00', '14:00', '15:00', 'Video', 45, TRUE),
  ('77777777-7777-7777-7777-000000000204', '77777777-7777-7777-7777-000000000002', 'Thursday',  '10:00', '18:00', '14:00', '15:00', 'Video', 45, TRUE),
  ('77777777-7777-7777-7777-000000000205', '77777777-7777-7777-7777-000000000002', 'Friday',    '10:00', '18:00', '14:00', '15:00', 'Video', 45, TRUE),
  ('77777777-7777-7777-7777-000000000301', '77777777-7777-7777-7777-000000000003', 'Monday',    '09:00', '17:00', '13:00', '14:00', 'Video', 20, TRUE),
  ('77777777-7777-7777-7777-000000000302', '77777777-7777-7777-7777-000000000003', 'Tuesday',   '09:00', '17:00', '13:00', '14:00', 'Video', 20, TRUE),
  ('77777777-7777-7777-7777-000000000303', '77777777-7777-7777-7777-000000000003', 'Wednesday', '09:00', '17:00', '13:00', '14:00', 'Video', 20, TRUE),
  ('77777777-7777-7777-7777-000000000304', '77777777-7777-7777-7777-000000000003', 'Thursday',  '09:00', '17:00', '13:00', '14:00', 'Video', 20, TRUE),
  ('77777777-7777-7777-7777-000000000305', '77777777-7777-7777-7777-000000000003', 'Friday',    '09:00', '17:00', '13:00', '14:00', 'Video', 20, TRUE)
ON CONFLICT (id) DO UPDATE SET
  doctor_id = EXCLUDED.doctor_id,
  day_of_week = EXCLUDED.day_of_week,
  start_time = EXCLUDED.start_time,
  end_time = EXCLUDED.end_time,
  break_start = EXCLUDED.break_start,
  break_end = EXCLUDED.break_end,
  mode = EXCLUDED.mode,
  slot_minutes = EXCLUDED.slot_minutes,
  is_active = EXCLUDED.is_active;

INSERT INTO doctor_settings (
  doctor_id, default_mode, slot_duration_minutes, buffer_minutes,
  auto_accept_appointments, show_fee
) VALUES
  ('77777777-7777-7777-7777-000000000001', 'Video', 30, 5, FALSE, TRUE),
  ('77777777-7777-7777-7777-000000000002', 'Video', 45, 5, FALSE, TRUE),
  ('77777777-7777-7777-7777-000000000003', 'Video', 20, 5, FALSE, TRUE)
ON CONFLICT (doctor_id) DO UPDATE SET
  default_mode = EXCLUDED.default_mode,
  slot_duration_minutes = EXCLUDED.slot_duration_minutes,
  buffer_minutes = EXCLUDED.buffer_minutes,
  auto_accept_appointments = EXCLUDED.auto_accept_appointments,
  show_fee = EXCLUDED.show_fee;

-- -------------------------------------------------------------------------
-- 7. Verified nutritionist directory
--    Demo credentials: meera@nutrivedha.local / Nutrition@Nutri2026
-- -------------------------------------------------------------------------
INSERT INTO users (id, email, phone, password_hash, full_name, role_id, is_active, is_verified) VALUES
  ('88888888-8888-8888-8888-000000000004', 'meera@nutrivedha.local', '+919000000104',
   crypt('Nutrition@Nutri2026', gen_salt('bf', 12)), 'Meera Iyer',
   (SELECT id FROM roles WHERE name = 'Nutritionist'), TRUE, TRUE),
  ('88888888-8888-8888-8888-000000000005', 'arjun.nutri@nutrivedha.local', '+919000000105',
   crypt('Nutrition@Nutri2026', gen_salt('bf', 12)), 'Arjun Deshpande',
   (SELECT id FROM roles WHERE name = 'Nutritionist'), TRUE, TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO nutritionist_profiles (
  id, user_id, full_name, email, mobile, specialization, qualifications,
  certifications, registration_number, experience_years, clinic, city, state,
  languages, bio, availability, verification_status, submitted_at, reviewed_at,
  approved_at
) VALUES
  ('99999999-9999-9999-9999-000000000001',
   '88888888-8888-8888-8888-000000000004',
   'Meera Iyer', 'meera@nutrivedha.local', '+919000000104',
   'Ayurvedic Clinical Nutrition', 'MSc Clinical Nutrition, BSc Food Science',
   ARRAY['Certified Ayurvedic Nutritionist','Diabetes Lifestyle Coach']::TEXT[],
   'REG-NU-2026-001', 10, 'Satva Integrative Clinic', 'Bengaluru', 'Karnataka',
   ARRAY['English','Hindi','Kannada']::TEXT[],
   'Helps patients build sustainable sattvic eating routines for metabolic health and gut balance.',
   to_jsonb('Mon-Fri 09:00-17:00 IST'::text), 'APPROVED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('99999999-9999-9999-9999-000000000002',
   '88888888-8888-8888-8888-000000000005',
   'Arjun Deshpande', 'arjun.nutri@nutrivedha.local', '+919000000105',
   'Sports Nutrition & Weight Management', 'MSc Nutrition & Dietetics',
   ARRAY['Certified Sports Nutritionist','Ayurvedic Diet Planning']::TEXT[],
   'REG-NU-2026-002', 8, 'Prakriti Wellness Studio', 'Pune', 'Maharashtra',
   ARRAY['English','Hindi','Marathi']::TEXT[],
   'Combines traditional food wisdom with practical meal planning for active lifestyles.',
   to_jsonb('Mon-Sat 10:00-18:00 IST'::text), 'APPROVED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT (id) DO UPDATE SET
  user_id = EXCLUDED.user_id,
  full_name = EXCLUDED.full_name,
  email = EXCLUDED.email,
  mobile = EXCLUDED.mobile,
  specialization = EXCLUDED.specialization,
  qualifications = EXCLUDED.qualifications,
  certifications = EXCLUDED.certifications,
  registration_number = EXCLUDED.registration_number,
  experience_years = EXCLUDED.experience_years,
  clinic = EXCLUDED.clinic,
  city = EXCLUDED.city,
  state = EXCLUDED.state,
  languages = EXCLUDED.languages,
  bio = EXCLUDED.bio,
  availability = EXCLUDED.availability,
  verification_status = EXCLUDED.verification_status,
  submitted_at = EXCLUDED.submitted_at,
  reviewed_at = EXCLUDED.reviewed_at,
  approved_at = EXCLUDED.approved_at;

INSERT INTO nutritionist_patients (
  id, nutritionist_id, patient_user_id, reference_id, access_level, plan_status,
  primary_goal, progress_status, next_consultation_at, notes
) VALUES
  ('99999999-9999-9999-9999-0000000000a1',
   '99999999-9999-9999-9999-000000000001', '44444444-4444-4444-4444-444444444401',
   'NV-PT-DEMO0001', 'Full access', 'Active', 'Metabolic balance and sustained energy',
   'On Track', CURRENT_TIMESTAMP + INTERVAL '7 days', 'Demo patient assigned to Meera Iyer.'),
  ('99999999-9999-9999-9999-0000000000a2',
   '99999999-9999-9999-9999-000000000001', '44444444-4444-4444-4444-444444444402',
   'NV-PT-DEMO0002', 'Full access', 'Active', 'Weight management and digestive strength',
   'On Track', CURRENT_TIMESTAMP + INTERVAL '3 days', 'Demo patient assigned to Meera Iyer.'),
  ('99999999-9999-9999-9999-0000000000a3',
   '99999999-9999-9999-9999-000000000002', '44444444-4444-4444-4444-444444444402',
   'NV-PT-DEMO0003', 'Limited access', 'No plan', 'Sports recovery and healthy gains',
   'On Track', CURRENT_TIMESTAMP + INTERVAL '10 days', 'Shared care demo assignment to Arjun Deshpande.'),
  ('99999999-9999-9999-9999-0000000000a4',
   '99999999-9999-9999-9999-000000000002', '44444444-4444-4444-4444-444444444403',
   'NV-PT-DEMO0004', 'Full access', 'Active', 'Pitta balance and skin health',
   'Excellent', CURRENT_TIMESTAMP + INTERVAL '14 days', 'Demo patient assigned to Arjun Deshpande.')
ON CONFLICT (id) DO UPDATE SET
  nutritionist_id = EXCLUDED.nutritionist_id,
  patient_user_id = EXCLUDED.patient_user_id,
  reference_id = EXCLUDED.reference_id,
  access_level = EXCLUDED.access_level,
  plan_status = EXCLUDED.plan_status,
  primary_goal = EXCLUDED.primary_goal,
  progress_status = EXCLUDED.progress_status,
  next_consultation_at = EXCLUDED.next_consultation_at,
  notes = EXCLUDED.notes;

INSERT INTO dietary_profiles (
  id, patient_user_id, nutritionist_id, height_cm, weight_kg, activity_level,
  allergies, intolerances, preferred_cuisines, goals, notes
) VALUES
  ('99999999-9999-9999-9999-0000000000b1',
   '44444444-4444-4444-4444-444444444401', '99999999-9999-9999-9999-000000000001',
   165.0, 62.5, 'Moderately active', ARRAY[]::TEXT[], ARRAY['Lactose intolerance']::TEXT[],
   ARRAY['South Indian','Indian']::TEXT[], ARRAY['Improve digestion','Maintain healthy weight']::TEXT[],
   'Prefers warm, freshly cooked vegetarian meals.'),
  ('99999999-9999-9999-9999-0000000000b2',
   '44444444-4444-4444-4444-444444444402', '99999999-9999-9999-9999-000000000001',
   175.0, 78.0, 'Lightly active', ARRAY['Peanuts']::TEXT[], ARRAY[]::TEXT[],
   ARRAY['North Indian','Indian']::TEXT[], ARRAY['Weight management','Support digestion']::TEXT[],
   'Prefers light, warm meals and avoids peanuts.'),
  ('99999999-9999-9999-9999-0000000000b3',
   '44444444-4444-4444-4444-444444444403', '99999999-9999-9999-9999-000000000002',
   160.0, 55.0, 'Moderately active', ARRAY[]::TEXT[], ARRAY[]::TEXT[],
   ARRAY['South Indian','Mediterranean']::TEXT[], ARRAY['Pitta balance','Skin health']::TEXT[],
   'Enjoys cooling foods, salads and light grains.')
ON CONFLICT (patient_user_id) DO UPDATE SET
  nutritionist_id = EXCLUDED.nutritionist_id,
  height_cm = EXCLUDED.height_cm,
  weight_kg = EXCLUDED.weight_kg,
  activity_level = EXCLUDED.activity_level,
  allergies = EXCLUDED.allergies,
  intolerances = EXCLUDED.intolerances,
  preferred_cuisines = EXCLUDED.preferred_cuisines,
  goals = EXCLUDED.goals,
  notes = EXCLUDED.notes,
  updated_at = CURRENT_TIMESTAMP;

-- Doctor-patient assignments for demo patients.
INSERT INTO doctor_patients (
  id, doctor_id, patient_user_id, authorization_status, authorization_note,
  authorized_at, primary_concern
) VALUES
  ('dddddddd-dddd-dddd-dddd-000000000001',
   '77777777-7777-7777-7777-000000000001', '44444444-4444-4444-4444-444444444401',
   'AUTHORIZED', 'Routine Ayurvedic consultation', CURRENT_TIMESTAMP, 'Metabolic balance'),
  ('dddddddd-dddd-dddd-dddd-000000000002',
   '77777777-7777-7777-7777-000000000001', '44444444-4444-4444-4444-444444444402',
   'LIMITED', 'Follow-up care', CURRENT_TIMESTAMP, 'Digestive comfort'),
  ('dddddddd-dddd-dddd-dddd-000000000003',
   '77777777-7777-7777-7777-000000000002', '44444444-4444-4444-4444-444444444402',
   'AUTHORIZED', 'Panchakarma wellness plan', CURRENT_TIMESTAMP, 'Detox and recovery'),
  ('dddddddd-dddd-dddd-dddd-000000000004',
   '77777777-7777-7777-7777-000000000003', '44444444-4444-4444-4444-444444444403',
   'AUTHORIZED', 'Ayurvedic nutrition consultation', CURRENT_TIMESTAMP, 'Skin and digestive health')
ON CONFLICT DO NOTHING;

INSERT INTO doctor_status_history (
  id, doctor_id, previous_status, new_status, changed_by_name, reason
) VALUES
  ('dddddddd-dddd-dddd-dddd-000000000011', '77777777-7777-7777-7777-000000000001',
   'UNDER_REVIEW', 'APPROVED', 'Seed Administrator', 'Verified credentials and approved demo doctor.'),
  ('dddddddd-dddd-dddd-dddd-000000000012', '77777777-7777-7777-7777-000000000002',
   'UNDER_REVIEW', 'APPROVED', 'Seed Administrator', 'Verified credentials and approved demo doctor.'),
  ('dddddddd-dddd-dddd-dddd-000000000013', '77777777-7777-7777-7777-000000000003',
   'UNDER_REVIEW', 'APPROVED', 'Seed Administrator', 'Verified credentials and approved demo doctor.')
ON CONFLICT DO NOTHING;

INSERT INTO nutritionist_status_history (
  id, nutritionist_id, previous_status, new_status, changed_by_name, reason
) VALUES
  ('dddddddd-dddd-dddd-dddd-000000000021', '99999999-9999-9999-9999-000000000001',
   'UNDER_REVIEW', 'APPROVED', 'Seed Administrator', 'Verified credentials and approved demo nutritionist.'),
  ('dddddddd-dddd-dddd-dddd-000000000022', '99999999-9999-9999-9999-000000000002',
   'UNDER_REVIEW', 'APPROVED', 'Seed Administrator', 'Verified credentials and approved demo nutritionist.')
ON CONFLICT DO NOTHING;

-- Active AI-service diet plans (JSONB weekly structure and grocery list).
INSERT INTO diet_plans (
  id, user_id, title, target_dosha, budget_weekly_inr, weekly_plan, grocery_list,
  doctor_verified, is_active
) VALUES
  ('dddddddd-dddd-dddd-dddd-000000000101',
   '44444444-4444-4444-4444-444444444401',
   '7-Day Vata-Balancing Ayurvedic Diet Plan', 'Vata', 1800.00,
   '[{"day":"Monday","breakfast":"Warm spiced oats with ghee and dates","lunch":"Moong dal khichdi with vegetables","dinner":"Soft vegetable soup with rice"},{"day":"Tuesday","breakfast":"Spiced moong porridge","lunch":"Rice with moong dal and ghee","dinner":"Warm vegetable curry with roti"}]'::JSONB,
   '["Rolled oats","Moong dal","Basmati rice","Seasonal vegetables","A2 ghee","Dates","Cumin","Ginger"]'::JSONB,
   TRUE, TRUE),
  ('dddddddd-dddd-dddd-dddd-000000000102',
   '44444444-4444-4444-4444-444444444402',
   '7-Day Kapha-Balancing Light Diet Plan', 'Kapha', 1600.00,
   '[{"day":"Monday","breakfast":"Warm millet porridge with cinnamon","lunch":"Quinoa vegetable soup with lentils","dinner":"Light moong soup with leafy greens"}]'::JSONB,
   '["Millets","Quinoa","Moong dal","Leafy greens","Cinnamon","Turmeric","Ginger"]'::JSONB,
   TRUE, TRUE)
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  target_dosha = EXCLUDED.target_dosha,
  budget_weekly_inr = EXCLUDED.budget_weekly_inr,
  weekly_plan = EXCLUDED.weekly_plan,
  grocery_list = EXCLUDED.grocery_list,
  doctor_verified = EXCLUDED.doctor_verified,
  is_active = EXCLUDED.is_active;

-- Nutritionist-authored sample diet plans.
INSERT INTO nutritionist_diet_plans (
  id, code, nutritionist_id, patient_id, goal, status, preferences,
  daily_targets, meal_timings, notes
) VALUES
  ('eeeeeeee-eeee-eeee-eeee-000000000001', 'PLAN-DEMO-0001',
   '99999999-9999-9999-9999-000000000001', '44444444-4444-4444-4444-444444444401',
   'Metabolic balance and gut health', 'Active', ARRAY['Vegetarian']::TEXT[],
   '{"calories":1900,"protein":70,"carbs":260,"fat":55,"fibre":32,"waterLitres":2.5}'::JSONB,
   '{"breakfast":"08:00","midMorning":"11:00","lunch":"13:00","eveningSnack":"17:00","dinner":"19:30"}'::JSONB,
   'Warm, freshly cooked vegetarian meals with gentle spices.'),
  ('eeeeeeee-eeee-eeee-eeee-000000000002', 'PLAN-DEMO-0002',
   '99999999-9999-9999-9999-000000000001', '44444444-4444-4444-4444-444444444402',
   'Weight management and digestive strength', 'Active', ARRAY['Vegetarian']::TEXT[],
   '{"calories":1750,"protein":85,"carbs":220,"fat":48,"fibre":30,"waterLitres":3}'::JSONB,
   '{"breakfast":"07:30","midMorning":"10:30","lunch":"13:00","eveningSnack":"16:30","dinner":"19:00"}'::JSONB,
   'Light, warm meals avoiding peanuts and heavy dairy.'),
  ('eeeeeeee-eeee-eeee-eeee-000000000003', 'PLAN-DEMO-0003',
   '99999999-9999-9999-9999-000000000002', '44444444-4444-4444-4444-444444444403',
   'Pitta balance and skin health', 'Draft', ARRAY['Vegetarian']::TEXT[],
   '{"calories":1850,"protein":65,"carbs":245,"fat":55,"fibre":28,"waterLitres":2.8}'::JSONB,
   '{"breakfast":"08:00","midMorning":"11:00","lunch":"13:00","eveningSnack":"17:00","dinner":"19:30"}'::JSONB,
   'Cooling foods, sweet fruits and light grains.')
ON CONFLICT (id) DO UPDATE SET
  code = EXCLUDED.code,
  nutritionist_id = EXCLUDED.nutritionist_id,
  patient_id = EXCLUDED.patient_id,
  goal = EXCLUDED.goal,
  status = EXCLUDED.status,
  preferences = EXCLUDED.preferences,
  daily_targets = EXCLUDED.daily_targets,
  meal_timings = EXCLUDED.meal_timings,
  notes = EXCLUDED.notes;

INSERT INTO nutritionist_diet_plan_meals (
  id, diet_plan_id, meal_slot, food_name, quantity, serving_size, calories,
  protein, carbs, fat, fibre, vitamins, minerals, instructions, display_order
) VALUES
  ('ffffffff-ffff-ffff-ffff-000000000001', 'eeeeeeee-eeee-eeee-eeee-000000000001',
   'breakfast', 'Warm spiced oats with ghee and dates', '1 bowl', '250 g', 350, 11, 52, 12, 7,
   'B vitamins, Iron', 'Magnesium, Calcium', 'Cook oats in water and finish with ghee and chopped dates.', 1),
  ('ffffffff-ffff-ffff-ffff-000000000002', 'eeeeeeee-eeee-eeee-eeee-000000000001',
   'midMorning', 'Herbal ginger-cumin tea with soaked almonds', '1 cup + 6 almonds', '150 ml', 120, 5, 7, 8, 3,
   'Vitamin E', 'Magnesium', 'Steep ginger and cumin; serve with soaked almonds.', 1),
  ('ffffffff-ffff-ffff-ffff-000000000003', 'eeeeeeee-eeee-eeee-eeee-000000000001',
   'lunch', 'Moong dal khichdi with seasonal vegetables', '1 plate', '300 g', 520, 20, 78, 12, 11,
   'Vitamin A, C', 'Iron, Potassium', 'Cook moong dal and rice with cumin, turmeric and vegetables.', 1),
  ('ffffffff-ffff-ffff-ffff-000000000004', 'eeeeeeee-eeee-eeee-eeee-000000000001',
   'eveningSnack', 'Roasted makhana with warm tulsi tea', '1 bowl', '40 g', 160, 5, 26, 4, 3,
   'Herbal antioxidants', 'Calcium', 'Dry roast makhana lightly; serve with tulsi infusion.', 1),
  ('ffffffff-ffff-ffff-ffff-000000000005', 'eeeeeeee-eeee-eeee-eeee-000000000001',
   'dinner', 'Soft vegetable curry with rice', '1 bowl + 1 cup rice', '300 g', 460, 13, 68, 14, 8,
   'Vitamin A, C', 'Iron', 'Simmer seasonal vegetables with gentle spices; serve with rice.', 1),
  ('ffffffff-ffff-ffff-ffff-000000000006', 'eeeeeeee-eeee-eeee-eeee-000000000002',
   'breakfast', 'Millet porridge with cinnamon and ginger', '1 bowl', '250 g', 320, 9, 58, 5, 6,
   'B vitamins', 'Magnesium', 'Simmer millet in water with cinnamon and ginger.', 1),
  ('ffffffff-ffff-ffff-ffff-000000000007', 'eeeeeeee-eeee-eeee-eeee-000000000002',
   'lunch', 'Quinoa vegetable soup with moong dal', '1 bowl', '320 g', 470, 19, 66, 9, 12,
   'Vitamin C, Folate', 'Iron', 'Cook quinoa and moong dal with seasonal vegetables.', 1),
  ('ffffffff-ffff-ffff-ffff-000000000008', 'eeeeeeee-eeee-eeee-eeee-000000000002',
   'dinner', 'Light lentil soup with leafy greens', '1 bowl', '300 g', 360, 15, 48, 7, 9,
   'Vitamin A, K', 'Iron, Calcium', 'Simmer lentils with greens and black pepper.', 1),
  ('ffffffff-ffff-ffff-ffff-000000000009', 'eeeeeeee-eeee-eeee-eeee-000000000003',
   'lunch', 'Basmati rice with moong dal and cucumber salad', '1 plate', '300 g', 500, 18, 82, 9, 7,
   'Vitamin C', 'Potassium', 'Serve warm rice and dal with cooling cucumber salad.', 1),
  ('ffffffff-ffff-ffff-ffff-000000000010', 'eeeeeeee-eeee-eeee-eeee-000000000003',
   'dinner', 'Light vegetable kitchari with coriander', '1 bowl', '280 g', 420, 14, 64, 10, 8,
   'Vitamin A, C', 'Iron', 'Cook rice and moong dal with coriander and mild spices.', 1)
ON CONFLICT (id) DO NOTHING;

-- Sample AI-generated plan reviews for the nutritionist review workflow.
INSERT INTO ai_generated_plan_reviews (
  id, code, patient_id, nutritionist_id, goal, status, model, confidence,
  explanation, recommendations, daily_targets, meals, comments, generated_at,
  reviewed_at, reviewed_by
) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-000000000001', 'AI-PLAN-DEMO-0001',
   '44444444-4444-4444-4444-444444444401', '99999999-9999-9999-9999-000000000001',
   'Metabolic balance and gut health', 'Shared with Patient', 'deterministic-nutrition-engine', 89.50,
   'Vata-pacifying warm meals with regular timing support digestion and stable energy.',
   '["Favor warm cooked meals","Keep meal timings consistent","Include ghee and soaked nuts in moderation"]'::JSONB,
   '{"calories":1900,"protein":70,"carbs":260,"fat":55,"fibre":32,"waterLitres":2.5}'::JSONB,
   '{"breakfast":[{"name":"Warm spiced oats with ghee and dates","calories":350}],"lunch":[{"name":"Moong dal khichdi with vegetables","calories":520}],"dinner":[{"name":"Soft vegetable curry with rice","calories":460}]}'::JSONB,
   'Reviewed and shared with patient.', CURRENT_TIMESTAMP - INTERVAL '2 days', CURRENT_TIMESTAMP - INTERVAL '1 day',
   '88888888-8888-8888-8888-000000000004'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-000000000002', 'AI-PLAN-DEMO-0002',
   '44444444-4444-4444-4444-444444444402', '99999999-9999-9999-9999-000000000001',
   'Weight management and digestive strength', 'Pending Review', 'deterministic-nutrition-engine', 84.00,
   'Kapha-reducing plan favors light, warm, spiced meals and avoids heavy fried foods.',
   '["Start meals with warm ginger water","Use millets and light grains","Avoid peanuts and heavy dairy"]'::JSONB,
   '{"calories":1750,"protein":85,"carbs":220,"fat":48,"fibre":30,"waterLitres":3}'::JSONB,
   '{"breakfast":[{"name":"Millet porridge with cinnamon","calories":320}],"lunch":[{"name":"Quinoa vegetable soup with moong dal","calories":470}],"dinner":[{"name":"Light lentil soup with leafy greens","calories":360}]}'::JSONB,
   '', CURRENT_TIMESTAMP - INTERVAL '1 day', NULL, NULL),
  ('aaaaaaaa-aaaa-aaaa-aaaa-000000000003', 'AI-PLAN-DEMO-0003',
   '44444444-4444-4444-4444-444444444403', '99999999-9999-9999-9999-000000000002',
   'Pitta balance and skin health', 'AI Generated', 'deterministic-nutrition-engine', 86.50,
   'Cooling, sweet and light meals help settle Pitta while supporting regular digestion.',
   '["Favor cooling foods and sweet fruits","Avoid excess spice and vinegar","Maintain regular hydration"]'::JSONB,
   '{"calories":1850,"protein":65,"carbs":245,"fat":55,"fibre":28,"waterLitres":2.8}'::JSONB,
   '{"breakfast":[{"name":"Rice porridge with coconut and sweet berries","calories":340}],"lunch":[{"name":"Basmati rice with moong dal and cucumber salad","calories":500}],"dinner":[{"name":"Light vegetable kitchari with coriander","calories":420}]}'::JSONB,
   '', CURRENT_TIMESTAMP, NULL, NULL)
ON CONFLICT (id) DO UPDATE SET
  code = EXCLUDED.code,
  patient_id = EXCLUDED.patient_id,
  nutritionist_id = EXCLUDED.nutritionist_id,
  goal = EXCLUDED.goal,
  status = EXCLUDED.status,
  model = EXCLUDED.model,
  confidence = EXCLUDED.confidence,
  explanation = EXCLUDED.explanation,
  recommendations = EXCLUDED.recommendations,
  daily_targets = EXCLUDED.daily_targets,
  meals = EXCLUDED.meals,
  comments = EXCLUDED.comments,
  generated_at = EXCLUDED.generated_at,
  reviewed_at = EXCLUDED.reviewed_at,
  reviewed_by = EXCLUDED.reviewed_by;

INSERT INTO nutrition_logs (
  id, patient_id, log_date, meals, water_litres, vitamins, minerals, created_by
) VALUES (
  'dddddddd-dddd-dddd-dddd-000000000201',
  '44444444-4444-4444-4444-444444444401', CURRENT_DATE,
  '{"breakfast":{"calories":350,"protein":11,"carbs":52,"fat":12,"fibre":7},"lunch":{"calories":520,"protein":20,"carbs":78,"fat":12,"fibre":11},"dinner":{"calories":460,"protein":13,"carbs":68,"fat":14,"fibre":8},"snacks":{"calories":160,"protein":5,"carbs":26,"fat":4,"fibre":3}}'::JSONB,
  2.5, ARRAY['Vitamin C','B vitamins']::TEXT[], ARRAY['Iron','Magnesium']::TEXT[],
  '44444444-4444-4444-4444-444444444401'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO progress_records (
  id, patient_id, record_date, weight_kg, bmi, calories, target_calories,
  adherence, water_litres, goal_completion, note, recorded_by
) VALUES (
  'dddddddd-dddd-dddd-dddd-000000000301',
  '44444444-4444-4444-4444-444444444401', CURRENT_DATE, 62.1, 22.8, 1890, 1900,
  92, 2.5, 88, 'Steady adherence with improved digestion.', '88888888-8888-8888-8888-000000000004'
)
ON CONFLICT (id) DO NOTHING;

-- -------------------------------------------------------------------------
-- 8. Ayurvedic food database and starter recipes
-- -------------------------------------------------------------------------
INSERT INTO foods (
  id, name, sanskrit_name, category, serving_size, calories, protein, carbs,
  fat, fibre, vitamins, minerals, ayurvedic_properties, nutritional_facts,
  therapeutic_uses, related_recipes, is_custom
) VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-000000000001', 'Amla (Indian Gooseberry)', 'Amalaki', 'Fruits', '100 g',
   58, 0.9, 13.8, 0.2, 4.6, 'Vitamin C, Vitamin A', 'Calcium, Iron, Potassium',
   '{"rasa":"Madhura, Amla, Kashaya","virya":"Sheetala","vipaka":"Madhura","dosha_effect":"Pacifies Pitta and Kapha"}'::JSONB,
   '{"water_g":81.8,"sugar_g":9.0}'::JSONB,
   ARRAY['Rasayana','Digestive tonic','Immune support']::TEXT[],
   ARRAY['Amla Ginger Immunity Chutney']::TEXT[], FALSE),
  ('bbbbbbbb-bbbb-bbbb-bbbb-000000000002', 'A2 Cow Ghee', 'Ghrita', 'Fats & Oils', '10 g',
   90, 0, 0, 10, 0, 'Vitamin A, E, K2', 'Butyrate, Conjugated linoleic acid',
   '{"rasa":"Madhura","virya":"Ushna","vipaka":"Madhura","dosha_effect":"Pacifies Vata and Pitta"}'::JSONB,
   '{"saturated_fat_g":6.2}'::JSONB,
   ARRAY['Ojas building','Lubrication','Nutrient absorption']::TEXT[],
   ARRAY['Sattvic Moong Dal Khichdi']::TEXT[], FALSE),
  ('bbbbbbbb-bbbb-bbbb-bbbb-000000000003', 'Moong Dal (Green Gram)', 'Mudga', 'Legumes', '100 g',
   347, 23.9, 62.6, 1.2, 16.3, 'B vitamins, Folate', 'Iron, Magnesium, Potassium',
   '{"rasa":"Madhura, Kashaya","virya":"Sheetala","vipaka":"Madhura","dosha_effect":"Tridoshic, especially Pitta"}'::JSONB,
   '{"fibre_g":16.3,"protein_g":23.9}'::JSONB,
   ARRAY['Easy digestion','Detox support','Plant protein']::TEXT[],
   ARRAY['Sattvic Moong Dal Khichdi']::TEXT[], FALSE),
  ('bbbbbbbb-bbbb-bbbb-bbbb-000000000004', 'Red Matta Rice', 'Shali', 'Grains', '100 g',
   354, 8.5, 76.0, 2.7, 3.8, 'B vitamins', 'Magnesium, Phosphorus',
   '{"rasa":"Madhura","virya":"Ushna","vipaka":"Madhura","dosha_effect":"Balances Vata"}'::JSONB,
   '{"carbohydrates_g":76.0}'::JSONB,
   ARRAY['Sustained energy','Grounding nutrition']::TEXT[],
   ARRAY['Sattvic Moong Dal Khichdi']::TEXT[], FALSE),
  ('bbbbbbbb-bbbb-bbbb-bbbb-000000000005', 'Ashwagandha Root', 'Withania somnifera', 'Herbs', '3 g',
   8, 0.4, 1.5, 0.1, 1.0, 'Withanolides', 'Iron, Calcium',
   '{"rasa":"Tikta, Kashaya, Madhura","virya":"Ushna","vipaka":"Madhura","dosha_effect":"Pacifies Vata and Kapha"}'::JSONB,
   '{"withanolides_percent":5.4}'::JSONB,
   ARRAY['Adaptogen','Stress resilience','Restful sleep']::TEXT[],
   ARRAY['Golden Turmeric Milk']::TEXT[], FALSE),
  ('bbbbbbbb-bbbb-bbbb-bbbb-000000000006', 'Lakadong Turmeric', 'Haridra', 'Spices', '5 g',
   16, 0.5, 3.4, 0.4, 1.1, 'Vitamin C', 'Manganese, Iron',
   '{"rasa":"Tikta, Katu","virya":"Ushna","vipaka":"Katu","dosha_effect":"Pacifies Kapha and Vata"}'::JSONB,
   '{"curcuminoids_percent":7.9}'::JSONB,
   ARRAY['Anti-inflammatory','Skin health','Joint comfort']::TEXT[],
   ARRAY['Golden Turmeric Milk','Warm Spiced Spinach Soup']::TEXT[], FALSE),
  ('bbbbbbbb-bbbb-bbbb-bbbb-000000000007', 'Spinach (Palak)', 'Palakya', 'Vegetables', '100 g',
   23, 2.9, 3.6, 0.4, 2.2, 'Vitamin A, C, K, Folate', 'Iron, Magnesium, Potassium',
   '{"rasa":"Madhura, Kashaya","virya":"Sheetala","vipaka":"Madhura","dosha_effect":"Pacifies Pitta"}'::JSONB,
   '{"iron_mg":2.7}'::JSONB,
   ARRAY['Blood nourishment','Eye health','Hydration']::TEXT[],
   ARRAY['Warm Spiced Spinach Soup']::TEXT[], FALSE),
  ('bbbbbbbb-bbbb-bbbb-bbbb-000000000008', 'Almonds', 'Vatama', 'Nuts & Seeds', '30 g',
   174, 6.4, 6.1, 15.0, 3.8, 'Vitamin E, Riboflavin', 'Magnesium, Calcium, Healthy fats',
   '{"rasa":"Madhura","virya":"Ushna","vipaka":"Madhura","dosha_effect":"Pacifies Vata and Pitta in moderation"}'::JSONB,
   '{"protein_g":6.4,"fat_g":15.0}'::JSONB,
   ARRAY['Brain tonic','Healthy fats','Vata nourishment']::TEXT[],
   ARRAY['Golden Turmeric Milk']::TEXT[], FALSE),
  ('bbbbbbbb-bbbb-bbbb-bbbb-000000000009', 'Fresh Curd (Yogurt)', 'Dadhi', 'Dairy', '100 g',
   98, 3.5, 4.7, 8.0, 0, 'B vitamins', 'Calcium, Probiotics',
   '{"rasa":"Madhura, Amla","virya":"Ushna","vipaka":"Madhura","dosha_effect":"Supports Kapha, balances Vata"}'::JSONB,
   '{"probiotics":"Live cultures"}'::JSONB,
   ARRAY['Gut microbiome support','Mild cooling when fresh']::TEXT[],
   ARRAY['Amla Ginger Immunity Chutney']::TEXT[], FALSE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO recipes (
  id, name, description, category, dietary_preferences, calories, protein, carbs,
  fat, fibre, prep_time_minutes, cook_time_minutes, servings, ingredients, steps,
  tags, dosha_affinity, ayurvedic_benefits, is_favorite
) VALUES
  ('cccccccc-cccc-cccc-cccc-000000000001', 'Sattvic Moong Dal Khichdi',
   'A gentle one-pot meal of split moong dal and red matta rice with cumin and ghee.',
   'Sattvic Main', ARRAY['Vegetarian','Gluten-Free']::TEXT[],
   340, 12, 58, 7, 8, 10, 25, 2,
   '[{"name":"Moong dal","qty":0.5,"unit":"cup"},{"name":"Red matta rice","qty":0.5,"unit":"cup"},{"name":"A2 ghee","qty":1,"unit":"tsp"},{"name":"Cumin seeds","qty":1,"unit":"tsp"}]'::JSONB,
   '["Rinse moong dal and rice together until water runs clear.","Heat ghee, temper cumin seeds and grated ginger.","Add dal, rice, turmeric and 4 cups water; simmer covered for 20-25 minutes.","Finish with coriander and a pinch of rock salt."]'::JSONB,
   ARRAY['Easy to digest','One-pot','Light dinner']::TEXT[],
   ARRAY['Vata','Pitta','Kapha']::TEXT[],
   ARRAY['Tridoshic','Supports gentle detox','Nourishes tissues']::TEXT[], TRUE),
  ('cccccccc-cccc-cccc-cccc-000000000002', 'Amla Ginger Immunity Chutney',
   'A bright fresh chutney balancing amla with ginger and coriander.',
   'Chutney & Condiments', ARRAY['Vegetarian','Vegan','Gluten-Free']::TEXT[],
   45, 1, 9, 0.5, 3, 8, 0, 4,
   '[{"name":"Amla","qty":4,"unit":"whole"},{"name":"Fresh ginger","qty":1,"unit":"inch"},{"name":"Coriander leaves","qty":0.5,"unit":"cup"}]'::JSONB,
   '["Wash and deseed amla.","Blend amla, ginger, coriander, cumin and rock salt to a coarse chutney.","Serve fresh with meals."]'::JSONB,
   ARRAY['Immunity','Fresh','No cook']::TEXT[],
   ARRAY['Pitta','Kapha']::TEXT[],
   ARRAY['Rich in vitamin C','Kindles digestion without excess heat']::TEXT[], TRUE),
  ('cccccccc-cccc-cccc-cccc-000000000003', 'Golden Turmeric Milk',
   'A soothing warm milk with turmeric, a small pinch of black pepper and ashwagandha.',
   'Beverages', ARRAY['Vegetarian','Gluten-Free']::TEXT[],
   160, 8, 12, 9, 0, 3, 5, 1,
   '[{"name":"Milk","qty":1,"unit":"cup"},{"name":"Turmeric","qty":0.5,"unit":"tsp"},{"name":"Ashwagandha","qty":0.5,"unit":"tsp"},{"name":"Black pepper","qty":1,"unit":"pinch"}]'::JSONB,
   '["Warm milk gently without boiling.","Whisk in turmeric, ashwagandha and black pepper.","Simmer for 3-5 minutes and serve warm."]'::JSONB,
   ARRAY['Bedtime','Stress support','Warm']::TEXT[],
   ARRAY['Vata','Kapha']::TEXT[],
   ARRAY['Calming','Supports sleep and resilience']::TEXT[], FALSE),
  ('cccccccc-cccc-cccc-cccc-000000000004', 'Warm Spiced Spinach Soup',
   'A light spinach soup with cumin, turmeric and a hint of ginger.',
   'Soups', ARRAY['Vegetarian','Vegan']::TEXT[],
   115, 5, 14, 4, 4, 8, 15, 2,
   '[{"name":"Spinach","qty":2,"unit":"cups"},{"name":"Ginger","qty":0.5,"unit":"inch"},{"name":"Cumin seeds","qty":0.5,"unit":"tsp"},{"name":"Turmeric","qty":0.25,"unit":"tsp"}]'::JSONB,
   '["Blanch spinach briefly and blend smooth.","Temper cumin and ginger in a little ghee or olive oil.","Add spinach puree, turmeric and warm water; simmer 5 minutes."]'::JSONB,
   ARRAY['Light meal','Low calorie','Iron rich']::TEXT[],
   ARRAY['Pitta','Kapha']::TEXT[],
   ARRAY['Cooling and nourishing','Rich in iron and antioxidants']::TEXT[], FALSE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO saved_recipes (
  id, user_id, recipe_id, recipe_title, category, description, ingredients,
  instructions, dosha_affinity, prep_time_minutes, cook_time_minutes, servings,
  calories_per_serving, ayurvedic_benefits, is_favorite
) VALUES (
  'eeeeeeee-eeee-eeee-eeee-0000000000c1',
  '44444444-4444-4444-4444-444444444401',
  'cccccccc-cccc-cccc-cccc-000000000001',
  'Sattvic Moong Dal Khichdi', 'Sattvic Main',
  'A gentle one-pot meal of split moong dal and red matta rice with cumin and ghee.',
  '[{"name":"Moong dal","qty":0.5,"unit":"cup"},{"name":"Red matta rice","qty":0.5,"unit":"cup"},{"name":"A2 ghee","qty":1,"unit":"tsp"}]'::JSONB,
  '["Rinse dal and rice.","Temper cumin in ghee.","Simmer with water until soft and finish with coriander."]'::JSONB,
  ARRAY['Vata','Pitta','Kapha']::TEXT[], 10, 25, 2, 340,
  ARRAY['Tridoshic','Supports gentle detox','Nourishes tissues']::TEXT[], TRUE
)
ON CONFLICT (id) DO NOTHING;

-- -------------------------------------------------------------------------
-- 9. Platform settings
-- -------------------------------------------------------------------------
INSERT INTO system_settings (key, value, description) VALUES
  ('platform.maintenance_mode', 'false'::jsonb,       'Whether the platform is in maintenance mode'),
  ('platform.registration_open', 'true'::jsonb,        'Whether new user registration is open'),
  ('platform.support_email', '"support@nutrivedha.local"'::jsonb, 'Support contact email'),
  ('platform.version', '"1.0.0"'::jsonb,               'Current platform version'),
  ('ai.scan_enabled', 'true'::jsonb,                   'Whether AI symptom scan is enabled')
ON CONFLICT DO NOTHING;

COMMIT;
