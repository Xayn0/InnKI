export function isPercentUnit(unit?: string): boolean {
  const normalized = unit?.trim().toLowerCase();
  return (
    normalized === '%' ||
    normalized === 'percent' ||
    normalized === 'percentage' ||
    normalized === 'pct'
  );
}

export function formatChartUnitValue(value: number, unit?: string): string {
  const rounded = Number.isInteger(value) ? value : Math.round(value * 10) / 10;
  const formatted = String(rounded);
  const rawUnit = unit?.trim();
  if (!rawUnit) return formatted;

  const normalized = rawUnit.toLowerCase();
  if (isPercentUnit(rawUnit)) {
    return `${formatted}%`;
  }
  if (normalized === 'count' || normalized === 'session' || normalized === 'sessions') {
    return `${formatted} ${rounded === 1 ? 'session' : 'sessions'}`;
  }
  if (
    normalized === 'min' ||
    normalized === 'mins' ||
    normalized === 'minute' ||
    normalized === 'minutes'
  ) {
    return `${formatted} min`;
  }
  if (
    normalized === 'h' ||
    normalized === 'hr' ||
    normalized === 'hrs' ||
    normalized === 'hour' ||
    normalized === 'hours'
  ) {
    return `${formatted} h`;
  }
  if (normalized === 'day' || normalized === 'days') {
    return `${formatted} ${rounded === 1 ? 'day' : 'days'}`;
  }
  return `${formatted} ${rawUnit}`;
}
