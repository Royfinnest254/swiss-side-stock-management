const departments = Object.freeze({
  Kitchen: 'kitchen_items',
  Shop: 'shop_items',
  Laundry: 'laundry_items',
  Spa: 'spa_items',
  Gym: 'gym_inventory',
  Supplies: 'supplies_items',
  'General Supplies': 'general_supplies',
});

function isDepartmentItemAllowed(department, sourceTable) {
  return Object.hasOwn(departments, department) && departments[department] === sourceTable;
}

function effectiveRecipe(document, { menu, meal, day, dishIndex, dishName }) {
  const overrideKey = [menu, meal, day, dishIndex].join('|');
  return document?.menuOverrides?.[overrideKey] || document?.recipes?.[dishName] || null;
}

module.exports = { departments, isDepartmentItemAllowed, effectiveRecipe };
