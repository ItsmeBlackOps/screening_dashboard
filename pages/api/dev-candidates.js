import { getDb } from '../../lib/mongo';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const db = await getDb();
    const secondary = process.env.MONGODB_COLLECTION_ALT || 'dev_candidates';
    const useAtlasSearch = /^true$/i.test(process.env.USE_ATLAS_SEARCH || '');
    const searchIndex = process.env.ATLAS_SEARCH_INDEX || 'default';

    const pipeline = useAtlasSearch
      ? [
          {
            $search: {
              index: searchIndex,
              compound: {
                filter: [
                  { range: { path: 'total_months_experience', gte: 1, lte: 8 } },
                ],
              },
            },
          },
          { $match: { 'skills.17': { $exists: true } } },
          {
            $project: {
              name: 1,
              email: 1,
              phone: 1,
              skills: 1,
              total_months_experience: 1,
              total_months: 1,
              resume_url: 1,
              status: 1,
              feedback: 1,
            },
          },
        ]
      : [
          {
            $match: {
              total_months_experience: { $gte: 1, $lte: 8 },
              'skills.17': { $exists: true }, // at least 18 skills (0-indexed)
            },
          },
        ];

    const abortAfter = Number(process.env.API_DB_TIMEOUT_MS || 3000);
    const maxTimeMS = Math.min(60000, Math.max(500, Number(process.env.API_DB_MAX_TIME_MS || abortAfter)));

    const runAgg = async (collection) => {
      try {
        const cursor = db.collection(collection).aggregate(pipeline, { allowDiskUse: true, maxTimeMS });
        return await cursor.toArray();
      } catch (e) {
        console.error('API aggregate failed for', collection, e?.message || e);
        return [];
      }
    };
    const withTimeout = (p, ms) => Promise.race([p, new Promise((resolve) => setTimeout(() => resolve([]), ms))]);
    const rows = await withTimeout(runAgg(secondary), abortAfter);

    const toRow = (r) => ({
      id: String(r._id || ''),
      name: r.name || '',
      email: r.email || '',
      phone: r.phone || '',
      skills: Array.isArray(r.skills) ? r.skills.map(String) : [],
      total_months_experience: r.total_months_experience ?? r.total_months ?? 0,
      resume_url: r.resume_url || '',
      status: r.status || 'not called',
      feedback: r.feedback || '',
    });

    res.status(200).json({ rows: rows.map(toRow) });
  } catch (e) {
    console.error('API dev-candidates error', e?.message || e);
    res.status(200).json({ rows: [] });
  }
}
