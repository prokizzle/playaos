-- Prevent longer cycles in the task hierarchy (e.g., A -> B -> C -> A)
-- by walking up the parent chain on insert/update of parent_task_id.

CREATE OR REPLACE FUNCTION prevent_task_cycles()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    cycle_found BOOLEAN;
BEGIN
    IF NEW.parent_task_id IS NULL THEN
        RETURN NEW;
    END IF;

    WITH RECURSIVE ancestor_chain AS (
        SELECT id, parent_task_id
        FROM tasks
        WHERE id = NEW.parent_task_id

        UNION ALL

        SELECT t.id, t.parent_task_id
        FROM tasks t
        JOIN ancestor_chain ac ON t.id = ac.parent_task_id
    )
    SELECT EXISTS (
        SELECT 1
        FROM ancestor_chain
        WHERE id = NEW.id
    )
    INTO cycle_found;

    IF cycle_found THEN
        RAISE EXCEPTION 'Updating task % with parent_task_id % would create a cycle in the task hierarchy.',
            NEW.id, NEW.parent_task_id
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_task_cycles_trigger ON tasks;
CREATE TRIGGER prevent_task_cycles_trigger
BEFORE INSERT OR UPDATE OF parent_task_id ON tasks
FOR EACH ROW
EXECUTE FUNCTION prevent_task_cycles();
