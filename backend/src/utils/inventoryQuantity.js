function parsePositiveQuantity(value) {
  const quantity = Number(value);
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  const normalized = Math.round(quantity * 1000) / 1000;
  return normalized > 0 ? normalized : null;
}

function normalizeInventoryQuantities(body) {
  const quantity = body.is_folder ? 0 : Number(body.quantity ?? 0);
  const openedQuantity = body.is_folder || body.opened_quantity_remaining === '' || body.opened_quantity_remaining == null
    ? null
    : Number(body.opened_quantity_remaining);
  const kgOnHand = body.is_folder || body.kg_on_hand === '' || body.kg_on_hand == null
    ? null
    : Number(body.kg_on_hand);

  if (!Number.isFinite(quantity) || quantity < 0) {
    return { error: 'Quantity must be a non-negative number.' };
  }
  if (openedQuantity != null && (!Number.isFinite(openedQuantity) || openedQuantity < 0)) {
    return { error: 'Opened package amount must be a non-negative number.' };
  }
  if (kgOnHand != null && (!Number.isFinite(kgOnHand) || kgOnHand < 0)) {
    return { error: 'Informational kilograms must be a non-negative number.' };
  }
  const normalizedQuantity = Math.round(quantity * 1000) / 1000;
  const normalizedOpenedQuantity = openedQuantity == null ? null : Math.round(openedQuantity * 1000) / 1000;
  if (normalizedOpenedQuantity != null && normalizedOpenedQuantity > normalizedQuantity) {
    return { error: 'Amount remaining in the opened package cannot exceed the total quantity on hand.' };
  }

  return {
    quantity: normalizedQuantity,
    opened_quantity_remaining: normalizedOpenedQuantity,
    kg_on_hand: kgOnHand == null ? null : Math.round(kgOnHand * 1000) / 1000,
  };
}

function roundInventoryDecimal(value, places = 4) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  const factor = 10 ** Math.min(8, Math.max(0, Number(places) || 0));
  return Math.round((number + Number.EPSILON) * factor) / factor;
}

function convertPurchaseToStock(purchaseQuantity, conversionFactor) {
  const quantity = Number(purchaseQuantity);
  const factor = Number(conversionFactor);
  if (!Number.isFinite(quantity) || quantity < 0 || !Number.isFinite(factor) || factor <= 0) return null;
  return roundInventoryDecimal(quantity * factor, 4);
}

function unitCostPerBaseUnit(lineTotal, convertedStockQuantity) {
  const total = Number(lineTotal);
  const quantity = Number(convertedStockQuantity);
  if (!Number.isFinite(total) || total < 0 || !Number.isFinite(quantity) || quantity <= 0) return null;
  return roundInventoryDecimal(total / quantity, 4);
}

function priceVariancePercent(currentUnitCost, referenceUnitCost) {
  const current = Number(currentUnitCost);
  const reference = Number(referenceUnitCost);
  if (!Number.isFinite(current) || !Number.isFinite(reference) || reference <= 0) return null;
  return roundInventoryDecimal(((current - reference) / reference) * 100, 2);
}

function normalizeUnitName(value) {
  return String(value || '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

// Prefer an exact supplier alias for this purchase unit; otherwise the item's
// default purchase unit must match. This prevents a box/sack count from being
// silently treated as individual base units.
function resolvePurchaseConversion({ purchaseUnit, baseUnit, defaultPurchaseUnit, conversionFactor = 1, alias = null } = {}) {
  const entered = normalizeUnitName(purchaseUnit);
  const aliasUnit = normalizeUnitName(alias?.purchase_unit);
  if (alias && aliasUnit && aliasUnit === entered) {
    const aliasFactor = Number(alias.conversion_factor);
    return Number.isFinite(aliasFactor) && aliasFactor > 0 ? roundInventoryDecimal(aliasFactor, 4) : null;
  }
  const defaults = [defaultPurchaseUnit, baseUnit].map(normalizeUnitName).filter(Boolean);
  if (entered && defaults.includes(entered)) {
    const factor = Number(conversionFactor);
    return Number.isFinite(factor) && factor > 0 ? roundInventoryDecimal(factor, 4) : null;
  }
  return null;
}

function normalizePurchaseUnits(body = {}, fallbackUnit = 'pcs') {
  // Existing `unit` is the application's stock-count unit. Keep it canonical so
  // counts, usage, recipes and reports cannot drift into different units.
  const baseUnit = String(fallbackUnit || body.unit || 'pcs').trim().slice(0, 30);
  const purchaseUnit = typeof body.default_purchase_unit === 'string' && body.default_purchase_unit.trim() ? body.default_purchase_unit.trim().slice(0, 50) : baseUnit;
  const conversionFactor = Number(body.conversion_factor ?? 1);
  if (!Number.isFinite(conversionFactor) || conversionFactor <= 0 || conversionFactor >= 1e9) return { error: 'Purchase conversion must be a positive number.' };
  return { base_unit: baseUnit, default_purchase_unit: purchaseUnit, conversion_factor: roundInventoryDecimal(conversionFactor, 4) };
}

module.exports = {
  normalizeInventoryQuantities,
  parsePositiveQuantity,
  roundInventoryDecimal,
  convertPurchaseToStock,
  unitCostPerBaseUnit,
  priceVariancePercent,
  normalizeUnitName,
  resolvePurchaseConversion,
  normalizePurchaseUnits,
};
