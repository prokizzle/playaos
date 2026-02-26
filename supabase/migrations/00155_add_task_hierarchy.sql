-- Add parent/child task hierarchy for planning checklists and work breakdown

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS parent_task_id UUID REFERENCES tasks(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_task_id);

-- View: task tree with depth and parent title
CREATE OR REPLACE VIEW task_tree AS
WITH RECURSIVE tree AS (
  SELECT
    id, title, parent_task_id, team, phase, status, priority,
    due_date, sort_order, needs_followup, year,
    0 as depth,
    ARRAY[id] as path
  FROM tasks
  WHERE parent_task_id IS NULL

  UNION ALL

  SELECT
    t.id, t.title, t.parent_task_id, t.team, t.phase, t.status, t.priority,
    t.due_date, t.sort_order, t.needs_followup, t.year,
    tree.depth + 1,
    tree.path || t.id
  FROM tasks t
  JOIN tree ON t.parent_task_id = tree.id
  WHERE NOT t.id = ANY(tree.path)
)
SELECT
  tree.*,
  parent.title as parent_title,
  (SELECT COUNT(*) FROM tasks c WHERE c.parent_task_id = tree.id) as child_count,
  (SELECT COUNT(*) FROM tasks c WHERE c.parent_task_id = tree.id AND c.status = 'completed') as completed_child_count
FROM tree
LEFT JOIN tasks parent ON parent.id = tree.parent_task_id
ORDER BY tree.path, tree.sort_order;
