-- Prevent task from being its own parent (self-referencing cycle)
ALTER TABLE tasks ADD CONSTRAINT tasks_no_self_parent CHECK (parent_task_id IS NULL OR parent_task_id != id);
