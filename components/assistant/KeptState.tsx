// components/assistant/KeptState.tsx
// State that outlives a remount of the assistant dialog. Docking and undocking moves the
// dialog to another place in the tree (the AppShell dock slot vs. the centred Sheet), so React
// unmounts and mounts it again and every useState inside starts over. useKeptState is a
// useState whose value is also written to a plain in-memory store owned by AssistantHost; a
// fresh mount reads it back from there. Memory only: nothing is written to storage, so a
// reload still starts clean (and secrets typed into the secure form are never kept here).
// Outside a KeptStateProvider (isolated component tests) it is exactly useState.
import * as React from "react";

export type KeptStore = Map<string, unknown>;

const KeptStateContext = React.createContext<KeptStore | null>(null);

export function KeptStateProvider({ store, children }: { store: KeptStore; children: React.ReactNode }) {
  return <KeptStateContext.Provider value={store}>{children}</KeptStateContext.Provider>;
}

export function useKeptState<T>(key: string, initial: T | (() => T)): [T, React.Dispatch<React.SetStateAction<T>>] {
  const store = React.useContext(KeptStateContext);
  const [value, setValue] = React.useState<T>(() => {
    if (store?.has(key)) return store.get(key) as T;
    return typeof initial === "function" ? (initial as () => T)() : initial;
  });
  // React flushes this effect before it renders the next update (e.g. the dock toggle), so the
  // copy mounted by that update finds the latest committed value.
  React.useEffect(() => {
    store?.set(key, value);
  }, [store, key, value]);
  return [value, setValue];
}
