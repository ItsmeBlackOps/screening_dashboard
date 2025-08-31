import { MongoClient } from 'mongodb';

const uri = process.env.MONGODB_URI;
let client;
let clientPromise;

if (!uri) {
  throw new Error('MONGODB_URI not set');
}

if (process.env.NODE_ENV === 'development') {
  if (!global._mongoClientPromise) {
    client = new MongoClient(uri, { maxPoolSize: 5 });
    global._mongoClientPromise = client.connect();
  }
  clientPromise = global._mongoClientPromise;
} else {
  client = new MongoClient(uri, { maxPoolSize: 5 });
  clientPromise = client.connect();
}

export async function getDb() {
  const conn = await clientPromise;
  const dbName = process.env.MONGODB_DB || 'resume_db';
  return conn.db(dbName);
}

