import type {
  Alert,
  Appliance,
  Budget,
  Challenge,
  ChatMessage,
  DeviceEvent,
  ElectricityBill,
  EnergyReading,
  Household,
  Room,
  SensorDevice,
} from '../lib/models';

export interface Bill {
  id: string;
  periodStart: string;
  periodEnd: string;
  units: number;
  amount: number;
}
import {
  DEFAULT_APPLIANCES,
  DEFAULT_BILLS,
  DEFAULT_BUDGETS,
  DEFAULT_DEVICES,
  DEFAULT_HOUSEHOLD,
  DEFAULT_ROOMS,
  addDays,
  daySeed,
  generateDay,
  isoDate,
  lastNDates,
  projectBill,
  elapsedHourly,
  sumEnergy,
  compareWithHistory,
  estimatedBillTotal,
  type GeneratedDay,
} from '../lib/energy';
import { detectBehaviourFindings, detectPhantomLoads } from '../lib/insights';
import type { EnergyService, HistoricalComparison, OverviewSnapshot } from './EnergyService';

const LS_PREFIX = 'ecopulse:';

const load = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const save = <T>(key: string, value: T): void => {
  try {
    localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
  } catch {
    // storage full or blocked: demo data stays in-memory
  }
};

const uid = (): string => `id-${Math.random().toString(36).slice(2, 9)}`;

export class MockEnergyService implements EnergyService {
  private household: Household;
  private rooms: Room[];
  private appliances: Appliance[];
  private budgets: Budget[];
  private bills: ElectricityBill[];
  private devices: SensorDevice[];
  private deviceEvents: DeviceEvent[];
  private alertsAck: string[];
  private challengeState: Record<string, boolean>;
  private chat: ChatMessage[];
  private listeners = new Set<() => void>();
  private changeListeners = new Set<() => void>();
  private historicalDays: Record<string, GeneratedDay>;
  private overrides: Record<string, number>;
  private removedDates: string[];
  private scenario: 'normal' | 'high' | 'low';
  private simTimer: ReturnType<typeof setInterval> | null = null;
  private simOffsetW = 0;

  constructor() {
    this.household = load('household', DEFAULT_HOUSEHOLD);
    this.rooms = load('rooms', DEFAULT_ROOMS);
    this.appliances = load('appliances', DEFAULT_APPLIANCES);
    this.budgets = load('budgets', DEFAULT_BUDGETS);
    this.bills = load('bills', DEFAULT_BILLS);
    this.devices = load('devices', DEFAULT_DEVICES);
    this.deviceEvents = load('deviceEvents', []);
    this.alertsAck = load('alertsAck', []);
    this.challengeState = load('challengeState', {});
    this.chat = load('chat', []);
    this.historicalDays = load('historicalDays', {});
    this.overrides = load('historicalOverrides', {});
    this.removedDates = load('removedDates', []);
    this.scenario = load('scenario','normal');
    // Freeze an initial 120-day sample history. Later appliance edits affect
    // today's profile and future days, never silently rewrite existing records.
    if (!Object.keys(this.historicalDays).length) {
      for (const date of lastNDates(120).slice(0, -1)) {
        this.historicalDays[date] = generateDay(date, this.appliances, daySeed(date));
      }
      save('historicalDays', this.historicalDays);
    }
  }

  private saveAll(): void {
    save('household', this.household);
    save('rooms', this.rooms);
    save('appliances', this.appliances);
    save('budgets', this.budgets);
    save('bills', this.bills);
    save('devices', this.devices);
    save('deviceEvents', this.deviceEvents);
    save('alertsAck', this.alertsAck);
    save('challengeState', this.challengeState);
    save('chat', this.chat);
    save('historicalOverrides', this.overrides);
    save('removedDates', this.removedDates);
    save('scenario', this.scenario);
  }

  private cache: Record<string, ReturnType<typeof generateDay>> = {};

  private day(date: string): GeneratedDay {
    const today = isoDate(new Date());
    if (date >= today) {
      if (!this.cache[date]) {
        const original = generateDay(date, this.appliances, daySeed(date));
        const multiplier = this.scenario === 'high' ? 1.4 : this.scenario === 'low' ? 0.65 : 1;
        this.cache[date] = multiplier === 1 ? original : {
          ...original,
          totalKwh: original.totalKwh * multiplier,
          hourlyKwh: original.hourlyKwh.map(v => v * multiplier),
          hourlyByAppliance: Object.fromEntries(Object.entries(original.hourlyByAppliance).map(([id, values]) => [id, values.map(v => v * multiplier)])),
        };
      }
      return this.cache[date];
    }
    if (!this.historicalDays[date]) {
      this.historicalDays[date] = generateDay(date, this.appliances, daySeed(date));
      save('historicalDays', this.historicalDays);
    }
    const base = this.historicalDays[date];
    if (!(date in this.overrides)) return base;
    // Scale every appliance and hour identically to retain breakdown consistency.
    const total = this.overrides[date];
    const factor = base.totalKwh > 0 ? total / base.totalKwh : 0;
    const byAp = Object.fromEntries(Object.entries(base.hourlyByAppliance).map(([id, rows]) => [id, rows.map(v => v * factor)]));
    const hourly = base.totalKwh > 0 ? base.hourlyKwh.map(v => v * factor) : Array.from({length:24}, () => total / 24);
    return { ...base, totalKwh: total, hourlyKwh: hourly, hourlyByAppliance: byAp };
  }

  private invalidateCache(): void {
    this.cache = {};
    this.saveAll();
    this.changeListeners.forEach(listener => listener());
  }

  private persistChanges(): void {
    this.saveAll();
    this.changeListeners.forEach(listener => listener());
  }

  onDataChange(cb: () => void): () => void {
    this.changeListeners.add(cb);
    return () => { this.changeListeners.delete(cb); };
  }

  private elapsed(date: string, now = new Date()): GeneratedDay {
    const day = this.day(date);
    const byAp = Object.fromEntries(Object.entries(day.hourlyByAppliance).map(([id, values]) => [id, elapsedHourly(values, date, now)]));
    const hourly = elapsedHourly(day.hourlyKwh, date, now);
    return { ...day, hourlyByAppliance: byAp, hourlyKwh: hourly, totalKwh: sumEnergy(hourly) };
  }

  // ---- household / settings ----

  getHouseholdSync(): Household {
    return this.household;
  }

  async getHousehold(): Promise<Household> {
    return this.household;
  }

  async updateHousehold(patch: Partial<Household>): Promise<Household> {
    this.household = { ...this.household, ...patch };
    if (patch.monthlyBudget !== undefined) {
      this.budgets = this.budgets.map(b => b.scope === 'household' ? { ...b, amount: patch.monthlyBudget! } : b);
    }
    this.persistChanges();
    return this.household;
  }

  async resetDemoData(): Promise<void> {
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(LS_PREFIX) && k !== 'ecopulse:theme')
        .forEach((k) => localStorage.removeItem(k));
    } catch { /* in-memory demo still resets */ }
    this.household = DEFAULT_HOUSEHOLD;
    this.rooms = DEFAULT_ROOMS;
    this.appliances = DEFAULT_APPLIANCES;
    this.budgets = DEFAULT_BUDGETS;
    this.bills = DEFAULT_BILLS;
    this.devices = DEFAULT_DEVICES;
    this.deviceEvents = [];
    this.alertsAck = [];
    this.challengeState = {};
    this.chat = [];
    this.historicalDays = {};
    this.overrides = {};
    this.removedDates = [];
    this.scenario = 'normal';
    for (const date of lastNDates(120).slice(0, -1)) {
      this.historicalDays[date] = generateDay(date, this.appliances, daySeed(date));
    }
    save('historicalDays', this.historicalDays);
    this.invalidateCache();
  }

  // ---- rooms ----

  async getRooms(): Promise<Room[]> {
    return this.rooms;
  }

  async addRoom(room: Omit<Room, 'id'>): Promise<Room> {
    const created = { ...room, id: uid() };
    this.rooms = [...this.rooms, created];
    this.persistChanges();
    return created;
  }

  async updateRoom(id: string, patch: Partial<Room>): Promise<void> {
    this.rooms = this.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r));
    this.persistChanges();
  }

  async deleteRoom(id: string): Promise<void> {
    // Removing a room must not silently delete its appliances.
    this.appliances = this.appliances.map(ap => ap.roomId === id ? { ...ap, roomId: '' } : ap);
    this.rooms = this.rooms.filter((r) => r.id !== id);
    this.invalidateCache();
  }

  // ---- appliances ----

  async getAppliances(): Promise<Appliance[]> {
    return this.appliances;
  }

  async addAppliance(ap: Omit<Appliance, 'id'>): Promise<Appliance> {
    const created = { ...ap, id: uid() };
    this.appliances = [...this.appliances, created];
    this.invalidateCache();
    return created;
  }

  async updateAppliance(id: string, patch: Partial<Appliance>): Promise<void> {
    this.appliances = this.appliances.map((ap) => (ap.id === id ? { ...ap, ...patch } : ap));
    this.invalidateCache();
  }

  async deleteAppliance(id: string): Promise<void> {
    this.appliances = this.appliances.filter((ap) => ap.id !== id);
    this.invalidateCache();
  }

  // ---- readings ----

  getDemoScenario(): 'normal' | 'high' | 'low' { return this.scenario; }

  async setDemoScenario(scenario: 'normal' | 'high' | 'low'): Promise<void> {
    if (!['normal','high','low'].includes(scenario)) throw new Error('Invalid demo scenario.');
    this.scenario = scenario;
    this.invalidateCache();
  }

  async getGeneratedDay(date: string): Promise<GeneratedDay | null> {
    return this.removedDates.includes(date) ? null : this.elapsed(date);
  }

  async getCurrentPowerByAppliance(): Promise<Record<string, number>> {
    const day = this.day(isoDate(new Date()));
    const hour = new Date().getHours();
    return Object.fromEntries(Object.entries(day.hourlyByAppliance).map(([id, values]) => [id, (values[hour] ?? 0) * 1000 * (this.simOffsetW || 1)]));
  }

  async getHourlyByAppliance(date: string): Promise<Record<string, number[]>> {
    if (this.removedDates.includes(date)) return {};
    return this.elapsed(date).hourlyByAppliance;
  }

  async getHourlyTotal(date: string): Promise<number[]> {
    if (this.removedDates.includes(date)) return Array(24).fill(0);
    return this.elapsed(date).hourlyKwh;
  }

  async getDailyTotals(n: number): Promise<{ date: string; kwh: number }[]> {
    return lastNDates(n).filter(date => !this.removedDates.includes(date)).map(date => ({
      date, kwh: this.elapsed(date).totalKwh,
    }));
  }

  async getWeeklyTotals(n: number): Promise<{ label: string; kwh: number }[]> {
    const today = new Date();
    const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
    const out: { label: string; kwh: number }[] = [];
    for (let w = n - 1; w >= 0; w--) {
      const start = addDays(monday, -7 * w);
      let total = 0;
      for (let i = 0; i < 7; i++) {
        const date = isoDate(addDays(start, i));
        if (date > isoDate(today)) break;
        if (!this.removedDates.includes(date)) total += this.elapsed(date).totalKwh;
      }
      out.push({ label: w === 0 ? 'This week' : `${w} wk ago`, kwh: total });
    }
    return out;
  }

  async getMonthlyTotals(n: number): Promise<{ label: string; kwh: number }[]> {
    const now = new Date();
    const out: { label: string; kwh: number }[] = [];
    for (let m = n - 1; m >= 0; m--) {
      const year = now.getFullYear(), month = now.getMonth() - m;
      const start = new Date(year, month, 1);
      const end = new Date(year, month + 1, 1);
      let total = 0;
      for (let date = new Date(start); date < end && date <= now; date = addDays(date, 1)) {
        const str = isoDate(date);
        if (!this.removedDates.includes(str)) total += this.elapsed(str).totalKwh;
      }
      out.push({ label: m === 0 ? 'This month' : start.toLocaleDateString('en-IN', {month:'short',year:'2-digit'}), kwh: total });
    }
    return out;
  }

  async setHistoricalDailyTotal(date: string, kwh: number): Promise<void> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(kwh) || kwh < 0 || date >= isoDate(new Date()) || isoDate(new Date(`${date}T12:00:00`)) !== date) {
      throw new Error('Choose a valid past date and a non-negative kWh value.');
    }
    this.day(date); // persist its original deterministic record before an override
    this.overrides[date] = kwh;
    this.removedDates = this.removedDates.filter(d => d !== date);
    this.persistChanges();
  }

  async removeHistoricalRecord(date: string): Promise<void> {
    if (date >= isoDate(new Date())) throw new Error('Only completed days can be removed.');
    this.removedDates = [...new Set([...this.removedDates, date])];
    delete this.overrides[date];
    this.persistChanges();
  }

  async restoreHistoricalRecord(date: string): Promise<void> {
    this.removedDates = this.removedDates.filter(d => d !== date);
    this.persistChanges();
  }

  async getRemovedHistoricalDates(): Promise<string[]> { return [...this.removedDates].sort().reverse(); }

  async removeHistoricalOverride(date: string): Promise<void> {
    delete this.overrides[date];
    this.persistChanges();
  }

  async getHistoricalOverrides(): Promise<{ date: string; kwh: number }[]> {
    return Object.entries(this.overrides).map(([date,kwh]) => ({ date, kwh })).sort((a,b) => b.date.localeCompare(a.date));
  }

  async getHistoricalComparison(): Promise<HistoricalComparison> {
    const now = new Date(), date = isoDate(now);
    // The time window always ends at the same local hour/minute, on every date.
    const sameTime = (d: string): number => {
      const virtualTime = new Date(`${d}T00:00:00`);
      virtualTime.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds());
      return sumEnergy(elapsedHourly(this.day(d).hourlyKwh, d, virtualTime));
    };
    const past = lastNDates(30, addDays(now, -1)).filter(d => !this.removedDates.includes(d));
    const comparable = past.map(sameTime);
    const todayKwh = this.elapsed(date, now).totalKwh;
    const daily = compareWithHistory(todayKwh, comparable);
    const avg = (values: number[]) => values.length ? sumEnergy(values) / values.length : null;

    // Compare week-to-date with the same weekday and elapsed hour across
    // previous calendar weeks; never compare with a full seven-day week.
    const weekday = (now.getDay() + 6) % 7;
    const weekStart = addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), -weekday);
    const weekPortion = (start: Date): number | null => {
      let total = 0;
      for (let i = 0; i <= weekday; i++) {
        const d = isoDate(addDays(start, i));
        if (this.removedDates.includes(d)) return null;
        total += i === weekday ? sameTime(d) : this.day(d).totalKwh;
      }
      return total;
    };
    const thisWeek = weekPortion(weekStart);
    const weeks = Array.from({length: 4}, (_, i) => weekPortion(addDays(weekStart, -7*(i+1))))
      .filter((v): v is number => v !== null);
    const week = thisWeek === null ? null : compareWithHistory(thisWeek, weeks);

    // Compare month-to-date against equal-length portions of past months.
    // Months that lack the corresponding day (e.g. Feb versus the 31st) are skipped.
    const monthPortion = (start: Date): number | null => {
      const dayOfMonth = now.getDate();
      if (new Date(start.getFullYear(), start.getMonth()+1, 0).getDate() < dayOfMonth) return null;
      let total = 0;
      for (let i = 0; i < dayOfMonth; i++) {
        const d = isoDate(addDays(start, i));
        if (this.removedDates.includes(d)) return null;
        total += i === dayOfMonth-1 ? sameTime(d) : this.day(d).totalKwh;
      }
      return total;
    };
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const thisMonth = monthPortion(monthStart);
    const months = Array.from({length: 3}, (_,i) => monthPortion(new Date(now.getFullYear(), now.getMonth()-(i+1), 1)))
      .filter((v): v is number => v !== null);
    const month = thisMonth === null ? null : compareWithHistory(thisMonth, months);

    return {
      date, todayKwh, baselineKwh: daily.baseline, changePct: daily.changePct, previousDays: daily.count,
      rolling7Kwh: avg(comparable.slice(-7)), rolling30Kwh: avg(comparable.slice(-30)),
      weekToDateKwh: thisWeek, weekBaselineKwh: week?.baseline ?? null,
      weekChangePct: week?.changePct ?? null, previousWeeks: week?.count ?? 0,
      monthToDateKwh: thisMonth, monthBaselineKwh: month?.baseline ?? null,
      monthChangePct: month?.changePct ?? null, previousMonths: month?.count ?? 0,
    };
  }

  async getCurrentReadings(): Promise<EnergyReading> {
    const now = new Date();
    const today = this.day(isoDate(now));
    const hour = now.getHours();
    const hourKwh = today.hourlyKwh[hour] ?? 0;
    const power = hourKwh * 1000 * (this.simOffsetW || 1);
    return {
      timestamp: now.toISOString(),
      power: Math.max(0, power),
      voltage: today.avgVoltage + Math.sin(hour) * 1.5,
      current: Math.max(0, power) / ((today.avgVoltage + Math.sin(hour) * 1.5) * today.powerFactor),
      powerFactor: today.powerFactor,
      energyKwh: this.elapsed(isoDate(now), now).totalKwh,
      source: 'estimated',
    };
  }

  async getHeatmap(n: number): Promise<{ date: string; hour: number; kwh: number }[]> {
    const out: { date: string; hour: number; kwh: number }[] = [];
    for (const date of lastNDates(n)) {
      const d = this.day(date);
      if (!this.removedDates.includes(date)) this.elapsed(date).hourlyKwh.forEach((kwh, hour) => out.push({ date, hour, kwh }));
    }
    return out;
  }

  // ---- budgets ----

  async getBudgets(): Promise<Budget[]> {
    return this.budgets;
  }

  async addBudget(b: Omit<Budget, 'id'>): Promise<Budget> {
    const created = { ...b, id: uid() };
    this.budgets = [...this.budgets, created];
    this.persistChanges();
    return created;
  }

  async updateBudget(id: string, patch: Partial<Budget>): Promise<void> {
    this.budgets = this.budgets.map((b) => (b.id === id ? { ...b, ...patch } : b));
    const edited = this.budgets.find(b => b.id === id);
    if (edited?.scope === 'household' && patch.amount !== undefined) this.household = { ...this.household, monthlyBudget: patch.amount };
    this.persistChanges();
  }

  async deleteBudget(id: string): Promise<void> {
    this.budgets = this.budgets.filter((b) => b.id !== id);
    this.persistChanges();
  }

  // ---- bills ----

  async getBills(): Promise<ElectricityBill[]> {
    return [...this.bills].sort((a, b) => (a.periodEnd < b.periodEnd ? 1 : -1));
  }

  async addBill(b: Omit<ElectricityBill, 'id'>): Promise<ElectricityBill> {
    const created = { ...b, id: uid() };
    this.bills = [...this.bills, created];
    this.persistChanges();
    return created;
  }

  async updateBill(id: string, patch: Partial<ElectricityBill>): Promise<void> {
    this.bills = this.bills.map((b) => (b.id === id ? { ...b, ...patch } : b));
    this.persistChanges();
  }

  async deleteBill(id: string): Promise<void> {
    this.bills = this.bills.filter((b) => b.id !== id);
    this.persistChanges();
  }

  async getLegacyBills(): Promise<Bill[]> {
    return this.bills.map((b) => ({
      id: b.id,
      periodStart: b.periodStart,
      periodEnd: b.periodEnd,
      units: b.units,
      amount: b.total,
    }));
  }

  // ---- devices ----

  async getDevices(): Promise<SensorDevice[]> {
    return this.devices;
  }

  async addDevice(d: Omit<SensorDevice, 'id'>): Promise<SensorDevice> {
    const created: SensorDevice = { ...d, id: uid(), status: 'simulated' };
    this.devices = [...this.devices, created];
    this.deviceEvents = [
      { id: uid(), deviceId: created.id, type: 'registered', message: `${created.name} registered (simulated)`, at: new Date().toISOString() },
      ...this.deviceEvents,
    ];
    this.persistChanges();
    return created;
  }

  async updateDevice(id: string, patch: Partial<SensorDevice>): Promise<void> {
    this.devices = this.devices.map((d) => (d.id === id ? { ...d, ...patch } : d));
    this.persistChanges();
  }

  async deleteDevice(id: string): Promise<void> {
    this.devices = this.devices.filter((d) => d.id !== id);
    this.persistChanges();
  }

  async getDeviceEvents(): Promise<DeviceEvent[]> {
    return this.deviceEvents;
  }

  // ---- alerts & insights ----

  private computeAlerts(): Alert[] {
    const today = isoDate(new Date());
    const d = this.elapsed(today);
    const { estMonthlyBill } = this.computeSnapshot();
    const pref = (key: string, fallback: string) => {
      try { return localStorage.getItem(LS_PREFIX + key) ?? fallback; } catch { return fallback; }
    };
    const alerts: Alert[] = [];

    const budget = this.budgets.find((b) => b.scope === 'household')?.amount ?? this.household.monthlyBudget;
    const util = budget > 0 ? estMonthlyBill / budget : 0;
    const threshold = Math.min(100, Math.max(50, Number(pref('alertBudget','80')) || 80)) / 100;
    if (util >= 1)
      alerts.push({ id: `al-budget-over-${today}`, type: 'budget', severity: 'critical', title: 'Projected monthly budget exceeded', message: `Your projected bill (${Math.round(estMonthlyBill)}) is above your budget of ₹${budget}.`, detectedAt: today, acknowledged: false });
    else if (util >= threshold)
      alerts.push({ id: `al-budget-near-${today}`, type: 'budget', severity: 'warning', title: 'Approaching monthly budget', message: `Your projected bill is ${Math.round(util * 100)}% of your monthly electricity budget.`, detectedAt: today, acknowledged: false });

    if (pref('alertBehaviour','true') !== 'false') {
      const findings = detectBehaviourFindings(this.appliances, lastNDates(28, addDays(new Date(), -1)).filter(x => !this.removedDates.includes(x)).map(x => this.day(x)));
      findings.slice(0, 3).forEach((f) =>
        alerts.push({ id: `al-${f.id}-${today}`, applianceId: f.applianceId, type: 'behaviour', severity: f.severity, title: f.title, message: `${f.currentLabel}: ${f.currentValue} vs ${f.baselineLabel.toLowerCase()} ${f.baselineValue}.`, detectedAt: f.detectedAt, acknowledged: false }),
      );
    }
    const high = Number(pref('vHigh','240'));
    const low = Number(pref('vLow','220'));
    const hour = new Date().getHours();
    // Do not claim the forecast full-day extrema already occurred.
    const currentV = d.avgVoltage + Math.sin(hour) * 1.5;
    if (currentV > high)
      alerts.push({ id: `al-voltage-high-${today}`, type: 'voltage', severity: 'warning', title: 'High voltage detected', message: `Current simulated voltage is ${currentV.toFixed(0)} V, above your ${high} V threshold.`, detectedAt: today, acknowledged: false });
    if (currentV < low)
      alerts.push({ id: `al-voltage-low-${today}`, type: 'voltage', severity: 'warning', title: 'Low voltage detected', message: `Current simulated voltage is ${currentV.toFixed(0)} V, below your ${low} V threshold.`, detectedAt: today, acknowledged: false });
    if (pref('alertNight','true') !== 'false' && hour >= 5) {
      const last7 = lastNDates(7, addDays(new Date(), -1)).filter(x=>!this.removedDates.includes(x));
      const historical = last7.map(x => sumEnergy(this.day(x).hourlyKwh.slice(0,5)));
      const baseline = historical.length ? sumEnergy(historical) / historical.length : 0;
      const night = sumEnergy(d.hourlyKwh.slice(0,5));
      if (baseline > 0 && night > baseline * 1.25)
        alerts.push({ id: `al-night-${today}`, type: 'night', severity: 'warning', title: 'Above-average night electricity use', message: `Simulated 12 AM–5 AM consumption was ${Math.round((night / baseline - 1) * 100)}% above the previous 7-night average.`, detectedAt: today, acknowledged: false });
    }

    return alerts.filter((a) => !this.alertsAck.includes(a.id));
  }

  async getAlerts(): Promise<Alert[]> {
    return this.computeAlerts();
  }

  async acknowledgeAlert(id: string): Promise<void> {
    if (!this.alertsAck.includes(id)) this.alertsAck = [...this.alertsAck, id];
    this.persistChanges();
  }

  async acknowledgeAllAlerts(): Promise<void> {
    this.alertsAck = [...new Set([...this.alertsAck, ...this.computeAlerts().map((a) => a.id)])];
    this.persistChanges();
  }

  async getChallenges(): Promise<Challenge[]> {
    return load('challenges', DEFAULT_CHALLENGES).map((c) => ({
      ...c,
      joined: this.challengeState[c.id] ?? c.joined,
    }));
  }

  async toggleChallenge(id: string): Promise<void> {
    this.challengeState[id] = !(this.challengeState[id] ?? false);
    this.persistChanges();
  }

  async getChatHistory(): Promise<ChatMessage[]> {
    return this.chat;
  }

  async addChatMessage(m: Omit<ChatMessage, 'id' | 'at'>): Promise<void> {
    this.chat = [...this.chat, { ...m, id: uid(), at: new Date().toISOString() }];
    this.persistChanges();
  }

  // ---- derived snapshot used by Overview, prediction, budgets ----

  computeSnapshot(): {
    currentPowerW: number;
    todayKwh: number;
    monthKwh: number;
    estMonthlyBill: number;
    budgetUtilization: number;
    energyScore: number;
    scoreBreakdown: OverviewSnapshot['scoreBreakdown'];
    daysElapsed: number;
    daysRemaining: number;
    daysInCycle: number;
  } {
    const now = new Date();
    const todayStr = isoDate(now);
    const today = this.elapsed(todayStr, now);

    // billing cycle
    const startDay = this.household.billingCycleStartDay;
    let cycleStart: Date;
    if (now.getDate() >= startDay) cycleStart = new Date(now.getFullYear(), now.getMonth(), startDay);
    else cycleStart = new Date(now.getFullYear(), now.getMonth() - 1, startDay);
    const nextCycle = new Date(cycleStart);
    nextCycle.setMonth(nextCycle.getMonth() + 1);
    const daysInCycle = Math.round((nextCycle.getTime() - cycleStart.getTime()) / 86400000);
    const daysElapsed = Math.max(1, Math.round((new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime() - cycleStart.getTime()) / 86400000) + 1);
    const daysRemaining = Math.max(0, daysInCycle - daysElapsed);
    const elapsedFraction = (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86400;

    const cycleDates = lastNDates(daysElapsed).filter((d) => d >= isoDate(cycleStart) && !this.removedDates.includes(d));
    const monthKwh = cycleDates.reduce((s, d) => s + this.elapsed(d, now).totalKwh, 0);
    const effectiveElapsed = Math.max(0.01, daysElapsed - 1 + elapsedFraction);
    const projectedUnits = (monthKwh / effectiveElapsed) * daysInCycle;
    const estMonthlyBill = estimatedBillTotal(projectedUnits, this.household);

    const budget = this.budgets.find((b) => b.scope === 'household')?.amount ?? this.household.monthlyBudget;
    const budgetUtilization = budget > 0 ? (estMonthlyBill / budget) * 100 : 0;

    // Energy score: transparent rule-based indicators
    const breakdown: OverviewSnapshot['scoreBreakdown'] = [];
    let score = 0;
    // 1. budget performance (30)
    const bp = budgetUtilization <= 80 ? 30 : budgetUtilization <= 100 ? 18 : 6;
    score += bp;
    breakdown.push({ label: 'Budget performance', points: bp, maxPoints: 30, detail: budgetUtilization <= 80 ? 'Projected spend is within 80% of budget.' : budgetUtilization <= 100 ? 'Projected spend is close to budget.' : 'Projected spend exceeds budget.' });
    // 2. night consumption (25): share of energy between 12AM-5AM
    const nightKwh = cycleDates.reduce((s, d) => s + [0,1,2,3,4].reduce((x, h) => x + this.elapsed(d, now).hourlyKwh[h], 0), 0);
    const nightPct = (nightKwh / Math.max(monthKwh, 0.001)) * 100;
    const np = nightPct <= 12 ? 25 : nightPct <= 18 ? 15 : 5;
    score += np;
    breakdown.push({ label: 'Night-time consumption', points: np, maxPoints: 25, detail: `${nightPct.toFixed(0)}% of your consumption happens between 12 AM and 5 AM.` });
    // 3. continuous loads (25)
    const phantoms = detectPhantomLoads(this.appliances, lastNDates(14, addDays(now,-1)).filter(x=>!this.removedDates.includes(x)).map((x) => this.day(x)), this.household.tariffRate);
    const worstPhantom = phantoms[0]?.avgPowerW ?? 0;
    const pp = worstPhantom < 10 ? 25 : worstPhantom < 30 ? 15 : 5;
    score += pp;
    breakdown.push({ label: 'Continuous loads', points: pp, maxPoints: 25, detail: worstPhantom < 10 ? 'No significant overnight standby load detected.' : `An overnight load drawing about ${worstPhantom} W was detected.` });
    // 4. recent pattern (20): this week vs previous week
    // Equal-length completed 7-day periods, excluding today's incomplete data.
    const prevWeek = lastNDates(14, addDays(now, -1)).filter(d => !this.removedDates.includes(d));
    const first = prevWeek.slice(0, 7), second = prevWeek.slice(7);
    const baselineWeek = first.reduce((s,d) => s + this.day(d).totalKwh,0);
    const recentWeek = second.reduce((s,d) => s + this.day(d).totalKwh,0);
    const wkPct = baselineWeek > 0 ? (recentWeek / baselineWeek - 1) * 100 : 0;
    const rp = wkPct <= 0 ? 20 : wkPct <= 8 ? 12 : 4;
    score += rp;
    breakdown.push({ label: 'Recent consumption trend', points: rp, maxPoints: 20, detail: wkPct <= 0 ? 'Last 7 completed days used no more than the preceding 7 days.' : `Last 7 completed days used ${wkPct.toFixed(0)}% more energy than the preceding 7 days.` });

    return {
      currentPowerW: (this.day(todayStr).hourlyKwh[now.getHours()] ?? 0) * 1000 * (this.simOffsetW || 1),
      todayKwh: today.totalKwh,
      monthKwh,
      estMonthlyBill,
      budgetUtilization,
      energyScore: score,
      scoreBreakdown: breakdown,
      daysElapsed,
      daysRemaining,
      daysInCycle,
    };
  }

  projectBillForHousehold(): ReturnType<typeof projectBill> {
    const snap = this.computeSnapshot();
    const now = new Date();
    const daysElapsed = Math.max(0.01, snap.daysElapsed - 1 + (now.getHours()*3600+now.getMinutes()*60+now.getSeconds())/86400);
    const projectedUnits = Math.round((snap.monthKwh / daysElapsed) * snap.daysInCycle);
    return { projectedUnits, projectedTotal: Math.round(estimatedBillTotal(projectedUnits, this.household)) };
  }

  // ---- simulator ----

  startSimulator(): void {
    if (this.simTimer) return;
    this.simTimer = setInterval(() => {
      // Small, repeatable instantaneous variation around the same hourly model.
      this.simOffsetW = 0.96 + Math.random() * 0.08;
      this.listeners.forEach((cb) => cb());
    }, 3000);
  }

  stopSimulator(): void {
    if (this.simTimer) {
      clearInterval(this.simTimer);
      this.simTimer = null;
    }
    this.simOffsetW = 0;
    this.listeners.forEach(cb => cb());
  }

  isSimulatorRunning(): boolean {
    return this.simTimer !== null;
  }

  onSimulatorTick(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}

const DEFAULT_CHALLENGES: Challenge[] = [
  { id: 'ch-1', title: 'Cut weekly consumption by 5%', description: 'Use 5% less electricity than last week. Small changes like shorter AC use and switching off standby loads count.', target: '5% reduction', progressPct: 62, estSavings: 140, participants: 1284, joined: false },
  { id: 'ch-2', title: 'Quiet nights challenge', description: 'Keep your night-time (12 AM-5 AM) consumption below your 7-day average every night this week.', target: '7 nights', progressPct: 43, estSavings: 90, participants: 856, joined: true },
  { id: 'ch-3', title: 'Stay within budget', description: 'Finish this billing cycle within your household electricity budget.', target: 'Under budget', progressPct: 78, estSavings: 250, participants: 2103, joined: true },
  { id: 'ch-4', title: '7-day energy-saving streak', description: 'Complete all 7 daily tips: geyser timer, AC at 26°C, full washing loads, and more.', target: '7 days', progressPct: 100, estSavings: 60, participants: 3417, joined: false },
];

export const energyService = new MockEnergyService();
