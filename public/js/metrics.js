// Null ist ein fehlender Messwert, 0 ein beobachteter Wert.
export function platformSeries(accounts, metric, length) {
  const groups = new Map();
  for (const { platform, series } of accounts) {
    if (!groups.has(platform)) groups.set(platform, Array(length).fill(null));
    const values = groups.get(platform);
    const samples = series[metric];
    // Jedes Konto startet bei seinem eigenen Ausgangswert, auch bei späterer Verbindung.
    const baseline = metric === 'followers' ? samples.find(v => v != null) : 0;
    samples.forEach((v, i) => {
      if (v != null) values[i] = (values[i] ?? 0) + v - baseline;
    });
  }
  return groups;
}

export function visibleRange(labels, series) {
  const measured = (_, i) => series.some(s => s.values[i] != null);
  const start = labels.findIndex(measured);
  if (start < 0) return { labels: [], series: [] };
  const end = labels.findLastIndex(measured) + 1;
  return {
    labels: labels.slice(start, end),
    series: series.map(s => ({ ...s, values: s.values.slice(start, end) })),
  };
}
