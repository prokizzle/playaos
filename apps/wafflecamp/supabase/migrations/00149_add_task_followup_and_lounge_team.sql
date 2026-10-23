-- Add research/spike workflow to tasks and expand team enum

-- Add 'lounge' to task_team enum
ALTER TYPE task_team ADD VALUE IF NOT EXISTS 'lounge';

-- Flag for tasks that need followup (research, spikes, open questions)
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS needs_followup BOOLEAN NOT NULL DEFAULT false;

-- Resolution/answer field for research tasks
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS resolution TEXT;
