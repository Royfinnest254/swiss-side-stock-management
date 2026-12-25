const transactionTables = {
  kitchen_items: 'kitchen_transactions',
  spa_items: 'spa_transactions',
  shop_items: 'shop_transactions',
  gym_inventory: 'gym_transactions',
  supplies_items: 'supplies_transactions',
  laundry_items: 'laundry_transactions',
  general_supplies: null,
};

async function applyReceivedPurchase(connection, { sourceTable, item, quantity, unitPrice, effectiveUnitPrice, transactionDate, supplier, reason, user }) {
  const transactionTable = transactionTables[sourceTable];
  if (transactionTable === undefined) throw new Error('Unsupported inventory table for receiving.');
  const keepsStock = (item.item_type || 'stocked') === 'stocked';
  if (keepsStock) {
    await connection.query(`UPDATE \`${sourceTable}\` SET quantity = quantity + ?, last_restocked_at = NOW(), unit_price = ? WHERE id = ?`, [quantity, effectiveUnitPrice, item.id]);
    if (sourceTable === 'general_supplies') {
      await connection.query("INSERT INTO transactions (item_id,item_source,item_name,type,quantity,unit,person,notes,staff_member_name,recorded_by_user_id) VALUES (?,?,?,'RESTOCK',?,?,?,?,?,?)", [item.id, sourceTable, item.name, quantity, item.unit, supplier, reason, user.display_name || user.email, user.id]);
    } else {
      await connection.query(`INSERT INTO \`${transactionTable}\` (item_id,action,quantity,unit,transaction_date,reason,action_by,unit_price_paid,staff_member_name) VALUES (?,'restock',?,?,?,?,?,?,?)`, [item.id, quantity, item.unit, transactionDate, reason, user.id, unitPrice, user.display_name || user.email]);
    }
  } else {
    await connection.query(`UPDATE \`${sourceTable}\` SET unit_price = ? WHERE id = ?`, [effectiveUnitPrice, item.id]);
  }
  return { stockUpdated: keepsStock };
}

module.exports = { applyReceivedPurchase };
