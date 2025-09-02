import { ObjectId } from 'mongodb';
import { getDb } from '../../lib/mongo';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { id, status, feedback, collection } = req.body || {};
  if (!id) return res.status(400).json({ error: 'Missing id' });
  try {
    const db = await getDb();
    // Restrict to fixed collections per requirement
    const allowed = new Set(['data_candidates', 'dev_candidates']);
    const colName = allowed.has(collection) ? collection : 'data_candidates';
    const _id = (() => { try { return new ObjectId(id); } catch { return id; } })();
    const update = { $set: { status: status || 'not called', feedback: feedback || '' } };
    await db.collection(colName).updateOne({ _id }, update, { upsert: false });
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Update failed' });
  }
}
