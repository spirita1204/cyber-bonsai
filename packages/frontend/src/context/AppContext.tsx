/**
 * Global application state via React Context.
 * Requirements: 5.1
 */
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, BonsaiSummary } from '../api/client';

interface AppContextValue {
  /** Currently selected bonsai ID, or null when on overview */
  selectedBonsaiId: string | null;
  /** Loaded bonsai list */
  bonsaiList: BonsaiSummary[];
  /** Loading state for bonsai list */
  bonsaiListLoading: boolean;
  /** Navigate to a specific bonsai detail view */
  setSelectedBonsaiId: (id: string | null) => void;
  /** Reload bonsai list from API */
  refreshBonsaiList: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [selectedBonsaiId, setSelectedBonsaiId] = useState<string | null>(null);
  const [bonsaiList, setBonsaiList] = useState<BonsaiSummary[]>([]);
  const [bonsaiListLoading, setBonsaiListLoading] = useState(false);

  const refreshBonsaiList = useCallback(async () => {
    setBonsaiListLoading(true);
    try {
      const list = await api.listBonsai();
      setBonsaiList(list);
    } catch (err) {
      console.error('Failed to load bonsai list', err);
    } finally {
      setBonsaiListLoading(false);
    }
  }, []);

  // Load on mount
  useEffect(() => {
    void refreshBonsaiList();
  }, [refreshBonsaiList]);

  return (
    <AppContext.Provider
      value={{ selectedBonsaiId, bonsaiList, bonsaiListLoading, setSelectedBonsaiId, refreshBonsaiList }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppContext must be used inside AppProvider');
  return ctx;
}
