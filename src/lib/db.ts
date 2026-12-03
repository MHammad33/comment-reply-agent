import mongoose from "mongoose";

// One connection per Node process. Next.js dev hot reload re-runs modules,
// so the promise lives on globalThis to avoid opening a new pool each time.
const globalForMongoose = globalThis as unknown as {
  mongoosePromise?: Promise<typeof mongoose>;
};

export function connectDb(): Promise<typeof mongoose> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is not set. Copy .env.example to .env.local and fill it in.");
  }

  if (!globalForMongoose.mongoosePromise) {
    globalForMongoose.mongoosePromise = mongoose
      .connect(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 5000 })
      .catch((err) => {
        // Drop the failed promise so the next call can retry.
        globalForMongoose.mongoosePromise = undefined;
        throw err;
      });
  }
  return globalForMongoose.mongoosePromise;
}
