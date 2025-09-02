import { MongoClient } from 'mongodb';

const uri = process.env.MONGODB_URI;
let client;
let clientPromise;

if (!uri) {
  throw new Error('MONGODB_URI not set');
}

const commonOpts = {
  maxPoolSize: 5,
  // Fail fast if the DB is unreachable or slow to select a server
  serverSelectionTimeoutMS: Number(process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS || 3000),
  // Bound socket stalls to avoid long TTFB
  socketTimeoutMS: Number(process.env.MONGO_SOCKET_TIMEOUT_MS || 5000),
  // Bound initial connection attempt
  connectTimeoutMS: Number(process.env.MONGO_CONNECT_TIMEOUT_MS || 3000),
};

if (process.env.NODE_ENV === 'development') {
  if (!global._mongoClientPromise) {
    client = new MongoClient(uri, commonOpts);
    global._mongoClientPromise = client.connect();
  }
  clientPromise = global._mongoClientPromise;
} else {
  client = new MongoClient(uri, commonOpts);
  clientPromise = client.connect();
}

export async function getDb() {
  const conn = await clientPromise;
  const dbName = process.env.MONGODB_DB || 'resume_db';
  return conn.db(dbName);
}
