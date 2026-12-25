const test = require('node:test');
const assert = require('node:assert/strict');
const {
  convertPurchaseToStock,
  unitCostPerBaseUnit,
  priceVariancePercent,
  resolvePurchaseConversion,
} = require('../src/utils/inventoryQuantity');
const { effectiveRecipe, isDepartmentItemAllowed } = require('../src/utils/planningRules');

test('purchase quantity converts to canonical base stock units', () => {
  assert.equal(convertPurchaseToStock(2, 25), 50);
  assert.equal(convertPurchaseToStock(0.5, 3.2), 1.6);
});

test('conversion rejects invalid quantities and conversion factors', () => {
  assert.equal(convertPurchaseToStock(-1, 5), null);
  assert.equal(convertPurchaseToStock(1, 0), null);
  assert.equal(convertPurchaseToStock('nope', 5), null);
});

test('unit cost and price variance are computed from converted base quantity', () => {
  assert.equal(unitCostPerBaseUnit(1200, 50), 24);
  assert.equal(priceVariancePercent(27, 24), 12.5);
  assert.equal(priceVariancePercent(20, 0), null);
});

test('purchase conversion accepts only the saved item unit or matching supplier alias', () => {
  assert.equal(resolvePurchaseConversion({purchaseUnit:'kg',baseUnit:'kg',defaultPurchaseUnit:'sack',conversionFactor:25}),25);
  assert.equal(resolvePurchaseConversion({purchaseUnit:'sack',baseUnit:'kg',defaultPurchaseUnit:'sack',conversionFactor:25}),25);
  assert.equal(resolvePurchaseConversion({purchaseUnit:'crate',baseUnit:'pcs',defaultPurchaseUnit:'box',conversionFactor:12}),null);
  assert.equal(resolvePurchaseConversion({purchaseUnit:'crate',baseUnit:'pcs',defaultPurchaseUnit:'box',conversionFactor:12,alias:{purchase_unit:'crate',conversion_factor:24}}),24);
});

test('receipt links are department locked', () => {
  assert.equal(isDepartmentItemAllowed('Kitchen','kitchen_items'),true);
  assert.equal(isDepartmentItemAllowed('Kitchen','shop_items'),false);
  assert.equal(isDepartmentItemAllowed('Unknown','kitchen_items'),false);
});

test('day recipe overrides take precedence over the master recipe', () => {
  const document={recipes:{Rice:{yield:10,lines:[{item:1,qty:2}]}},menuOverrides:{'May|Dinner|2|0':{yield:10,lines:[{item:2,qty:3}]}}};
  assert.deepEqual(effectiveRecipe(document,{menu:'May',meal:'Dinner',day:2,dishIndex:0,dishName:'Rice'}),{yield:10,lines:[{item:2,qty:3}]});
  assert.deepEqual(effectiveRecipe(document,{menu:'May',meal:'Dinner',day:1,dishIndex:0,dishName:'Rice'}),document.recipes.Rice);
});
