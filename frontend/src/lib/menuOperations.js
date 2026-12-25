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
const normalizedDish = value => String(value || '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');

export function removeMenuDish(document, menuName, meal, day, dishIndex) {
  const menu = document.menus?.[menuName];
  if (!menu?.[meal]?.[day] || !Number.isInteger(dishIndex)) return document;
  const dishes = [...menu[meal][day]];
  dishes.splice(dishIndex, 1);
  const prefix = `${menuName}|${meal}|${day}|`;
  const overrides = { ...(document.menuOverrides || {}) };
  const shifted = Object.entries(overrides).filter(([key]) => key.startsWith(prefix));
  for (const [key] of shifted) delete overrides[key];
  for (const [key, value] of shifted) {
    const oldIndex = Number(key.slice(prefix.length));
    if (oldIndex === dishIndex) continue;
    const newIndex = oldIndex > dishIndex ? oldIndex - 1 : oldIndex;
    overrides[`${prefix}${newIndex}`] = structuredClone(value);
  }
  return {
    ...document,
    menus: { ...document.menus, [menuName]: { ...menu, [meal]: menu[meal].map((dayDishes, index) => index === day ? dishes : dayDishes) } },
    menuOverrides: overrides,
  };
}

export function deleteDishEverywhere(document, dishName) {
  const target = normalizedDish(dishName);
  if (!target) return document;
  let next = document;
  for (const [menuName, menu] of Object.entries(document.menus || {})) {
    for (const meal of Object.keys(menu)) {
      for (let day = 0; day < (menu[meal] || []).length; day++) {
        const original = menu[meal][day] || [];
        for (let index = original.length - 1; index >= 0; index--) {
          if (normalizedDish(original[index]) === target) next = removeMenuDish(next, menuName, meal, day, index);
        }
      }
    }
  }
  const recipes = { ...(next.recipes || {}) };
  for (const key of Object.keys(recipes)) if (normalizedDish(key) === target) delete recipes[key];
  return { ...next, recipes };
}

export function deleteMenuWeek(document, menuName) {
  if (!document.menus?.[menuName]) return document;
  const menus = { ...document.menus };
  const menuDates = { ...(document.menuDates || {}) };
  const menuFolders = { ...(document.menuFolders || {}) };
  const menuOverrides = { ...(document.menuOverrides || {}) };
  delete menus[menuName];
  delete menuDates[menuName];
  delete menuFolders[menuName];
  for (const key of Object.keys(menuOverrides)) if (key.startsWith(`${menuName}|`)) delete menuOverrides[key];
  return { ...document, menus, menuDates, menuFolders, menuOverrides };
}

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
