"use client";

import * as React from "react";

/**
 * Aviso de alterações não salvas: cada formulário informa se está alterado;
 * a navegação entre seções pergunta antes de descartar e o navegador avisa
 * ao fechar/recarregar a página.
 */

type UnsavedChangesContextValue = {
  setDirty: (id: string, dirty: boolean) => void;
  /** true = pode seguir (nada alterado ou o usuário aceitou descartar) */
  confirmDiscard: () => boolean;
};

const UnsavedChangesContext = React.createContext<UnsavedChangesContextValue | null>(null);

const DISCARD_MESSAGE = "Há alterações não salvas. Descartar e continuar?";

export function UnsavedChangesProvider({ children }: { children: React.ReactNode }) {
  const dirtyRef = React.useRef(new Set<string>());

  React.useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (dirtyRef.current.size === 0) return;
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  const value = React.useMemo<UnsavedChangesContextValue>(
    () => ({
      setDirty: (id, dirty) => {
        if (dirty) dirtyRef.current.add(id);
        else dirtyRef.current.delete(id);
      },
      confirmDiscard: () => {
        if (dirtyRef.current.size === 0) return true;
        const ok = window.confirm(DISCARD_MESSAGE);
        if (ok) dirtyRef.current.clear();
        return ok;
      },
    }),
    [],
  );

  return <UnsavedChangesContext.Provider value={value}>{children}</UnsavedChangesContext.Provider>;
}

export function useUnsavedChanges() {
  const context = React.useContext(UnsavedChangesContext);
  if (!context) throw new Error("useUnsavedChanges precisa do UnsavedChangesProvider");
  return context;
}

/** Registra o estado "alterado" de um formulário enquanto ele está montado. */
export function useTrackDirty(id: string, dirty: boolean) {
  const { setDirty } = useUnsavedChanges();
  React.useEffect(() => {
    setDirty(id, dirty);
  }, [dirty, id, setDirty]);
  React.useEffect(() => () => setDirty(id, false), [id, setDirty]);
}
