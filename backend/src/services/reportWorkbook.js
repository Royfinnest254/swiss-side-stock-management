const ExcelJS = require('exceljs');

const COLORS = {
  brand: 'A0604E',
  ink: '20252B',
  muted: '69727D',
  pale: 'FDF5F3',
  stripe: 'F7F8FA',
  white: 'FFFFFF',
  line: 'E4E7EB',
};

function addTitle(worksheet, title, subtitle, lastColumn) {
  worksheet.mergeCells(1, 1, 1, lastColumn);
  worksheet.getCell(1, 1).value = title;
  worksheet.getCell(1, 1).font = { name: 'Aptos Display', size: 18, bold: true, color: { argb: COLORS.white } };
  worksheet.getCell(1, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.ink } };
  worksheet.getCell(1, 1).alignment = { vertical: 'middle' };
  worksheet.getRow(1).height = 34;

  worksheet.mergeCells(2, 1, 2, lastColumn);
  worksheet.getCell(2, 1).value = subtitle;
  worksheet.getCell(2, 1).font = { name: 'Aptos', size: 10, color: { argb: COLORS.muted } };
  worksheet.getCell(2, 1).alignment = { vertical: 'middle' };
  worksheet.getRow(2).height = 22;
}

function addTableSheet(workbook, { name, title, subtitle, columns, rows }) {
  const worksheet = workbook.addWorksheet(name, {
    views: [{ state: 'frozen', ySplit: 4 }],
    properties: { tabColor: COLORS.brand },
    pageSetup: { orientation: columns.length > 5 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  worksheet.columns = columns.map(column => ({ key: column.key, width: column.width, style: column.style || {} }));
  addTitle(worksheet, title, subtitle, columns.length);
  const header = worksheet.getRow(4);
  header.values = columns.map(column => column.header);
  header.height = 24;
  header.eachCell(cell => {
    cell.font = { name: 'Aptos', size: 10, bold: true, color: { argb: COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.brand } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    cell.border = { bottom: { style: 'thin', color: { argb: COLORS.line } } };
  });

  rows.forEach((record, index) => {
    const row = worksheet.addRow(columns.map(column => record[column.key] ?? null));
    row.height = 21;
    row.eachCell({ includeEmpty: true }, cell => {
      cell.font = { name: 'Aptos', size: 10, color: { argb: COLORS.ink } };
      cell.alignment = { vertical: 'middle', wrapText: true };
      cell.border = { bottom: { style: 'hair', color: { argb: COLORS.line } } };
      if (index % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.stripe } };
    });
  });

  if (rows.length) worksheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + rows.length, column: columns.length } };
  else {
    worksheet.mergeCells(5, 1, 5, columns.length);
    worksheet.getCell(5, 1).value = 'No records for this report.';
    worksheet.getCell(5, 1).font = { name: 'Aptos', italic: true, color: { argb: COLORS.muted } };
  }
  return worksheet;
}

function createOperationsWorkbook({ activityRows, lowStockRows, moduleCounts, range, generatedAt, fulfilledRequests }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Swiss Side Stock Management';
  workbook.subject = 'Operations report';
  workbook.title = `Swiss Side Operations ${range.from} to ${range.to}`;
  workbook.created = new Date();
  workbook.modified = new Date();

  const sortedActivityRows = [...activityRows].sort((left, right) => {
    const leftDate = new Date(left.transaction_date || 0).getTime();
    const rightDate = new Date(right.transaction_date || 0).getTime();
    return rightDate - leftDate;
  });

  const withdrawals = sortedActivityRows.filter(row => String(row.action).toLowerCase() === 'withdraw').length;
  const restocks = sortedActivityRows.filter(row => String(row.action).toLowerCase() === 'restock').length;
  const movementTotal = withdrawals + restocks;
  const withdrawalShare = movementTotal ? Math.round((withdrawals / movementTotal) * 1000) / 10 : 0;
  const departmentMovements = sortedActivityRows.reduce((totals, row) => {
    const department = row.module || 'Other';
    totals[department] ||= { withdrawals: 0, restocks: 0 };
    const action = String(row.action || '').toLowerCase();
    if (action === 'withdraw') totals[department].withdrawals += 1;
    if (action === 'restock') totals[department].restocks += 1;
    return totals;
  }, {});

  const overview = workbook.addWorksheet('Overview', {
    views: [{ state: 'frozen', ySplit: 4 }],
    properties: { tabColor: COLORS.brand },
    pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1 },
  });
  overview.columns = [{ width: 32 }, { width: 20 }, { width: 60 }];
  addTitle(overview, 'SWISS SIDE | OPERATIONS REPORT', `Activity: ${range.from} to ${range.to}   •   Prepared: ${generatedAt}`, 3);
  const metricsHeading = overview.getRow(4);
  metricsHeading.values = ['REPORT SNAPSHOT', null, null];
  overview.mergeCells(4, 1, 4, 3);
  metricsHeading.height = 23;
  metricsHeading.getCell(1).font = { name: 'Aptos', bold: true, color: { argb: COLORS.brand } };
  metricsHeading.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.pale } };
  const metricHeader = overview.getRow(5);
  metricHeader.values = ['Metric', 'Value', 'Meaning'];
  metricHeader.height = 24;
  metricHeader.eachCell(cell => {
    cell.font = { name: 'Aptos', bold: true, color: { argb: COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.ink } };
    cell.alignment = { vertical: 'middle' };
  });
  const metrics = [
    ['Withdrawals', withdrawals, 'Stock withdrawals recorded in the selected period.'],
    ['Restocks', restocks, 'Stock restocks recorded in the selected period.'],
    ['Total movements', movementTotal, 'Withdrawals plus restocks.'],
    ['Items below reorder level', lowStockRows.length, 'Current stock snapshot; items with quantity below a positive minimum.'],
    ['Fulfilled requests', fulfilledRequests, 'Requests fulfilled during the selected period.'],
    ['Withdrawal share', `${withdrawalShare}%`, 'Withdrawals as a share of withdrawals and restocks.'],
  ];
  metrics.forEach((metric, index) => {
    const row = overview.addRow(metric);
    row.height = 24;
    row.eachCell({ includeEmpty: true }, cell => {
      cell.font = { name: 'Aptos', size: 10, color: { argb: COLORS.ink } };
      cell.alignment = { vertical: 'middle', wrapText: true };
      if (index % 2) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.stripe } };
    });
  });
  const deptTitle = overview.getRow(13);
  overview.mergeCells(13, 1, 13, 3);
  deptTitle.getCell(1).value = 'CURRENT INVENTORY BY DEPARTMENT';
  deptTitle.height = 24;
  deptTitle.getCell(1).font = { name: 'Aptos', bold: true, color: { argb: COLORS.brand } };
  deptTitle.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.pale } };
  const deptHeader = overview.getRow(14);
  deptHeader.values = ['Department', 'Active items', 'Withdrawals / restocks'];
  deptHeader.eachCell(cell => {
    cell.font = { name: 'Aptos', bold: true, color: { argb: COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.ink } };
  });
  moduleCounts.forEach((entry, index) => {
    const movement = departmentMovements[entry.module] || { withdrawals: 0, restocks: 0 };
    const row = overview.addRow([entry.module, Number(entry.count) || 0, `${movement.withdrawals} / ${movement.restocks}`]);
    row.height = 22;
    if (index % 2) row.eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.stripe } }; });
  });
  overview.addRow([]);
  const note = overview.addRow(['Report scope', null, 'Movement ledger and inventory summaries include Kitchen, Spa, Shop, Gym, Supplies, and Laundry, matching the current Reports page. Low-stock values are a current snapshot.']);
  note.getCell(1).font = { name: 'Aptos', bold: true, color: { argb: COLORS.muted } };
  note.getCell(3).alignment = { wrapText: true, vertical: 'top' };
  note.height = 36;

  addTableSheet(workbook, {
    name: 'Stock Movements',
    title: 'STOCK MOVEMENT LEDGER',
    subtitle: `Full recorded activity for ${range.from} to ${range.to}`,
    columns: [
      { header: 'Date', key: 'transaction_date', width: 22, style: { numFmt: 'dd mmm yyyy' } },
      { header: 'Department', key: 'module', width: 20 },
      { header: 'Item', key: 'item_name', width: 36 },
      { header: 'Action', key: 'action', width: 18 },
      { header: 'Quantity', key: 'quantity', width: 14, style: { numFmt: '0.###' } },
      { header: 'Unit', key: 'unit', width: 15 },
      { header: 'Recorded by', key: 'action_by', width: 26 },
    ],
    rows: sortedActivityRows.map(row => ({
      ...row,
      transaction_date: row.transaction_date instanceof Date
        ? row.transaction_date
        : row.transaction_date && !Number.isNaN(new Date(row.transaction_date).getTime())
          ? new Date(row.transaction_date)
          : null,
      quantity: Number(row.quantity) || 0,
      action: String(row.action || '').replace(/_/g, ' ').toUpperCase(),
    })),
  });

  addTableSheet(workbook, {
    name: 'Low Stock',
    title: 'CURRENT LOW STOCK',
    subtitle: 'Active items below a configured minimum at the time this report was generated',
    columns: [
      { header: 'Department', key: 'module', width: 20 },
      { header: 'Item', key: 'name', width: 38 },
      { header: 'Current quantity', key: 'quantity', width: 18, style: { numFmt: '0.###' } },
      { header: 'Unit', key: 'unit', width: 15 },
      { header: 'Minimum stock', key: 'reorder_level', width: 18, style: { numFmt: '0.###' } },
    ],
    rows: lowStockRows.map(row => ({ ...row, quantity: Number(row.quantity) || 0, reorder_level: Number(row.reorder_level) || 0 })),
  });

  return workbook.xlsx.writeBuffer();
}

module.exports = { createOperationsWorkbook };
