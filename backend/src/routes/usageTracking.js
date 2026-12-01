const router = require('express').Router();
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');

router.use(requireAuth);

const isValidDate = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

router.get('/report', async (req, res) => {
  const { from, to } = req.query;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '') || from > to) {
    return res.status(400).json({ error: 'Choose a valid report date range.' });
  }
  try {
    const [rows] = await pool.query(`
      SELECT t.id AS tracker_id, t.name, t.category, t.location, t.unit, t.entry_mode,
        e.id, DATE_FORMAT(e.recorded_on, '%Y-%m-%d') AS recorded_on, e.value, e.note
      FROM usage_trackers t JOIN usage_entries e ON e.tracker_id = t.id
      WHERE t.is_active = 1 ORDER BY t.id, e.recorded_on, e.id`);
    const previousByTracker = new Map();
    const reportRows = [];
    for (const row of rows) {
      const previous = previousByTracker.get(row.tracker_id);
      const usage = row.entry_mode === 'period'
        ? Number(row.value)
        : (previous == null || Number(row.value) < previous ? null : Number(row.value) - previous);
      previousByTracker.set(row.tracker_id, Number(row.value));
      const recordedOn = row.recorded_on;
      if (recordedOn >= from && recordedOn <= to) reportRows.push({ ...row, recorded_on: recordedOn, usage });
    }
    res.json(reportRows.reverse());
  } catch (err) {
    console.error('[Usage Report Error]', err);
    res.status(500).json({ error: 'Could not create usage report.' });
  }
});

router.get('/', async (req, res) => {
  try {
    const [trackers] = await pool.query(`
      SELECT t.*, (SELECT COUNT(*) FROM usage_entries e WHERE e.tracker_id = t.id) AS entry_count,
        (SELECT e.value FROM usage_entries e WHERE e.tracker_id = t.id ORDER BY e.recorded_on DESC, e.id DESC LIMIT 1) AS latest_value,
        (SELECT e.recorded_on FROM usage_entries e WHERE e.tracker_id = t.id ORDER BY e.recorded_on DESC, e.id DESC LIMIT 1) AS latest_date
      FROM usage_trackers t WHERE t.is_active = 1 ORDER BY t.name, t.location`);
    res.json(trackers);
  } catch (err) {
    console.error('[Usage Trackers Load Error]', err);
    res.status(500).json({ error: 'Could not load usage trackers.' });
  }
});

router.post('/', async (req, res) => {
  const name = String(req.body.name || '').trim();
  const category = String(req.body.category || '').trim() || null;
  const location = String(req.body.location || '').trim() || null;
  const unit = String(req.body.unit || '').trim();
  const entryMode = req.body.entry_mode;
  if (!name || name.length > 120 || !unit || unit.length > 30 || !['meter', 'period'].includes(entryMode)) {
    return res.status(400).json({ error: 'Enter a tracker name, unit, and valid recording method.' });
  }
  try {
    const [result] = await pool.query(
      'INSERT INTO usage_trackers (name, category, location, unit, entry_mode, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      [name, category, location, unit, entryMode, req.user.id]
    );
    const [rows] = await pool.query('SELECT * FROM usage_trackers WHERE id = ?', [result.insertId]);
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error('[Usage Tracker Create Error]', err);
    res.status(500).json({ error: 'Could not create usage tracker.' });
  }
});

// Delete one tracker and its associated entries (foreign key cascade).
router.delete('/:id', async (req, res) => {
  const trackerId = Number(req.params.id);
  if (!Number.isInteger(trackerId) || trackerId < 1) return res.status(400).json({ error: 'Choose a valid tracker.' });
  try {
    const [result] = await pool.query('DELETE FROM usage_trackers WHERE id = ?', [trackerId]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Usage tracker not found.' });
    res.json({ success: true });
  } catch (err) {
    console.error('[Usage Tracker Delete Error]', err);
    res.status(500).json({ error: 'Could not delete usage tracker.' });
  }
});

router.get('/:id/entries', async (req, res) => {
  try {
    const trackerId = Number(req.params.id);
    const [trackers] = await pool.query('SELECT id, unit, entry_mode FROM usage_trackers WHERE id = ? AND is_active = 1', [trackerId]);
    if (!trackers.length) return res.status(404).json({ error: 'Usage tracker not found.' });
    const [rows] = await pool.query(
      "SELECT id, tracker_id, DATE_FORMAT(recorded_on, '%Y-%m-%d') AS recorded_on, value, note, entered_by, created_at FROM usage_entries WHERE tracker_id = ? ORDER BY recorded_on, id",
      [trackerId]
    );
    let previous = null;
    const entries = rows.map(row => {
      const result = { ...row, usage: trackers[0].entry_mode === 'meter' && previous !== null && Number(row.value) >= previous ? Number(row.value) - previous : (trackers[0].entry_mode === 'period' ? Number(row.value) : null) };
      previous = Number(row.value);
      return result;
    });
    res.json({ tracker: trackers[0], entries: entries.reverse() });
  } catch (err) {
    console.error('[Usage Entries Load Error]', err);
    res.status(500).json({ error: 'Could not load usage history.' });
  }
});

router.delete('/:id/entries/:entryId', async (req, res) => {
  const trackerId = Number(req.params.id);
  const entryId = Number(req.params.entryId);
  if (!Number.isInteger(trackerId) || trackerId < 1 || !Number.isInteger(entryId) || entryId < 1) {
    return res.status(400).json({ error: 'Choose a valid usage entry.' });
  }
  try {
    const [result] = await pool.query('DELETE FROM usage_entries WHERE id = ? AND tracker_id = ?', [entryId, trackerId]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Usage entry not found.' });
    res.json({ success: true });
  } catch (err) {
    console.error('[Usage Entry Delete Error]', err);
    res.status(500).json({ error: 'Could not delete usage entry.' });
  }
});

router.post('/:id/entries', async (req, res) => {
  const trackerId = Number(req.params.id);
  const value = Number(req.body.value);
  const recordedOn = String(req.body.recorded_on || '');
  const note = String(req.body.note || '').trim() || null;
  if (!Number.isInteger(trackerId) || trackerId < 1 || req.body.value === '' || req.body.value == null || !Number.isFinite(value) || value < 0 || !isValidDate(recordedOn)) {
    return res.status(400).json({ error: 'Enter a valid date and non-negative reading.' });
  }
  try {
    const [trackers] = await pool.query('SELECT id, entry_mode FROM usage_trackers WHERE id = ? AND is_active = 1', [trackerId]);
    if (!trackers.length) return res.status(404).json({ error: 'Usage tracker not found.' });
    if (trackers[0].entry_mode === 'meter') {
      const [last] = await pool.query('SELECT value FROM usage_entries WHERE tracker_id = ? AND recorded_on <= ? ORDER BY recorded_on DESC, id DESC LIMIT 1', [trackerId, recordedOn]);
      if (last.length && value < Number(last[0].value) && !note) {
        return res.status(400).json({ error: 'This reading is lower than the last one. Add a note if the meter was reset or replaced.' });
      }
    }
    const [result] = await pool.query(
      'INSERT INTO usage_entries (tracker_id, recorded_on, value, note, entered_by) VALUES (?, ?, ?, ?, ?)',
      [trackerId, recordedOn, value, note, req.user.id]
    );
    res.status(201).json({ success: true, id: result.insertId });
  } catch (err) {
    console.error('[Usage Entry Create Error]', err);
    res.status(500).json({ error: 'Could not save usage entry.' });
  }
});

module.exports = router;
