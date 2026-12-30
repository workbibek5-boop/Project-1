-- =============================================================================
-- ELEVA TEXTILE PVT LTD — Additive Migration 0012
-- Team Diagram Import Staging, Exact Placement Audit Logs, and Admin Onboarding
-- Wizard Drafts (Save & Resume).
--
-- Strictly additive: preserves migrations 0000–0011 and all historical records.
-- =============================================================================

-- 1. Team Diagram Import Batches (CSV / Excel / PDF or Image reference review)
CREATE TABLE IF NOT EXISTS team_diagram_imports (
  id text PRIMARY KEY,
  environment text NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  tree_id text NOT NULL DEFAULT 'main',
  source_type text NOT NULL CHECK (source_type IN ('csv', 'excel', 'pdf_ref', 'image_ref', 'manual')),
  source_filename text,
  reference_note text,
  total_rows integer NOT NULL DEFAULT 0,
  valid_rows integer NOT NULL DEFAULT 0,
  error_rows integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'approved', 'committed', 'failed')),
  created_by text NOT NULL,
  approved_by text,
  committed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Exact Staging Rows (Sponsor ID & Matrix Parent ID strictly separated)
CREATE TABLE IF NOT EXISTS team_diagram_import_rows (
  id text PRIMARY KEY,
  import_id text NOT NULL REFERENCES team_diagram_imports(id) ON DELETE CASCADE,
  row_number integer NOT NULL,
  member_id text NOT NULL,
  member_name text NOT NULL,
  phone text,
  sponsor_id text,
  matrix_parent_id text,
  package_code text NOT NULL CHECK (package_code IN ('F', 'B', 'C')),
  matrix_level integer NOT NULL CHECK (matrix_level >= 1 AND matrix_level <= 8),
  slot_index integer NOT NULL CHECK (slot_index >= 1 AND slot_index <= 4),
  gpg_status text NOT NULL DEFAULT 'none' CHECK (gpg_status IN ('none', 'personal', 'team')),
  placement_status text NOT NULL DEFAULT 'pending' CHECK (placement_status IN ('pending', 'approved', 'placed', 'error')),
  validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (import_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_diagram_import_rows_batch
  ON team_diagram_import_rows (import_id, matrix_level, slot_index);

-- 3. Append-Only Matrix Placement & Override Audit Log
CREATE TABLE IF NOT EXISTS matrix_placement_audit_logs (
  id text PRIMARY KEY,
  environment text NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  tree_id text NOT NULL DEFAULT 'main',
  member_id text NOT NULL,
  sponsor_id text,
  matrix_parent_id text,
  matrix_level integer NOT NULL,
  slot_index integer NOT NULL,
  action_type text NOT NULL CHECK (action_type IN ('diagram_import', 'wizard_manual', 'wizard_auto', 'admin_override', 'move')),
  override_reason text,
  import_id text,
  actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_placement_audit_member
  ON matrix_placement_audit_logs (member_id, created_at DESC);

-- 4. Admin Member Onboarding Wizard Drafts (Save & Resume; never stores plaintext passwords)
CREATE TABLE IF NOT EXISTS member_onboarding_drafts (
  id text PRIMARY KEY,
  actor_id text NOT NULL,
  current_step integer NOT NULL DEFAULT 1 CHECK (current_step >= 1 AND current_step <= 6),
  member_id_preview text,
  member_name text,
  package_code text CHECK (package_code IN ('F', 'B', 'C')),
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'completed', 'discarded')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
