-- Migration: Add Build & Strike Task Management
-- Phase 2: Replaces "Build / Strike" and "To Do List" tabs

-- Task phases
CREATE TYPE task_phase AS ENUM (
  'pre_event',
  'build_week',
  'burn_week',
  'strike'
);

-- Task priority levels
CREATE TYPE task_priority AS ENUM (
  'low',
  'medium',
  'high',
  'urgent'
);

-- Task status
CREATE TYPE task_status AS ENUM (
  'not_started',
  'in_progress',
  'completed',
  'blocked',
  'cancelled'
);

-- Teams/departments
CREATE TYPE task_team AS ENUM (
  'infrastructure',
  'kitchen',
  'power',
  'water',
  'entertainment',
  'logistics',
  'placement',
  'general'
);

-- Tasks table
CREATE TABLE IF NOT EXISTS tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  phase task_phase NOT NULL DEFAULT 'build_week',
  priority task_priority NOT NULL DEFAULT 'medium',
  status task_status NOT NULL DEFAULT 'not_started',
  team task_team NOT NULL DEFAULT 'general',
  estimated_duration_hours DECIMAL(4, 1),
  due_date DATE,
  assignee_id UUID REFERENCES profiles(id),
  completed_at TIMESTAMPTZ,
  completed_by UUID REFERENCES profiles(id),
  dependencies UUID[], -- Array of task IDs this depends on
  notes TEXT,
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM CURRENT_DATE),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Task comments/updates
CREATE TABLE IF NOT EXISTS task_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- View for tasks by phase
CREATE OR REPLACE VIEW tasks_by_phase AS
SELECT
  phase,
  status,
  COUNT(*) as task_count,
  COUNT(*) FILTER (WHERE status = 'completed') as completed_count,
  SUM(estimated_duration_hours) as total_hours,
  SUM(estimated_duration_hours) FILTER (WHERE status = 'completed') as completed_hours
FROM tasks
WHERE year = EXTRACT(YEAR FROM CURRENT_DATE)
GROUP BY phase, status
ORDER BY phase, status;

-- View for task summary by team
CREATE OR REPLACE VIEW tasks_by_team AS
SELECT
  team,
  COUNT(*) as total_tasks,
  COUNT(*) FILTER (WHERE status = 'not_started') as not_started,
  COUNT(*) FILTER (WHERE status = 'in_progress') as in_progress,
  COUNT(*) FILTER (WHERE status = 'completed') as completed,
  COUNT(*) FILTER (WHERE status = 'blocked') as blocked,
  SUM(estimated_duration_hours) as total_hours
FROM tasks
WHERE year = EXTRACT(YEAR FROM CURRENT_DATE)
GROUP BY team
ORDER BY team;

-- View for overdue tasks
CREATE OR REPLACE VIEW overdue_tasks AS
SELECT
  t.*,
  p.name as assignee_name
FROM tasks t
LEFT JOIN profiles p ON p.id = t.assignee_id
WHERE t.due_date < CURRENT_DATE
  AND t.status NOT IN ('completed', 'cancelled')
  AND t.year = EXTRACT(YEAR FROM CURRENT_DATE)
ORDER BY t.due_date, t.priority DESC;

-- RLS Policies
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_comments ENABLE ROW LEVEL SECURITY;

-- Admins can manage all tasks
CREATE POLICY "Admins can manage tasks"
  ON tasks
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Members can view tasks
CREATE POLICY "Members can view tasks"
  ON tasks
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('member', 'admin')
    )
  );

-- Assignees can update their own tasks
CREATE POLICY "Assignees can update own tasks"
  ON tasks
  FOR UPDATE
  TO authenticated
  USING (assignee_id = auth.uid())
  WITH CHECK (assignee_id = auth.uid());

-- Anyone authenticated can add comments
CREATE POLICY "Authenticated users can manage task comments"
  ON task_comments
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles WHERE profiles.id = auth.uid()
    )
  );

-- Trigger to auto-set completed_at when status changes to completed
CREATE OR REPLACE FUNCTION set_task_completion()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'completed' AND OLD.status != 'completed' THEN
    NEW.completed_at := NOW();
    NEW.completed_by := auth.uid();
  END IF;
  IF NEW.status != 'completed' AND OLD.status = 'completed' THEN
    NEW.completed_at := NULL;
    NEW.completed_by := NULL;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER task_completion_trigger
  BEFORE UPDATE ON tasks
  FOR EACH ROW
  EXECUTE FUNCTION set_task_completion();

-- Indexes
CREATE INDEX IF NOT EXISTS idx_tasks_phase ON tasks(phase);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_team ON tasks(team);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_year ON tasks(year);
CREATE INDEX IF NOT EXISTS idx_task_comments_task ON task_comments(task_id);
