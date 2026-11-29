/** Demo-only DTO sanitizer. Values are not authenticated and must never be used as real meter evidence. */
const bounded = (v, min = 0, max = 100000000) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;
const str = (v, max = 90) => typeof v === 'string' ? v.slice(0, max).replace(/[\u0000-\u001f]/g, ' ') : '';
const arr = (v, limit, fn) => Array.isArray(v) ? v.slice(0, limit).map(fn).filter(Boolean) : [];
const date = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
const num = (n) => bounded(n) ?? 0;

export function normalizeDemoSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.mode !== 'demo') {
    throw new Error('Invalid demo data format.');
  }
  if (JSON.stringify(raw).length > 75000) throw new Error('Demo data is too large.');
  const h = raw.household && typeof raw.household === 'object' ? raw.household : {};
  const currentDate = date(raw.currentDate) || '';
  const c = raw.comparison && typeof raw.comparison === 'object' ? raw.comparison : {};
  const comparison = date(c.date) ? {
    date:c.date, todayKwh:bounded(c.todayKwh,0,100000), baselineKwh:bounded(c.baselineKwh,0,100000),
    changePct: typeof c.changePct === 'number' && Number.isFinite(c.changePct) && Math.abs(c.changePct) < 100000 ? c.changePct : null,
    previousDays:bounded(c.previousDays,0,366), rolling7Kwh:bounded(c.rolling7Kwh,0,100000), rolling30Kwh:bounded(c.rolling30Kwh,0,100000),
    weekToDateKwh:bounded(c.weekToDateKwh,0,100000), weekBaselineKwh:bounded(c.weekBaselineKwh,0,100000),
    weekChangePct: typeof c.weekChangePct === 'number' && Number.isFinite(c.weekChangePct) && Math.abs(c.weekChangePct) < 100000 ? c.weekChangePct : null,
    previousWeeks:bounded(c.previousWeeks,0,52),
    monthToDateKwh:bounded(c.monthToDateKwh,0,100000), monthBaselineKwh:bounded(c.monthBaselineKwh,0,100000),
    monthChangePct: typeof c.monthChangePct === 'number' && Number.isFinite(c.monthChangePct) && Math.abs(c.monthChangePct) < 100000 ? c.monthChangePct : null,
    previousMonths:bounded(c.previousMonths,0,24)
  } : null;
  const household = {
    tariffRate: bounded(h.tariffRate, 0, 1000),
    tariffCurrency: ['INR', 'USD', 'EUR', 'GBP'].includes(h.tariffCurrency) ? h.tariffCurrency : 'INR',
    monthlyBudget: bounded(h.monthlyBudget, 0, 10000000),
    billingCycleStartDay: bounded(h.billingCycleStartDay, 1, 28),
    tariffTiers: arr(h.tariffTiers, 12, t => t && bounded(t.upToUnits, 0, 100000) !== null && bounded(t.rate, 0, 1000) !== null ? { upToUnits: t.upToUnits, rate: t.rate } : null),
  };
  const daily = arr(raw.daily, 100, d => d && date(d.date) && bounded(d.kwh, 0, 100000) !== null ? { date: d.date, kwh: d.kwh } : null)
    .sort((a,b) => a.date.localeCompare(b.date)).filter((d, i, a) => i === 0 || d.date !== a[i-1].date);
  const periodTotals = source => arr(source, 12, item=>item && str(item.label) && bounded(item.kwh, 0, 100000) !== null
    ? {label:str(item.label,40),kwh:item.kwh} : null);
  const weekly = periodTotals(raw.weekly);
  const monthly = periodTotals(raw.monthly);
  const appliance = a => {
    if (!a || typeof a !== 'object' || !str(a.name)) return null;
    const source = ['measured', 'estimated', 'unavailable'].includes(a.source) ? a.source : 'estimated';
    return { id: str(a.id, 80), name: str(a.name), category: str(a.category, 30), source,
      enabled: a.enabled === true, ratedWattage: bounded(a.ratedWattage, 0, 500000),
      typicalHoursPerDay: bounded(a.typicalHoursPerDay, 0, 24),
      todayKwh: bounded(a.todayKwh, 0, 100000), yesterdayKwh: bounded(a.yesterdayKwh, 0, 100000),
      last7Kwh: bounded(a.last7Kwh, 0, 100000), previous7Kwh: bounded(a.previous7Kwh, 0, 100000),
      last30Kwh: bounded(a.last30Kwh, 0, 100000), night7Kwh: bounded(a.night7Kwh, 0, 100000) };
  };
  const current = raw.current && typeof raw.current === 'object' ? {
    timestamp: str(raw.current.timestamp, 36), power: bounded(raw.current.power, 0, 500000),
    voltage: bounded(raw.current.voltage, 0, 1000), current: bounded(raw.current.current, 0, 5000),
    powerFactor: bounded(raw.current.powerFactor, 0, 1),
    energyKwh: bounded(raw.current.energyKwh, 0, 100000),
    source: ['measured','estimated','unavailable'].includes(raw.current.source) ? raw.current.source : 'estimated',
  } : null;
  const bills = arr(raw.bills, 12, b => b && date(b.periodStart) && date(b.periodEnd) ? {
    periodStart: b.periodStart, periodEnd: b.periodEnd,
    units: bounded(b.units, 0, 100000), total: bounded(b.total),
    energyCharges: bounded(b.energyCharges), fixedCharges: bounded(b.fixedCharges),
    taxes: bounded(b.taxes), otherAdjustments: bounded(b.otherAdjustments, -1000000), status: str(b.status, 10)
  } : null);
  const budgets = arr(raw.budgets, 30, b => b && bounded(b.amount, 0, 10000000) !== null ? {
    name: str(b.name), scope: str(b.scope, 15), category: str(b.category, 40), amount: b.amount,
  } : null);
  const alerts = arr(raw.alerts, 10, a => a && str(a.title) ? { title: str(a.title, 100), type: str(a.type, 25), severity: str(a.severity, 15), message: str(a.message, 180) } : null);
  const devices = arr(raw.devices, 20, d => d && str(d.name) ? { name: str(d.name), type: str(d.type, 40), status: str(d.status, 15) } : null);
  return { mode: 'demo', currentDate, comparison, daily, weekly, monthly, household, appliances: arr(raw.appliances, 50, appliance), current, bills, budgets, alerts, devices };
}

export const DATA_MODE = 'demo';
