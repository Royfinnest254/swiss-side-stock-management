const iso = date => date.toISOString().slice(0, 10);
const plus = (date, days) => {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return iso(value);
};
const weekStart = date => {
  const value = new Date(`${date}T12:00:00Z`);
  return plus(date, -((value.getUTCDay() + 6) % 7));
};

export function swapMenuWeeks(document, weekA, weekB) {
  const prefixA = `${weekA}|`;
  const prefixB = `${weekB}|`;
  const overrides = { ...(document.menuOverrides || {}) };
  const fromA = Object.entries(overrides).filter(([key]) => key.startsWith(prefixA));
  const fromB = Object.entries(overrides).filter(([key]) => key.startsWith(prefixB));
  for (const [key] of [...fromA, ...fromB]) delete overrides[key];
  for (const [key, value] of fromA) overrides[prefixB + key.slice(prefixA.length)] = structuredClone(value);
  for (const [key, value] of fromB) overrides[prefixA + key.slice(prefixB.length)] = structuredClone(value);
  return {
    ...document,
    menus: { ...document.menus, [weekA]: structuredClone(document.menus[weekB]), [weekB]: structuredClone(document.menus[weekA]) },
    menuOverrides: overrides,
  };
}

export function cloneMenuMonth(document, sourceMonth, targetMonth, label) {
  const sourceWeeks = Object.keys(document.menus || {}).filter(week =>
    (document.menuFolders?.[week] || document.menuDates?.[week]?.slice(0, 7) || 'not-set') === sourceMonth
  ).sort((a, b) => String(document.menuDates?.[a] || '').localeCompare(String(document.menuDates?.[b] || '')));
  if (!sourceWeeks.length) return { document, count: 0 };
  const [year, month] = targetMonth.split('-').map(Number);
  const firstDay = iso(new Date(Date.UTC(year, month - 1, 1)));
  const firstMonday = weekStart(firstDay);
  const menus = { ...document.menus };
  const menuDates = { ...(document.menuDates || {}) };
  const menuFolders = { ...(document.menuFolders || {}) };
  const menuOverrides = { ...(document.menuOverrides || {}) };
  sourceWeeks.forEach((source, index) => {
    let target = `${source} · ${label}`;
    let suffix = 2;
    while (menus[target]) target = `${source} · ${label} ${suffix++}`;
    menus[target] = structuredClone(document.menus[source]);
    menuDates[target] = plus(firstMonday, index * 7);
    menuFolders[target] = targetMonth;
    for (const [key, value] of Object.entries(document.menuOverrides || {})) {
      if (key.startsWith(`${source}|`)) menuOverrides[key.replace(`${source}|`, `${target}|`)] = structuredClone(value);
    }
  });
  return {
    count: sourceWeeks.length,
    document: { ...document, menus, menuDates, menuFolders, menuOverrides, months: { ...(document.months || {}), [targetMonth]: label } },
  };
}
