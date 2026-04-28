import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { ModelId } from "../lib/thread-adapter";

interface ModelContextValue {
  model: ModelId;
  setModel: (model: ModelId) => void;
}

const ModelContext = createContext<ModelContextValue | null>(null);

const DEFAULT_MODEL: ModelId = "dynamic/normal";

export function ModelProvider({ children }: { children: ReactNode }) {
  const [model, setModelState] = useState<ModelId>(DEFAULT_MODEL);

  const setModel = useCallback((next: ModelId) => {
    setModelState(next);
  }, []);

  return <ModelContext.Provider value={{ model, setModel }}>{children}</ModelContext.Provider>;
}

export function useModel(): ModelContextValue {
  const ctx = useContext(ModelContext);
  if (!ctx) throw new Error("useModel must be used within a ModelProvider");
  return ctx;
}
