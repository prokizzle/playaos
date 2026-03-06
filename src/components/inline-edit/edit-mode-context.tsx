"use client";

import { createContext, useContext, useState } from "react";

type EditModeContextType = { editMode: boolean; setEditMode: (v: boolean) => void };

// eslint-disable-next-line @typescript-eslint/no-empty-function
const EditModeContext = createContext<EditModeContextType>({
  editMode: false,
  setEditMode: () => {
    /* noop default */
  },
});

export function EditModeProvider({ children }: { children: React.ReactNode }) {
  const [editMode, setEditMode] = useState(false);
  return <EditModeContext.Provider value={{ editMode, setEditMode }}>{children}</EditModeContext.Provider>;
}

export function useEditMode() {
  return useContext(EditModeContext);
}
