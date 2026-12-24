import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import BuildingLibraryItemEditor from '@/components/tactical/BuildingLibraryItemEditor';
import type { ObstacleLibraryItem } from '@/data/tacticalBoard';

type WorkshopSave = (item: ObstacleLibraryItem) => string | undefined;

interface WorkshopSession {
  item: ObstacleLibraryItem;
  availableProps?: ObstacleLibraryItem[];
  onSave: WorkshopSave;
  onReturn: () => void;
}

interface BuildingWorkshopContextValue {
  openBuildingWorkshop: (session: WorkshopSession) => void;
}

const BuildingWorkshopContext = createContext<BuildingWorkshopContextValue | null>(null);

export function BuildingWorkshopProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<WorkshopSession | null>(null);
  const openBuildingWorkshop = useCallback((next: WorkshopSession) => setSession(next), []);
  const closeWorkshop = useCallback(() => {
    const active = session;
    setSession(null);
    active?.onReturn();
  }, [session]);
  const value = useMemo(() => ({ openBuildingWorkshop }), [openBuildingWorkshop]);

  return (
    <BuildingWorkshopContext.Provider value={value}>
      {children}
      {session ? (
        <BuildingLibraryItemEditor
          key={session.item.id}
          item={session.item}
          availableProps={session.availableProps}
          fullScreen
          onSave={session.onSave}
          onClose={closeWorkshop}
        />
      ) : null}
    </BuildingWorkshopContext.Provider>
  );
}

export function useBuildingWorkshop() {
  const context = useContext(BuildingWorkshopContext);
  if (!context) throw new Error('useBuildingWorkshop must be used within BuildingWorkshopProvider.');
  return context;
}
