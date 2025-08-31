import { ObjectId } from 'mongodb';
import { getDb } from '../../lib/mongo';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { id, collection, scorecard, ratings, ratings_summary } = req.body || {};
  if (!id || !collection) return res.status(400).json({ error: 'Missing id or collection' });
  try {
    const db = await getDb();
    const _id = (() => { try { return new ObjectId(id); } catch { return id; } })();
    const doc = {
      scorecard,
      ratings: ratings || {},
      ratings_summary: ratings_summary || null,
      scorecard_updated_at: new Date().toISOString(),
    };
    await db.collection(collection).updateOne({ _id }, { $set: doc }, { upsert: false });
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'save failed' });
  }
}
