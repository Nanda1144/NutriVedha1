-- Member 3: fitness partners, gyms and their operations (FP1-FP18, AF1-AF2). Safe to re-run.
ALTER TABLE commerce_status_history ALTER COLUMN previous_status TYPE VARCHAR(25);
ALTER TABLE commerce_status_history ALTER COLUMN new_status TYPE VARCHAR(25);

CREATE TABLE IF NOT EXISTS fitness_partner_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(20) NOT NULL CHECK (role IN ('GYM_OWNER','FITNESS_TRAINER')),
  full_name VARCHAR(150) NOT NULL, business_name VARCHAR(200), email VARCHAR(255) NOT NULL,
  mobile VARCHAR(20) NOT NULL DEFAULT '', city VARCHAR(100) NOT NULL DEFAULT '', state VARCHAR(100) NOT NULL DEFAULT '',
  specialty VARCHAR(150) NOT NULL DEFAULT '', experience_years INTEGER NOT NULL DEFAULT 0, rating NUMERIC(3,2) NOT NULL DEFAULT 0,
  commission_pct NUMERIC(5,2), vehicle_type VARCHAR(60), service_zones TEXT[] NOT NULL DEFAULT '{}',
  status VARCHAR(25) NOT NULL DEFAULT 'PENDING' CHECK (status IN
    ('NOT_SUBMITTED','PENDING','UNDER_REVIEW','APPROVED','REJECTED','ADDITIONAL_DOCUMENTS','SUSPENDED','INACTIVE')),
  notes TEXT, remarks TEXT NOT NULL DEFAULT '', applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), approved_at TIMESTAMPTZ,
  details JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE IF NOT EXISTS fitness_partner_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES fitness_partner_profiles(id) ON DELETE CASCADE,
  label VARCHAR(150) NOT NULL, doc_type VARCHAR(60) NOT NULL DEFAULT 'OTHER', file_name VARCHAR(255) NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), verified BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE IF NOT EXISTS gyms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(200) NOT NULL, details JSONB NOT NULL DEFAULT '{}'::jsonb, member_seq INTEGER NOT NULL DEFAULT 1000
);
CREATE TABLE IF NOT EXISTS fitness_trainers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  user_id UUID UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  name VARCHAR(150) NOT NULL, email VARCHAR(255) NOT NULL, phone VARCHAR(20) NOT NULL DEFAULT '',
  specialization VARCHAR(150) NOT NULL DEFAULT '', experience_years INTEGER NOT NULL DEFAULT 0,
  certifications TEXT NOT NULL DEFAULT '', availability TEXT NOT NULL DEFAULT '',
  status VARCHAR(12) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','On Leave','Inactive')),
  rating NUMERIC(3,2) NOT NULL DEFAULT 0, bio TEXT NOT NULL DEFAULT '', joined_date DATE NOT NULL DEFAULT CURRENT_DATE,
  UNIQUE (gym_id, email)
);
CREATE TABLE IF NOT EXISTS membership_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL, description TEXT NOT NULL DEFAULT '', price NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  duration_months INTEGER NOT NULL CHECK (duration_months > 0), benefits TEXT[] NOT NULL DEFAULT '{}',
  status VARCHAR(10) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Archived')), popular BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE IF NOT EXISTS fitness_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  reference_id VARCHAR(20) NOT NULL, name VARCHAR(150) NOT NULL, age INTEGER NOT NULL DEFAULT 18 CHECK (age BETWEEN 5 AND 120),
  gender VARCHAR(10) NOT NULL DEFAULT 'Other', goal VARCHAR(30) NOT NULL DEFAULT 'General Fitness',
  fitness_level VARCHAR(15) NOT NULL DEFAULT 'Beginner',
  assigned_trainer_id UUID REFERENCES fitness_trainers(id) ON DELETE SET NULL,
  membership_plan_id UUID REFERENCES membership_plans(id) ON DELETE SET NULL,
  joined_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status VARCHAR(10) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Inactive','Frozen')),
  medical_notes TEXT NOT NULL DEFAULT '', restrictions TEXT[] NOT NULL DEFAULT '{}',
  phone VARCHAR(20) NOT NULL DEFAULT '', email VARCHAR(255) NOT NULL DEFAULT '',
  UNIQUE (gym_id, reference_id)
);
CREATE TABLE IF NOT EXISTS exercises (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), gym_id UUID REFERENCES gyms(id) ON DELETE CASCADE,
  created_by UUID, name VARCHAR(150) NOT NULL, category VARCHAR(20) NOT NULL, muscle_groups TEXT[] NOT NULL DEFAULT '{}',
  equipment VARCHAR(150) NOT NULL DEFAULT '', difficulty VARCHAR(15) NOT NULL DEFAULT 'Beginner',
  instructions TEXT NOT NULL DEFAULT '', duration_minutes INTEGER NOT NULL DEFAULT 10,
  calories_per_min NUMERIC(5,1) NOT NULL DEFAULT 5, image TEXT NOT NULL DEFAULT '', deleted_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_global_exercise ON exercises(name) WHERE gym_id IS NULL;
INSERT INTO exercises (name, category, muscle_groups, difficulty, instructions) VALUES
  ('Bodyweight Squat','Strength','{Quadriceps,Glutes}','Beginner','Sit the hips back and keep the chest up.'),
  ('Plank','Core','{Abdominals}','Beginner','Hold a straight line from head to heels.'),
  ('Brisk Walk','Cardio','{Legs}','Beginner','Walk at a pace that raises breathing.')
ON CONFLICT (name) WHERE gym_id IS NULL DO NOTHING;
CREATE TABLE IF NOT EXISTS workout_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL, member_id UUID REFERENCES fitness_members(id) ON DELETE SET NULL,
  trainer_id UUID REFERENCES fitness_trainers(id) ON DELETE SET NULL,
  goal VARCHAR(30) NOT NULL DEFAULT 'General Fitness', level VARCHAR(15) NOT NULL DEFAULT 'Beginner',
  status VARCHAR(10) NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Active','Completed','Archived')),
  duration_weeks INTEGER NOT NULL DEFAULT 4, days_per_week INTEGER NOT NULL DEFAULT 3, notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS workout_plan_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), plan_id UUID NOT NULL REFERENCES workout_plans(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, day VARCHAR(30) NOT NULL, focus VARCHAR(150) NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS workout_plan_exercises (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), day_id UUID NOT NULL REFERENCES workout_plan_days(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, exercise_id UUID NOT NULL REFERENCES exercises(id), sets INTEGER NOT NULL DEFAULT 3,
  reps VARCHAR(30) NOT NULL DEFAULT '10', rest_seconds INTEGER NOT NULL DEFAULT 60,
  duration_minutes INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS yoga_classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  trainer_id UUID REFERENCES fitness_trainers(id) ON DELETE SET NULL,
  name VARCHAR(150) NOT NULL, instructor VARCHAR(150) NOT NULL, style VARCHAR(20) NOT NULL, day VARCHAR(12) NOT NULL,
  start_time VARCHAR(5) NOT NULL, duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  level VARCHAR(15) NOT NULL DEFAULT 'Beginner', capacity INTEGER NOT NULL CHECK (capacity > 0),
  enrolled INTEGER NOT NULL DEFAULT 0 CHECK (enrolled >= 0 AND enrolled <= capacity),
  location VARCHAR(150) NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  status VARCHAR(10) NOT NULL DEFAULT 'Scheduled' CHECK (status IN ('Scheduled','Ongoing','Completed','Cancelled'))
);
CREATE TABLE IF NOT EXISTS fitness_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  title VARCHAR(150) NOT NULL, type VARCHAR(20) NOT NULL, member_id UUID REFERENCES fitness_members(id) ON DELETE CASCADE,
  trainer_id UUID NOT NULL REFERENCES fitness_trainers(id) ON DELETE CASCADE, date DATE NOT NULL,
  start_time VARCHAR(5) NOT NULL, duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  location VARCHAR(150) NOT NULL DEFAULT '', status VARCHAR(12) NOT NULL DEFAULT 'Scheduled'
    CHECK (status IN ('Scheduled','Completed','Cancelled','No Show')), notes TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sessions_gym_date ON fitness_sessions(gym_id, date);
CREATE TABLE IF NOT EXISTS member_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES fitness_members(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES membership_plans(id), start_date DATE NOT NULL DEFAULT CURRENT_DATE, end_date DATE NOT NULL,
  amount_paid NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  payment_status VARCHAR(10) NOT NULL DEFAULT 'Pending' CHECK (payment_status IN ('Paid','Pending','Overdue')),
  status VARCHAR(10) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Expired','Frozen','Cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_membership ON member_memberships(member_id) WHERE status = 'Active';
CREATE TABLE IF NOT EXISTS attendance_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES fitness_members(id) ON DELETE CASCADE, date DATE NOT NULL DEFAULT CURRENT_DATE,
  check_in VARCHAR(5) NOT NULL DEFAULT '07:00', check_out VARCHAR(5),
  session_type VARCHAR(20) NOT NULL DEFAULT 'Workout',
  status VARCHAR(10) NOT NULL DEFAULT 'Present' CHECK (status IN ('Present','Late','Absent','Excused')),
  UNIQUE (member_id, date, session_type)
);
CREATE TABLE IF NOT EXISTS fitness_progress_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES fitness_members(id) ON DELETE CASCADE, date DATE NOT NULL DEFAULT CURRENT_DATE,
  weight_kg NUMERIC(5,1) NOT NULL, height_cm NUMERIC(5,1), body_fat_percent NUMERIC(4,1) NOT NULL DEFAULT 0,
  bmi NUMERIC(4,1) NOT NULL DEFAULT 0, chest_cm NUMERIC(5,1) NOT NULL DEFAULT 0, waist_cm NUMERIC(5,1) NOT NULL DEFAULT 0,
  hips_cm NUMERIC(5,1) NOT NULL DEFAULT 0, arms_cm NUMERIC(5,1) NOT NULL DEFAULT 0,
  attendance_percent INTEGER NOT NULL DEFAULT 0, strength_score INTEGER NOT NULL DEFAULT 0, note TEXT
);
CREATE TABLE IF NOT EXISTS training_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES fitness_members(id) ON DELETE CASCADE,
  trainer_id UUID NOT NULL REFERENCES fitness_trainers(id) ON DELETE CASCADE, date DATE NOT NULL DEFAULT CURRENT_DATE,
  session_type VARCHAR(20) NOT NULL DEFAULT 'Workout', duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  exercises_completed INTEGER NOT NULL DEFAULT 0, total_exercises INTEGER NOT NULL DEFAULT 0 CHECK (exercises_completed <= total_exercises),
  calories_burned INTEGER NOT NULL DEFAULT 0, rating INTEGER NOT NULL DEFAULT 5 CHECK (rating BETWEEN 1 AND 5),
  status VARCHAR(12) NOT NULL DEFAULT 'Completed', notes TEXT NOT NULL DEFAULT ''
);
