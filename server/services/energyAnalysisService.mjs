// Deterministic calculations only. Qwen receives precomputed facts, never raw readings to calculate.
const finite = n => typeof n === 'number' && Number.isFinite(n);
const sum = list => list.reduce((s, x) => s + x, 0);
const round = n => Number(n.toFixed(2));
const fmt = n => round(n).toFixed(2);
const money = (n, h) => `${h.tariffCurrency === 'INR' ? '₹' : h.tariffCurrency + ' '}${fmt(n)}`;
export const wattsToKwh = (watts, hours) => (watts * hours) / 1000;
export function percentageChange(current, baseline) {
  if (!finite(current) || !finite(baseline) || baseline === 0) return null;
  return ((current - baseline) / baseline) * 100;
}
export function tariffCost(units, household) {
  if (!finite(units) || units < 0) return null;
  const tiers = [...(household.tariffTiers ?? [])].sort((a,b) => a.upToUnits - b.upToUnits);
  if (tiers.length) {
    let prev = 0, total = 0;
    for (const t of tiers) {
      const inTier = Math.max(0, Math.min(units, t.upToUnits) - prev);
      total += inTier * t.rate;
      prev = t.upToUnits;
      if (units <= prev) return total;
    }
    if (finite(household.tariffRate)) return total + (units - prev) * household.tariffRate;
    return null;
  }
  return finite(household.tariffRate) ? units * household.tariffRate : null;
}

export function analyzeEnergy(snapshot, message, history = []) {
  const sections = [];
  const allow = new Set([0, 1, 7, 24, 30, 100, 1000]);
  const fact = text => { sections.push(text); for (const m of text.matchAll(/-?\d+(?:\.\d+)?/g)) allow.add(Number(m[0])); };
  const h = snapshot.household;
  fact(`Dataset: simulated browser data, not independently verified, not connected to real ESP32 sensors. Units: kWh, W, and ${h.tariffCurrency}.`);
  if (finite(h.tariffRate)) fact(`Configured flat electricity rate: ${money(h.tariffRate,h)} per kWh; tiered tariffs are applied when configured. Estimates exclude fixed charges and taxes unless explicitly itemized.`);
  if (finite(h.monthlyBudget)) fact(`Configured household monthly budget: ${money(h.monthlyBudget,h)}.`);
  const daily = snapshot.daily;
  const completeDaily = daily.filter(d=>!snapshot.currentDate || d.date < snapshot.currentDate);
  if (daily.length) {
    const latest = daily.at(-1), prev = daily.at(-2);
    fact(`Most recent modeled date ${latest.date}: ${fmt(latest.kwh)} kWh ${latest.date === snapshot.currentDate ? 'accumulated up to the current time (incomplete day)' : 'over the completed day'}.`);
    if (prev) fact(`Previous modeled date ${prev.date}: ${fmt(prev.kwh)} kWh.`);
    if (!snapshot.currentDate && prev) {
      const pct = percentageChange(latest.kwh, prev.kwh);
      if (pct !== null) fact(`Most recent completed day vs previous completed day: ${fmt(pct)}% change.`);
    }
    if (snapshot.comparison && snapshot.comparison.changePct !== null) {
      const c = snapshot.comparison;
      fact(`Comparable elapsed-hours baseline: today ${fmt(c.todayKwh)} kWh vs the mean of ${c.previousDays} previous completed days at the same elapsed time (${fmt(c.baselineKwh)} kWh), change ${fmt(c.changePct)}%.`);
      if (c.rolling7Kwh !== null) fact(`Rolling 7-day same-hour historical mean: ${fmt(c.rolling7Kwh)} kWh.`);
      if (c.rolling30Kwh !== null) fact(`Rolling 30-day same-hour historical mean: ${fmt(c.rolling30Kwh)} kWh.`);
      if (c.weekChangePct !== null && finite(c.weekToDateKwh) && finite(c.weekBaselineKwh))
        fact(`Week-to-date equivalent-time comparison: ${fmt(c.weekToDateKwh)} kWh vs same elapsed weekday-and-hour portion of ${c.previousWeeks} earlier calendar weeks, mean ${fmt(c.weekBaselineKwh)} kWh; change ${fmt(c.weekChangePct)}%.`);
      if (c.monthChangePct !== null && finite(c.monthToDateKwh) && finite(c.monthBaselineKwh))
        fact(`Month-to-date equivalent-time comparison: ${fmt(c.monthToDateKwh)} kWh vs same elapsed day-of-month-and-hour portion of ${c.previousMonths} earlier calendar months, mean ${fmt(c.monthBaselineKwh)} kWh; change ${fmt(c.monthChangePct)}%.`);
    } else fact('There is not enough comparable historical data for a same-time day-over-day percentage comparison.');
    const rolling = (n, offset = 0) => completeDaily.slice(Math.max(0, completeDaily.length - n - offset), completeDaily.length - offset);
    for (const n of [7, 30]) {
      const slice = rolling(n);
      if (slice.length === n) {
        const total = sum(slice.map(d => d.kwh));
        fact(`Rolling last ${n} modeled days (${slice[0].date} to ${slice.at(-1).date}): ${fmt(total)} kWh; average ${fmt(total/n)} kWh per day.`);
        if (n === 30) {
          const price = tariffCost(total,h);
          if (price !== null) fact(`Estimated last 30-day energy charge: ${money(price,h)} (excludes non-energy bill charges).`);
          if (price !== null && h.monthlyBudget > 0) fact(`30-day energy charge / household monthly budget: ${fmt(price / h.monthlyBudget * 100)}%; this is not a full bill forecast.`);
        }
      }
    }
    if (completeDaily.length >= 14) {
      const recent = sum(rolling(7).map(d=>d.kwh)), previous = sum(rolling(7,7).map(d=>d.kwh));
      const pct = percentageChange(recent,previous);
      fact(`Rolling most recent 7 days: ${fmt(recent)} kWh; preceding 7 days: ${fmt(previous)} kWh; change: ${pct === null ? 'undefined (zero baseline)' : fmt(pct)+'%'}; not calendar weeks.`);
      const projectedUnits = recent / 7 * 30;
      const projectedCost = tariffCost(projectedUnits, h);
      fact(`If the most recent 7-day usage rate continues for a future 30-day period, forecast energy use is ${fmt(projectedUnits)} kWh, estimated energy-only cost ${projectedCost === null ? 'unavailable' : money(projectedCost,h)}. This is a constant-rate extrapolation, not a trained ML prediction or guaranteed bill.`);
      const newAvg = recent/7, oldAvg = previous/7;
      if (pct !== null && Math.abs(pct) >= 20) fact(`Rule-based unusual-use flag: latest 7-day mean (${fmt(newAvg)} kWh/day) differs by at least 20% from prior 7-day mean (${fmt(oldAvg)} kWh/day). This does not diagnose a fault.`);
      else fact(`No 20% week-on-week whole-house irregularity is flagged by this simple comparison rule.`);
    }
  } else fact('Historical daily readings unavailable; do not state a day, week or month usage value.');

  if (snapshot.weekly.length) fact(`EcoPulse calendar-week totals (Monday to Sunday, newest week incomplete): ${snapshot.weekly.map(p=>`${p.label}: ${fmt(p.kwh)} kWh`).join('; ')}.`);
  if (snapshot.monthly.length) fact(`EcoPulse calendar-month totals (current month incomplete): ${snapshot.monthly.map(p=>`${p.label}: ${fmt(p.kwh)} kWh`).join('; ')}.`);

  if (snapshot.appliances.length) {
    const detail = snapshot.appliances.map(a => {
      const cost = finite(a.last30Kwh) ? tariffCost(a.last30Kwh,h) : null;
      const weeklyChange = percentageChange(a.last7Kwh, a.previous7Kwh);
      return { ...a, monthlyCost: cost, weeklyChange };
    });
    detail.sort((a,b) => (b.last30Kwh ?? -1) - (a.last30Kwh ?? -1));
    for (const a of detail) fact(`Appliance ${a.name}: most recent 30 modeled days ${finite(a.last30Kwh) ? fmt(a.last30Kwh)+' kWh' : 'unavailable'}; modeled daily today ${finite(a.todayKwh) ? fmt(a.todayKwh)+' kWh' : 'unavailable'}; 30-day energy cost ${a.monthlyCost === null ? 'unavailable' : money(a.monthlyCost,h)}; most recent 7 completed days ${finite(a.last7Kwh) ? fmt(a.last7Kwh)+' kWh' : 'unavailable'} vs prior 7 days ${finite(a.previous7Kwh) ? fmt(a.previous7Kwh)+' kWh' : 'unavailable'} (${a.weeklyChange === null ? 'no valid percent comparison' : fmt(a.weeklyChange)+'% change'}); night-time 7-day load ${finite(a.night7Kwh) ? fmt(a.night7Kwh)+' kWh' : 'unavailable'}; rated ${a.ratedWattage ?? 'unknown'} W; configured use ${a.typicalHoursPerDay ?? 'unknown'} hr/day; ${a.enabled ? 'enabled' : 'disabled'}; in-site source label ${a.source}, but all present data is simulated.`);
    if (detail[0] && finite(detail[0].last30Kwh)) fact(`Highest modeled 30-day appliance is ${detail[0].name} with ${fmt(detail[0].last30Kwh)} kWh; highest means within available appliance records, not a meter-confirmed result.`);
    const weeklyAlerts = detail.filter(a=>a.weeklyChange !== null && a.weeklyChange > 20);
    if (weeklyAlerts.length) fact(`Appliance irregularity candidates from simple 7-day vs preceding 7-day rule (>20% increase): ${weeklyAlerts.map(a=>`${a.name}: +${fmt(a.weeklyChange)}%`).join('; ')}. These are not confirmed faults.`);

    // Optional what-if scenario supplied by user. Savings are estimates based on rated power and running time.
    const q = message.toLowerCase();
    const selected = detail.find(a=>a.name.toLowerCase().includes('air conditioner') && /\bac\b|air conditioner/.test(q))
      ?? detail.find(a=>q.includes(a.name.toLowerCase()))
      ?? detail.find(a=>/fridge|refrigerator/.test(q) && /fridge|refrigerator/.test(a.name.toLowerCase()));
    if (selected) {
      const duration = q.match(/(?:by|cut|reduce|reducing|decrease|decreasing|save)\s*(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\s*(?:per day|each day|daily)?/);
      const reductionPct = q.match(/(?:by|cut|reduce|reducing|decrease)\s*(\d+(?:\.\d+)?)\s*%/);
      if (duration && finite(selected.ratedWattage) && finite(selected.typicalHoursPerDay)) {
        const hours = Number(duration[1]);
        if (hours > 0 && hours <= selected.typicalHoursPerDay && hours <= 24) {
          const units = wattsToKwh(selected.ratedWattage,hours) * 30;
          const savings = tariffCost(units,h);
          fact(`Hypothetical scenario: reducing ${selected.name} by ${fmt(hours)} hours/day at configured rated power ${fmt(selected.ratedWattage)} W over 30 days would avoid approximately ${fmt(units)} kWh; energy-charge saving ${savings === null ? 'not available' : money(savings,h)} at the configured tariff. This assumes full rated power throughout the removed run time, not guaranteed savings.`);
        } else fact(`Requested hourly reduction exceeds the recorded typical daily operating hours. No valid saving can be calculated.`);
      } else if (reductionPct && finite(selected.last30Kwh)) {
        const pct = Number(reductionPct[1]);
        if (pct > 0 && pct <= 100) {
          const units = selected.last30Kwh*pct/100;
          const savings = tariffCost(units,h);
          fact(`Hypothetical scenario: reducing ${selected.name}'s modeled 30-day consumption by ${fmt(pct)}% would avoid ${fmt(units)} kWh, with energy-charge saving ${savings === null ? 'unavailable' : money(savings,h)} under the configured tariff approximation. Not guaranteed.`);
        }
      }
    }
  } else fact('Per-appliance consumption records not supplied.');

  if (snapshot.current) {
    const c = snapshot.current;
    fact(`Current simulated sensor snapshot at ${c.timestamp}: instantaneous power ${finite(c.power) ? fmt(c.power)+' W' : 'unknown'}, voltage ${finite(c.voltage) ? fmt(c.voltage)+' V' : 'unknown'}, current ${finite(c.current) ? fmt(c.current)+' A' : 'unknown'}, power factor ${finite(c.powerFactor) ? fmt(c.powerFactor) : 'unknown'}. Source: ${c.source}. The energy field is modeled cumulative consumption so far today, not a completed-day total.`);
  }
  if (snapshot.bills.length > 1) {
    const [latest,previous] = [...snapshot.bills].sort((a,b)=>b.periodEnd.localeCompare(a.periodEnd));
    if (finite(latest.total) && finite(previous.total)) {
      const diff=latest.total-previous.total;
      const pct=percentageChange(latest.total,previous.total);
      fact(`Stored bill comparison for ${latest.periodEnd} versus ${previous.periodEnd}: total changed by ${money(diff,h)} (${pct === null ? 'no valid percentage' : fmt(pct)+'%'}). Historical sample bills, not current live bills.`);
    }
  }
  for (const b of snapshot.bills) fact(`Stored demo bill ${b.periodStart} through ${b.periodEnd}: ${finite(b.units) ? fmt(b.units)+' kWh' : 'units unknown'}, total ${finite(b.total) ? money(b.total,h) : 'unknown'}; energy charges ${finite(b.energyCharges) ? money(b.energyCharges,h) : 'unknown'}, fixed charges ${finite(b.fixedCharges) ? money(b.fixedCharges,h) : 'unknown'}, taxes ${finite(b.taxes) ? money(b.taxes,h) : 'unknown'}, other adjustments ${finite(b.otherAdjustments) ? money(b.otherAdjustments,h) : 'unknown'}; status ${b.status}. Historical bill, not necessarily current.`);
  for (const b of snapshot.budgets) fact(`${b.scope} budget (${b.name}): ${money(b.amount,h)} for one month.`);
  for (const a of snapshot.alerts) fact(`Demo alert: ${a.title} (${a.severity}): ${a.message}. A detector flag, not confirmed equipment failure.`);
  for (const d of snapshot.devices) fact(`Device listing: ${d.name}, ${d.type}, status ${d.status}. Demo device metadata, not authenticated physical connectivity.`);
  if (sections.length > 80) sections.length = 80;
  return { facts: sections, allowedNumbers: allow };
}
