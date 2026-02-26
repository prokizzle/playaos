"use client";

import { useTransition } from "react";

interface TaskCheckboxProps {
  taskId: string;
  isCompleted: boolean;
  toggleAction: (formData: FormData) => Promise<void>;
}

export function TaskCheckbox({ taskId, isCompleted, toggleAction }: TaskCheckboxProps) {
  const [isPending, startTransition] = useTransition();

  const handleChange = () => {
    const formData = new FormData();
    formData.set("taskId", taskId);
    formData.set("completed", isCompleted ? "false" : "true");
    startTransition(() => {
      toggleAction(formData);
    });
  };

  return (
    <input
      type="checkbox"
      checked={isCompleted}
      onChange={handleChange}
      disabled={isPending}
      className={`checkbox checkbox-primary ${isPending ? "opacity-50" : ""}`}
    />
  );
}
