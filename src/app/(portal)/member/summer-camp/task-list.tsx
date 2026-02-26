"use client";

import { useState } from "react";

import { CheckCircle, Clock, Users } from "lucide-react";

import { cancelTaskSignup, signUpForTask } from "./actions";

interface Task {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  max_signups: number | null;
  estimated_hours: number | null;
  signups: { count: number }[] | null;
}

interface TaskListProps {
  tasks: Task[];
  signedUpTaskIds: Set<string>;
  userId: string;
}

export function TaskList({ tasks, signedUpTaskIds, userId }: TaskListProps) {
  const [loading, setLoading] = useState<string | null>(null);

  async function handleSignUp(taskId: string) {
    setLoading(taskId);
    await signUpForTask(userId, taskId);
    setLoading(null);
  }

  async function handleCancel(taskId: string) {
    setLoading(taskId);
    await cancelTaskSignup(userId, taskId);
    setLoading(null);
  }

  // Group tasks by category
  const tasksByCategory = tasks.reduce(
    (acc, task) => {
      const category = task.category || "Other";
      if (!acc[category]) acc[category] = [];
      acc[category].push(task);
      return acc;
    },
    {} as Record<string, Task[]>,
  );

  return (
    <div className="space-y-6">
      {Object.entries(tasksByCategory).map(([category, categoryTasks]) => (
        <div key={category}>
          <h3 className="mb-3 font-medium text-base-content/60 text-sm uppercase tracking-wide">{category}</h3>
          <div className="space-y-3">
            {categoryTasks.map((task) => {
              const signupCount = task.signups?.[0]?.count ?? 0;
              const isFull = task.max_signups ? signupCount >= task.max_signups : false;
              const isSignedUp = signedUpTaskIds.has(task.id);

              return (
                <div
                  key={task.id}
                  className={`rounded-lg border p-4 ${isSignedUp ? "border-success/30 bg-success/10" : "bg-base-100"}`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        {isSignedUp && <CheckCircle className="h-4 w-4 text-success" />}
                        <h4 className="font-medium">{task.title}</h4>
                      </div>
                      {task.description && <p className="mt-1 text-base-content/60 text-sm">{task.description}</p>}
                      <div className="mt-2 flex items-center gap-4 text-base-content/60 text-sm">
                        {task.estimated_hours && (
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {task.estimated_hours}h
                          </span>
                        )}
                        <span className="flex items-center gap-1">
                          <Users className="h-3 w-3" />
                          {signupCount}
                          {task.max_signups && ` / ${task.max_signups}`} signed up
                        </span>
                      </div>
                    </div>

                    <div>
                      {isSignedUp ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => handleCancel(task.id)}
                          disabled={loading === task.id}
                        >
                          {loading === task.id ? "..." : "Cancel"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleSignUp(task.id)}
                          disabled={loading === task.id || isFull}
                        >
                          {loading === task.id ? "..." : isFull ? "Full" : "Sign Up"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
