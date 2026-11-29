import { useEffect, useMemo, useState } from 'react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { CalendarClock, Gauge, Wallet, CircleDollarSign, Info } from 'lucide-react';
import { PageHeader, SectionCard, StatCard } from '../components/shared';
import { DemoBadge } from '../components/common';
import { energyService } from '../services/MockEnergyService';
import { useData } from '../context/DataContext';
import { formatINR, formatKwh, estimatedBillTotal, estimatedEnergyCharge, addDays, isoDate } from '../lib/energy';
import { cn } from '../lib/utils';

export default function BillPrediction() {
  const { household } = useData();
  const [assumptionPct, setAssumptionPct] = useState(0);
  const snap = energyService.computeSnapshot();
  const rate = household.tariffRate;
  const budget = household.monthlyBudget;
  const now = new Date();
  const elapsedDays = Math.max(.01, snap.daysElapsed - 1 + (now.getHours()*3600 + now.getMinutes()*60 + now.getSeconds())/86400);

  // Transparent run-rate: daily average so far × days in cycle, with a user-adjustable assumption.
  const projectedUnits = Math.round(
    (snap.monthKwh / elapsedDays) * snap.daysInCycle * (1 + assumptionPct / 100),
  );
  const projectedBill = Math.round(estimatedBillTotal(projectedUnits, household));
  const runRateUnits = energyService.projectBillForHousehold().projectedUnits;
  const status = projectedBill > budget ? 'over' : projectedBill > budget * 0.8 ? 'near' : 'ontrack';

  const [dailyReadings, setDailyReadings] = useState<Record<string, number>>({});
  useEffect(() => {
    let active = true;
    energyService.getDailyTotals(snap.daysElapsed).then(days => {
      if (active) setDailyReadings(Object.fromEntries(days.map(d => [d.date, d.kwh])));
    });
    return () => { active = false; };
  }, [snap.daysElapsed, snap.monthKwh]);

  const chartData = useMemo(() => {
    const start = new Date(now.getFullYear(), now.getMonth(), household.billingCycleStartDay);
    if (now < start) start.setMonth(start.getMonth() - 1);
    const rows: { label: string; actual: number | null; projected: number | null }[] = [];
    let cumulative = 0;
    for (let d = 1; d <= snap.daysInCycle; d++) {
      const date = isoDate(addDays(start, d-1));
      const recorded = dailyReadings[date];
      if (d <= snap.daysElapsed && recorded !== undefined) cumulative += recorded;
      rows.push({
        label: `Day ${d}`,
        actual: d <= snap.daysElapsed && recorded !== undefined ? cumulative : null,
        projected: d >= snap.daysElapsed ? snap.monthKwh + (projectedUnits - snap.monthKwh) * ((d - snap.daysElapsed) / Math.max(1, snap.daysInCycle - snap.daysElapsed)) : null,
      });
    }
    return rows;
  }, [snap.daysElapsed, snap.daysInCycle, snap.monthKwh, projectedUnits, dailyReadings, household.billingCycleStartDay]);

  const STATUS_STYLES = {
    ontrack: { label: 'On track', cls: 'border-forest-300 bg-forest-50 text-forest-900', tone: 'good' as const },
    near: { label: 'Approaching budget', cls: 'border-amber2-300 bg-amber2-50 text-amber2-900', tone: 'warn' as const },
    over: { label: 'Likely to exceed budget', cls: 'border-red-300 bg-red-50 text-red-900', tone: 'bad' as const },
  }[status];

  return (
    <div>
      <PageHeader
        title="Bill Prediction"
        description="A transparent run-rate estimate: your average daily units so far, projected to the end of this billing cycle. Not a machine-learning forecast."
        right={<DemoBadge />}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Units so far" value={`${snap.monthKwh.toFixed(0)} kWh`} sub={`Day ${snap.daysElapsed} of cycle`} icon={<Gauge className="h-4 w-4" />} />
        <StatCard label="Estimated cost so far" value={formatINR(estimatedEnergyCharge(snap.monthKwh, household))} sub={household.tariffTiers?.length ? 'Tier-based energy charge only' : `at ${formatINR(rate)}/unit`} icon={<CircleDollarSign className="h-4 w-4" />} />
        <StatCard label="Days elapsed" value={String(snap.daysElapsed)} sub={`Billing starts day ${household.billingCycleStartDay}`} icon={<CalendarClock className="h-4 w-4" />} />
        <StatCard label="Days remaining" value={String(snap.daysRemaining)} sub={`of ${snap.daysInCycle} total`} />
        <StatCard label="Projected units" value={formatKwh(projectedUnits)} sub={assumptionPct === 0 ? 'Plain run rate' : `With ${assumptionPct > 0 ? '+' : ''}${assumptionPct}% assumption`} />
        <StatCard label="Projected bill" value={formatINR(projectedBill)} sub={`Budget ${formatINR(budget)}`} tone={STATUS_STYLES.tone} icon={<Wallet className="h-4 w-4" />} />
      </div>

      <div className={cn('mt-4 rounded-lg border p-4', STATUS_STYLES.cls)}>
        <p className="text-sm font-bold">{STATUS_STYLES.label}</p>
        <p className="mt-0.5 text-[13px]">
          Projected bill {formatINR(projectedBill)} vs budget {formatINR(budget)} —{' '}
          {projectedBill <= budget
            ? `${formatINR(budget - projectedBill)} under budget if habits stay the same.`
            : `${formatINR(projectedBill - budget)} over budget. Reducing consumption in the remaining days may help bring you back on track.`}
        </p>
      </div>

      <SectionCard
        className="mt-5"
        title="Projection assumption"
        description="Adjust if you expect usage to change (guests arriving, a vacation, summer setting in)"
      >
        <div className="flex flex-wrap items-center gap-4">
          <input
            type="range"
            min={-40}
            max={40}
            step={5}
            value={assumptionPct}
            onChange={(e) => setAssumptionPct(Number(e.target.value))}
            className="h-2 flex-1 min-w-48 accent-[#2f6f4e]"
          />
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold tabular-nums">
              {assumptionPct > 0 ? '+' : ''}
              {assumptionPct}%
            </span>
            <span className="text-xs text-muted-foreground">vs plain run rate ({formatKwh(runRateUnits)})</span>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {[
            { label: 'Vacation (-20%)', v: -20 },
            { label: 'Normal (0%)', v: 0 },
            { label: 'Guests (+15%)', v: 15 },
            { label: 'Heatwave (+30%)', v: 30 },
          ].map((p) => (
            <button
              key={p.v}
              onClick={() => setAssumptionPct(p.v)}
              className={cn(
                'rounded-full border px-3 py-1 font-semibold transition-colors',
                assumptionPct === p.v ? 'border-forest-700 bg-forest-700 text-white' : 'text-muted-foreground hover:text-forest-800',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      </SectionCard>

      <SectionCard className="mt-5" title="Actual vs projected consumption" description="Cumulative units across this billing cycle">
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(145 14% 88%)" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} interval={4} />
              <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} unit=" kWh" width={56} />
              <Tooltip
                formatter={(v: number, name: string) => [
                  `${v.toFixed(0)} kWh`,
                  name === 'actual' ? 'Actual (cumulative)' : 'Projected (cumulative)',
                ]}
                contentStyle={{ borderRadius: 8, fontSize: 12 }}
              />
              <Area type="monotone" dataKey="actual" stroke="#2f6f4e" strokeWidth={2} fill="#2f6f4e" fillOpacity={0.15} connectNulls={false} />
              <Area type="monotone" dataKey="projected" stroke="#95c7aa" strokeWidth={2} strokeDasharray="5 4" fill="#95c7aa" fillOpacity={0.08} connectNulls={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </SectionCard>

      <div className="mt-4 flex items-start gap-2.5 rounded-lg border bg-muted/50 p-4 text-[12px] leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-forest-600" />
        <p>
          This estimate assumes your remaining daily usage matches your average so far — a deliberately simple formula you can
          check by hand. A calibrated predictive model (weather, appliance-level patterns) can replace it later without changing
          this page's layout. The projection includes estimated ₹180 fixed charges and 7.5% tax on energy charges; actual utility charges may differ.
        </p>
      </div>
    </div>
  );
}
