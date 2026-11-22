// Feature routes verified against src/App.tsx, explanations adapted from src/pages/Guide.tsx.
const guide = [
  ['What is one electricity unit or kWh?', 'One electricity unit equals 1 kilowatt-hour (kWh). Energy in kWh is power in watts times hours, divided by 1000. Example: a 1000 W appliance running for one hour consumes 1 kWh.', 'unit kwh meter electricity basics'],
  ['What are watts?', 'Watts (W) measure instantaneous power, while kWh measures energy consumed over time. Appliance nameplate wattage gives an approximate power draw while operating.', 'watt power appliance'],
  ['What is voltage?', 'Voltage is the electrical potential difference. The Guide describes nominal Indian mains supply around 230 V. Significant repeated deviations are worth checking with a qualified electrician.', 'volt voltage fluctuation sensor'],
  ['What is current?', 'Current is the flow of electric charge, measured in amperes (A). For a simple resistive load, power in watts is voltage multiplied by current; with AC power factor, real power is voltage times current times power factor.', 'amperes amp current power'],
  ['What is power factor?', 'Power factor indicates how effectively apparent AC electrical power is converted into real power. It ranges from 0 to 1. EcoPulse shows it as an informational sensor quantity.', 'power factor current voltage'],
  ['Why does air conditioning consume a lot?', 'Air conditioners use compressors and fans over long periods. Setting a reasonable temperature, cleaning filters and reducing runtime can lower energy usage, but actual savings depend on appliance and usage.', 'ac cooling air conditioner save efficiency'],
  ['Why are fixed charges on a bill?', 'Fixed charges are billed for the electrical connection and infrastructure independently of kWh used. The EcoPulse bills screen stores separate energy charges, fixed charges, taxes and adjustments.', 'fixed charges bill tariff tax'],
  ['What are phantom loads?', 'Standby or phantom loads are devices drawing power while apparently switched off, such as set-top boxes and chargers. EcoPulse can flag possible night-time loads but cannot prove a fault from modeled data.', 'phantom standby hidden costs night'],
  ['Why might consumption rise in summer?', 'Cooling usage and operating hours may rise with temperature, increasing electricity demand. EcoPulse can compare historical appliance patterns, but a change alone does not prove the cause.', 'summer usage ac electricity'],
  ['Why can electricity bills rise?', 'Energy used, tariff tiers, fixed charges, taxes, seasonal changes and appliance habits can affect bills. Compare period totals and bill line items rather than assuming one cause.', 'higher bill more than usual pricing'],
  ['What do BEE star ratings mean?', 'BEE energy labels compare energy efficiency within an appliance category. More stars generally indicate better efficiency under the relevant rating scheme. EcoPulse has an ROI calculator for exploring replacements.', 'bee star rating efficient appliance roi'],
];
const project = [
  ['What technology stack does EcoPulse use?', 'The existing EcoPulse frontend uses React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui and React Router. Its electricity data is accessed through EnergyService and currently simulated by MockEnergyService. The local AI backend uses Node.js, Express, Ollama and Qwen3 4B.', 'project technology stack react typescript vite tailwind frontend backend code architecture development'],
  ['How does EcoPulse AI access information?', 'The Ask EcoPulse page collects a size-limited simulated data snapshot using the existing service layer, sends it to POST /api/ai/chat on the Express server, and receives a Qwen answer. Numeric household comparisons are calculated in application code, then interpreted by Qwen. The browser does not call Ollama directly.', 'chatbot assistant qwen ollama api workflow data source architecture backend integration'],
  ['Is EcoPulse connected to real electricity sensors?', 'No. This version uses mock readings and simulated appliances. ESP32, voltmeter, ammeter, real sensor ingestion, and MongoDB are ideas for future integration, not connected features. Accurate monitoring requires appropriate isolated metering hardware and safe installation.', 'esp32 iot hardware sensor real current voltmeter ammeter integration device wifi connection telemetry'],
  ['How can ESP32 readings be added in future?', 'A future implementation could measure voltage/current/power with appropriately isolated energy monitoring hardware, transmit authorized readings through ESP32 over a secured network to an authenticated Node.js ingestion API, store timestamped readings, and expose the data through an EnergyService implementation. This has not been built yet. Never connect ESP32 GPIO directly to mains voltage.', 'esp32 sensor hardware iot voltage current power wifi mqtt http api real time database ingestion safety'],
  ['Does EcoPulse need a machine-learning model?', 'The present project compares current usage with historical averages, percentage differences and simple threshold rules. These can be implemented deterministically without training an ML model. With enough real historical data, optional ML could later help with forecasting or anomaly detection, but should be evaluated against the simple baseline.', 'machine learning ml model train dataset historical baseline average anomaly detection prediction forecast accuracy'],
  ['Can EcoPulse run inside Bolt cloud preview with local Ollama?', 'Bolt cloud preview cannot reach the localhost Ollama instance running on a personal laptop. To test actual Qwen answers, run the React frontend, Express backend and Ollama locally, or set up and secure a separately hosted backend and model runtime.', 'bolt preview localhost deploy hosting local offline qwen ollama server connection issue'],
  ['How do I start EcoPulse AI locally?', 'In the main project folder run npm ci then npm run dev. In another terminal enter server, run npm install then npm start. Install Ollama, run ollama pull qwen3:4b, and ensure the Ollama service is running. The default backend port is 8787 and frontend requests /api/ai/chat.', 'install setup start run windows vscode npm vite qwen ollama local commands development'],
  ['How do I change EcoPulse interface?', 'EcoPulse is a React/TypeScript application. Pages live in src/pages, reusable UI in src/components, routing in src/App.tsx, and styling via Tailwind and global styles. You can adjust the existing page and styles rather than rebuild the site. Implementation details depend on the page being changed.', 'ui ux css design theme customize layout dashboard page style code frontend debug'],
];
const features = [
  ['/', 'Overview', 'Summary dashboard for demo power, consumption, energy score and monthly estimates.'],
  ['/live','Live Monitor','Simulated power and electrical readings, not confirmed live ESP32 data.'],
  ['/appliances','Appliances','List and configure appliance models, usage sources and wattage.'],
  ['/rooms','Rooms','Organize appliances by room.'],
  ['/insights','Insights','Overview of rule-based energy findings.'],
  ['/insights/heatmap','Heatmap','View daily and hourly consumption patterns.'],
  ['/insights/night','Night Owl','Examine night-time usage patterns.'],
  ['/insights/phantom','Phantom','Explore possible standby or phantom loads.'],
  ['/insights/behaviour','Behaviour','Compare appliance usage changes over recent days.'],
  ['/insights/hidden-costs','Hidden Costs','Review smaller or overlooked sources of modeled energy costs.'],
  ['/insights/environment','Environment Monitor','Environmental monitoring area; temperature requires suitable sensor data.'],
  ['/insights/energy-saver','Energy Saver','Review energy saving tips and recommendations.'],
  ['/budgets','Budgets','Set household or appliance-category spending limits.'],
  ['/bills','Bills','Inspect manually stored demo electricity bills and charges.'],
  ['/bills/prediction','Bill Prediction','View modeled billing projections and assumptions.'],
  ['/what-if','What If','Explore modeled changes to appliance operation.'],
  ['/roi','ROI Calculator','Explore modeled payback for replacing appliances.'],
  ['/guide','Electricity Guide','Read explanations of electricity terminology and use the quick unit calculator.'],
  ['/community','Community','See energy challenge and community-oriented demo features.'],
  ['/ask','Ask EcoPulse','Ask energy questions using the local Qwen AI backend when running.'],
  ['/devices','Devices','Manage device records; current devices are simulated.'],
  ['/reports','Reports','Review usage reports from the demo data.'],
  ['/settings','Settings','Configure household tariff and related demo preferences.'],
];
const stop = new Set(['how','what','is','the','my','a','are','do','does','to','this','for','of','in','on','and','can','i','your','why','about','me','with','eco','pulse','ecopulse','electricity','energy','show','page','where','find','using','project']);
function words(s) { return new Set((s.toLowerCase().match(/[a-z]+/g)??[]).filter(x=>(x.length>2 || x==='ml' || x==='ai') && !stop.has(x))); }
export function findKnowledge(query, count=4) {
  if (/\b(features?|what\s+(?:can|does)\s+(?:eco\s*pulse|the\s+app)|how\s+to\s+use|navigate|website\s+do)\b/i.test(query)) {
    return [{title:'EcoPulse website feature map',body:features.map(([path,title])=>`${title}: ${path}`).join('; ') }];
  }
  const q = words(query);
  const docs = [
    ...guide.map(([title,body,tags])=>({title,body,tags})),
    ...project.map(([title,body,tags])=>({title,body,tags})),
    ...features.map(([path,title,body])=>({title:`${title} (${path})`,body,tags:title.toLowerCase()+' '+path.replaceAll('/',' ')}))
  ];
  return docs.map(doc => ({ ...doc, score: [...q].reduce((score, term) => {
    const matches = words(doc.title+' '+doc.tags+' '+doc.body);
    return score + (matches.has(term) ? 2 : 0) + (words(doc.title).has(term) ? 2 : 0);
  }, 0) })).filter(d=>d.score>0).sort((a,b)=>b.score-a.score).slice(0,count).map(({title,body})=>({title,body}));
}
