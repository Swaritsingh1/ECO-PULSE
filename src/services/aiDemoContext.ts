import { energyService } from './MockEnergyService';
import type { ChatMessage } from '../lib/models';
import { addDays, isoDate } from '../lib/energy';

/** Browser-only demo snapshot. Never treat this as authenticated or as hardware readings. */
export async function buildAiDemoSnapshot(question: string, history: ChatMessage[]) {
  const recent = history.filter(m => m.role === 'user').slice(-2).map(m => m.text).join(' ');
  const q = `${recent} ${question}`.toLowerCase();
  const about = (regex: RegExp) => regex.test(q);
  const wantDaily = about(/usage|consum|energy|electric|power|today|yesterday|day|week|month|trend|pattern|higher|low|compare|average|report|insight|savings?|reduce|budget|bill|cost|predict|forecast|anomal|unusual|irregular|night|appliance|how much|it\b/);
  const wantAppliances = about(/appliance|fridge|refrigerator|ac\b|air conditioner|fan|geyser|heater|tv\b|light|washer|washing|pump|pc\b|computer|standby|phantom|night|which|highest|most|cost|saving|reduce|bill|usage|consum|it\b|insight|behaviou?r/);
  const wantCurrent = about(/current|right now|live|power|volt|amp|watt|sensor|electric|reading|device|monitor/);
  const wantBills = about(/bills?|charge|tax|price|tariff|cost|month|money|higher/);
  const wantBudgets = about(/budget|limit|spent|cost|bill/);
  const wantAlerts = about(/anomal|abnormal|irregular|alert|warning|higher|increase|phantom|behaviou?r|fault/);
  const wantDevices = about(/device|sensor|esp32|connected|hardware|live|reading/);

  const household = await energyService.getHousehold();
  const data: {
    mode: 'demo'; currentDate: string; comparison?: object; household: object; daily?: unknown[]; weekly?: unknown[]; monthly?: unknown[]; appliances?: unknown[];
    current?: object; bills?: unknown[]; budgets?: unknown[]; alerts?: unknown[]; devices?: unknown[];
  } = {
    mode: 'demo',
    currentDate: isoDate(new Date()),
    household: {
      tariffRate: household.tariffRate, tariffCurrency: household.tariffCurrency,
      tariffTiers: household.tariffTiers, monthlyBudget: household.monthlyBudget,
      billingCycleStartDay: household.billingCycleStartDay,
    },
  };

  if (wantDaily || wantAppliances) {
    const [daily, weekly, monthly] = await Promise.all([
      energyService.getDailyTotals(61), energyService.getWeeklyTotals(4), energyService.getMonthlyTotals(3),
    ]);
    data.daily = daily;
    data.comparison = await energyService.getHistoricalComparison();
    data.weekly = weekly;
    data.monthly = monthly;
  }
  if (wantAppliances) {
    const appliances = await energyService.getAppliances();
    const dates = Array.from({length:30}, (_,i) => isoDate(addDays(new Date(), i-29)));
    const hourly = await Promise.all(dates.map(d => energyService.getHourlyByAppliance(d)));
    const total = (id: string, from: number, to: number) => hourly.slice(from,to)
      .reduce((s,row) => s + (row[id] ?? []).reduce((v,n) => v+n, 0),0);
    data.appliances = appliances.map(a=>({
      id:a.id, name:a.name, category:a.category, enabled:a.enabled, source:a.source,
      ratedWattage:a.ratedWattage, typicalHoursPerDay:a.typicalHoursPerDay,
      todayKwh:total(a.id,29,30), yesterdayKwh:total(a.id,28,29),
      last7Kwh:total(a.id,22,29), previous7Kwh:total(a.id,15,22),
      last30Kwh:total(a.id,0,30),
      night7Kwh:hourly.slice(23).reduce((s,row)=>s+[0,1,2,3,4,23].reduce((v,h)=>v+(row[a.id]?.[h]??0),0),0),
    }));
    // Today's readings contain only elapsed hours, and weekly comparisons use completed days.
  }
  if (wantCurrent) {
    const reading = await energyService.getCurrentReadings();
    data.current = {
      timestamp:reading.timestamp, power:reading.power, voltage:reading.voltage,
      current:reading.current, powerFactor:reading.powerFactor,
      energyKwh:reading.energyKwh, source:reading.source,
    };
  }
  if (wantBills) data.bills = (await energyService.getBills()).slice(0,5).map(b=>({
    periodStart:b.periodStart,periodEnd:b.periodEnd,units:b.units,total:b.total,
    energyCharges:b.energyCharges,fixedCharges:b.fixedCharges,taxes:b.taxes,
    otherAdjustments:b.otherAdjustments,status:b.status,
  }));
  if (wantBudgets) data.budgets = (await energyService.getBudgets()).slice(0,15).map(b=>({
    name:b.name,scope:b.scope,category:b.category,amount:b.amount,
  }));
  if (wantAlerts) data.alerts = (await energyService.getAlerts()).slice(0,6).map(a=>({
    title:a.title,message:a.message,type:a.type,severity:a.severity,
  }));
  if (wantDevices) data.devices = (await energyService.getDevices()).slice(0,15).map(d=>({
    name:d.name,type:d.type,status:d.status,
  }));
  return data;
}
