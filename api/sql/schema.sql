-- Planned PostgreSQL (Neon) schema for GradeWise (not executed in local JSON prototype mode).
-- Stores strictly scoped per-student records, separate stage snapshots, and aggregated cohort stats.

CREATE TABLE branches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  abbreviation TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE users (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL, -- scrypt or argon2id hash only; never plaintext
  branch_id TEXT NOT NULL REFERENCES branches(id),
  batch TEXT NOT NULL,
  regulation TEXT NOT NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE grading_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('absolute', 'relative', 'custom')),
  academic_year TEXT NOT NULL,
  regulation TEXT NOT NULL,
  batch TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  is_confirmed_by_university BOOLEAN NOT NULL DEFAULT FALSE,
  min_cohort_size INT NOT NULL DEFAULT 20,
  force_distribution BOOLEAN NOT NULL DEFAULT FALSE,
  retake_policy TEXT NOT NULL DEFAULT 'replace_previous',
  config_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE semesters (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  semester_number INT NOT NULL CHECK (semester_number BETWEEN 1 AND 8),
  academic_year TEXT NOT NULL,
  regulation TEXT NOT NULL,
  batch TEXT NOT NULL,
  current_stage INT NOT NULL CHECK (current_stage BETWEEN 1 AND 5),
  draft_entries_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_synthetic BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, branch_id, semester_number)
);

CREATE TABLE stage_snapshots (
  id UUID PRIMARY KEY,
  semester_id UUID NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  stage INT NOT NULL CHECK (stage BETWEEN 1 AND 4),
  label TEXT NOT NULL,
  rule_id TEXT REFERENCES grading_rules(id),
  estimated_sgpa NUMERIC(4,2),
  entries_json JSONB NOT NULL,
  outcomes_json JSONB NOT NULL,
  is_synthetic BOOLEAN NOT NULL DEFAULT FALSE,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE official_results (
  id UUID PRIMARY KEY,
  semester_id UUID UNIQUE NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  official_sgpa NUMERIC(4,2),
  computed_sgpa NUMERIC(4,2),
  subjects_json JSONB NOT NULL,
  correction_log_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_synthetic BOOLEAN NOT NULL DEFAULT FALSE,
  entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Anonymized cohort distributions (no hall-ticket numbers or individual student IDs)
CREATE TABLE cohort_distributions (
  id TEXT PRIMARY KEY,
  subject_code TEXT NOT NULL,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  semester_number INT NOT NULL,
  academic_year TEXT NOT NULL,
  batch TEXT NOT NULL,
  scheme_id TEXT NOT NULL,
  sample_size INT NOT NULL,
  aggregated_scores NUMERIC[] NOT NULL,
  is_synthetic BOOLEAN NOT NULL DEFAULT TRUE,
  source_label TEXT NOT NULL
);
