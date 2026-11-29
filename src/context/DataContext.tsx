import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { energyService } from '../services/MockEnergyService';
import type { Appliance, Household, Room } from '../lib/models';

interface AppData {
  household: Household;
  rooms: Room[];
  appliances: Appliance[];
  simulatorOn: boolean;
  refresh: () => void;
  setSimulatorOn: (on: boolean) => void;
}

const DataContext = createContext<AppData | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const [household, setHousehold] = useState<Household>(energyService.getHouseholdSync());
  const [rooms, setRooms] = useState<Room[]>([]);
  const [appliances, setAppliances] = useState<Appliance[]>([]);
  const [simulatorOn, setSimulatorOnState] = useState(energyService.isSimulatorRunning());
  const [, setRevision] = useState(0);

  const refresh = () => {
    setHousehold(energyService.getHouseholdSync());
    void energyService.getRooms().then(setRooms);
    void energyService.getAppliances().then(setAppliances);
    setRevision(v => v + 1);
  };

  useEffect(() => {
    // Writes on any page update shared settings/appliances immediately.
    const unsubscribe = energyService.onDataChange(() => {
      setHousehold(energyService.getHouseholdSync());
      void energyService.getRooms().then(setRooms);
      void energyService.getAppliances().then(setAppliances);
      setRevision(v => v + 1);
    });
    void energyService.getRooms().then(setRooms);
    void energyService.getAppliances().then(setAppliances);
    return unsubscribe;
  }, []);

  const setSimulatorOn = (on: boolean) => {
    if (on) energyService.startSimulator();
    else energyService.stopSimulator();
    setSimulatorOnState(on);
  };

  return (
    <DataContext.Provider value={{ household, rooms, appliances, simulatorOn, refresh, setSimulatorOn }}>
      {children}
    </DataContext.Provider>
  );
}

export function useData(): AppData {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used within DataProvider');
  return ctx;
}
