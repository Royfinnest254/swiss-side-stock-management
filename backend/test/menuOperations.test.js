const test = require('node:test');
const assert = require('node:assert/strict');

test('swapping weeks carries day-specific recipe edits with menu contents', async () => {
  const { swapMenuWeeks } = await import('../../frontend/src/lib/menuOperations.js');
  const document = {
    menus: { A: { Breakfast: ['a'] }, B: { Breakfast: ['b'] } },
    menuOverrides: { 'A|Breakfast|0|0': { lines: [{ item: 1 }] }, 'B|Dinner|2|0': { lines: [{ item: 2 }] } },
  };
  const swapped = swapMenuWeeks(document, 'A', 'B');
  assert.deepEqual(swapped.menus.A, document.menus.B);
  assert.deepEqual(swapped.menus.B, document.menus.A);
  assert.deepEqual(swapped.menuOverrides['B|Breakfast|0|0'], document.menuOverrides['A|Breakfast|0|0']);
  assert.deepEqual(swapped.menuOverrides['A|Dinner|2|0'], document.menuOverrides['B|Dinner|2|0']);
});

test('month cloning copies saved weeks and their overrides without changing the source', async () => {
  const { cloneMenuMonth } = await import('../../frontend/src/lib/menuOperations.js');
  const document = {
    menus: { 'June week': { Breakfast: ['eggs'] } },
    menuDates: { 'June week': '2026-06-01' },
    menuFolders: { 'June week': '2026-06' },
    menuOverrides: { 'June week|Breakfast|0|0': { lines: [{ item: 4 }] } },
  };
  const result = cloneMenuMonth(document, '2026-06', '2026-07', 'July 2026');
  assert.equal(result.count, 1);
  const target = 'June week · July 2026';
  assert.deepEqual(result.document.menus[target], document.menus['June week']);
  assert.equal(result.document.menuFolders[target], '2026-07');
  assert.deepEqual(result.document.menuOverrides[`${target}|Breakfast|0|0`], document.menuOverrides['June week|Breakfast|0|0']);
  assert.equal(document.menuFolders['June week'], '2026-06');
});

test('removing one dish removes its day override and shifts later recipe overrides', async () => {
  const { removeMenuDish } = await import('../../frontend/src/lib/menuOperations.js');
  const document = {
    menus: { Week: { Breakfast: [['Porridge', 'Eggs', 'Fruit']] } },
    menuOverrides: {
      'Week|Breakfast|0|0': { lines: [{ item: 1 }] },
      'Week|Breakfast|0|1': { lines: [{ item: 2 }] },
      'Week|Breakfast|0|2': { lines: [{ item: 3 }] },
    },
  };
  const updated = removeMenuDish(document, 'Week', 'Breakfast', 0, 1);
  assert.deepEqual(updated.menus.Week.Breakfast[0], ['Porridge', 'Fruit']);
  assert.equal(updated.menuOverrides['Week|Breakfast|0|1'].lines[0].item, 3);
  assert.equal(updated.menuOverrides['Week|Breakfast|0|0'].lines[0].item, 1);
  assert.equal(updated.menuOverrides['Week|Breakfast|0|2'], undefined);
});

test('deleting a dish everywhere removes menu occurrences, overrides and its master recipe', async () => {
  const { deleteDishEverywhere } = await import('../../frontend/src/lib/menuOperations.js');
  const document = {
    menus: { A: { Breakfast: [['Eggs', 'Toast', ' eggs ']] }, B: { Dinner: [['Soup']] } },
    recipes: { Eggs: { yield: 2, lines: [] }, Soup: { yield: 5, lines: [] } },
    menuOverrides: { 'A|Breakfast|0|0': { yield: 1 }, 'A|Breakfast|0|2': { yield: 1 } },
  };
  const updated = deleteDishEverywhere(document, 'eggs');
  assert.deepEqual(updated.menus.A.Breakfast[0], ['Toast']);
  assert.equal(updated.menuOverrides['A|Breakfast|0|0'], undefined);
  assert.equal(updated.menuOverrides['A|Breakfast|0|2'], undefined);
  assert.equal(updated.recipes.Eggs, undefined);
  assert.ok(updated.recipes.Soup);
});
