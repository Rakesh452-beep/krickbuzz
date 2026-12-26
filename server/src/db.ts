import { MongoClient, MongoServerError, type Db, type Collection, type Filter, type MatchKeysAndValues } from "mongodb";
import { randomUUID } from "crypto";
import { mkdirSync } from "fs";
import path from "path";
import { env } from "./env.js";

export type Role = "fan" | "admin";
export type Bucket = "0-5" | "6-10" | "11+";

export type UserRecord = {
  email: string;
  passwordHash: string | null;
  name: string;
  role: Role;
  createdAt: Date;
};

export type MatchRecord = {
  title: string;
  teamA: string;
  teamB: string;
  venue: string;
  status: "upcoming" | "live" | "innings_break" | "completed";
  format: string;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  ballsLegal: number;
  oversLimit: number;
  target: number | null;
  tossWinner: string;
  tossDecision: "bat" | "bowl";
  striker: string;
  nonStriker: string;
  bowler: string;
  createdAt: Date;
  updatedAt: Date;
};

export type BallRecord = {
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  runsOffBat: number;
  extras: number;
  extraType: string | null;
  wicket: boolean;
  wicketType: string | null;
  batsman: string;
  bowler: string;
  striker: string | null;
  nonStriker: string | null;
  runsTotal: number;
  wicketsTotal: number;
  ballsLegal: number;
  overLabel: string;
  commentary: string | null;
  createdAt: Date;
};

export type PredictionRecord = {
  matchId: string;
  userId: string;
  innings: number;
  over: number;
  bucket: Bucket;
  runsActual: number | null;
  points: number | null;
  createdAt: Date;
};

export type ChatMessageRecord = {
  matchId: string;
  userId: string;
  text: string;
  createdAt: Date;
};

export type OtpRecord = {
  email: string;
  code: string;
  purpose: "signup" | "login";
  name: string | null;
  expiresAt: Date;
  consumed: boolean;
  createdAt: Date;
};

export type PushSubscriptionRecord = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: Date;
};

export type Doc<T> = T & { _id: string };

export type UserDoc = Doc<UserRecord>;
export type MatchDoc = Doc<MatchRecord>;
export type BallDoc = Doc<BallRecord>;
export type PredictionDoc = Doc<PredictionRecord>;
export type ChatMessageDoc = Doc<ChatMessageRecord>;
export type OtpDoc = Doc<OtpRecord>;
export type PushSubscriptionDoc = Doc<PushSubscriptionRecord>;

export function toPublic<T>(doc: Doc<T>): T & { id: string } {
  const { _id, ...rest } = doc as Doc<T>;
  return { ...rest, id: _id } as T & { id: string };
}

export function isDuplicateKey(err: any): boolean {
  return err instanceof MongoServerError && err.code === 11000;
}

let client: MongoClient | null = null;
let database: Db | null = null;
let memoryServer: { stop: () => Promise<boolean> } | null = null;

export function getDb(): Db {
  if (!database) throw new Error("MongoDB is not connected. Call connectDb() first.");
  return database;
}

function userCol(): Collection<UserDoc> { return getDb().collection<UserDoc>("users"); }
function matchCol(): Collection<MatchDoc> { return getDb().collection<MatchDoc>("matches"); }
function ballCol(): Collection<BallDoc> { return getDb().collection<BallDoc>("balls"); }
function predictionCol(): Collection<PredictionDoc> { return getDb().collection<PredictionDoc>("predictions"); }
function chatCol(): Collection<ChatMessageDoc> { return getDb().collection<ChatMessageDoc>("chatMessages"); }
function otpCol(): Collection<OtpDoc> { return getDb().collection<OtpDoc>("otpCodes"); }
function pushCol(): Collection<PushSubscriptionDoc> { return getDb().collection<PushSubscriptionDoc>("pushSubscriptions"); }

async function ensureIndexes() {
  await Promise.all([
    userCol().createIndex({ email: 1 }, { unique: true }),
    matchCol().createIndex({ createdAt: -1 }),
    ballCol().createIndex({ matchId: 1, seq: 1 }, { unique: true }),
    ballCol().createIndex({ matchId: 1, innings: 1, over: 1, seq: 1 }),
    predictionCol().createIndex({ matchId: 1, userId: 1, innings: 1, over: 1 }, { unique: true }),
    predictionCol().createIndex({ matchId: 1, innings: 1, over: 1 }),
    chatCol().createIndex({ matchId: 1, createdAt: -1 }),
    otpCol().createIndex({ email: 1, purpose: 1, createdAt: -1 }),
    pushCol().createIndex({ endpoint: 1 }, { unique: true }),
  ]);
}

async function startLocalMongo(): Promise<string> {
  const { MongoMemoryServer } = await import("mongodb-memory-server");
  const dataDir = env.MONGODB_DATA_DIR || path.resolve(process.cwd(), ".data", "mongo");
  mkdirSync(dataDir, { recursive: true });
  const server = await MongoMemoryServer.create({
    instance: { port: 27017, dbPath: dataDir, storageEngine: "wiredTiger" },
  });
  memoryServer = server;
  const uri = server.getUri("krikbuzz");
  console.log(`[db] started local MongoDB at ${uri} (data: ${dataDir})`);
  return uri;
}

function dbNameFromUri(uri: string): string {
  try {
    const u = new URL(uri.replace(/^mongodb(\+srv)?:/, "http:"));
    return u.pathname.replace(/^\//, "") || "krikbuzz";
  } catch {
    const withoutScheme = uri.replace(/^mongodb(\+srv)?:\/\//, "");
    const beforeQuery = withoutScheme.split("?")[0];
    const slashIdx = beforeQuery.indexOf("/");
    if (slashIdx === -1) return "krikbuzz";
    return beforeQuery.slice(slashIdx + 1) || "krikbuzz";
  }
}

export async function connectDb(): Promise<void> {
  if (database) return;

  let uri = env.MONGODB_URI;
  client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 20000,
    connectTimeoutMS: 20000,
    socketTimeoutMS: 45000,
  });

  try {
    await client.connect();
    await client.db("admin").command({ ping: 1 });
  } catch (err: any) {
    await client.close().catch(() => {});
    client = null;
    if (!env.MONGODB_AUTO_LOCAL) throw err;
    console.warn(`[db] MongoDB at ${uri} unavailable (${err?.message || err}); starting a local MongoDB instance.`);
    uri = await startLocalMongo();
    client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
    await client.connect();
  }

  const dbName = dbNameFromUri(uri);
  database = client.db(dbName);
  await ensureIndexes();
  console.log(`[db] connected to MongoDB "${dbName}"`);
}

export async function disconnectDb(): Promise<void> {
  if (client) await client.close();
  if (memoryServer) await memoryServer.stop();
  client = null;
  database = null;
  memoryServer = null;
}

function newId(): string { return randomUUID(); }

async function insertDoc<T>(col: Collection<Doc<T>>, data: T): Promise<Doc<T>> {
  const doc = { _id: newId(), ...data } as Doc<T>;
  await col.insertOne(doc as any);
  return doc;
}

export const store = {
  users: {
    findByEmail: (email: string) => userCol().findOne({ email }),
    findById: (id: string) => userCol().findOne({ _id: id }),
    findByIds: (ids: string[]) => ids.length ? userCol().find({ _id: { $in: ids } }).toArray() : Promise.resolve([]),
    create: (data: Omit<UserRecord, "createdAt">) => insertDoc(userCol(), { ...data, createdAt: new Date() }),
  },
  matches: {
    findAll: () => matchCol().find({}).sort({ createdAt: -1 }).toArray(),
    findById: (id: string) => matchCol().findOne({ _id: id }),
    create: async (data: Omit<MatchRecord, "createdAt" | "updatedAt"> & { _id?: string }) => {
      const { _id, ...rest } = data;
      const now = new Date();
      const doc: MatchDoc = { _id: _id || newId(), ...rest, createdAt: now, updatedAt: now };
      await matchCol().insertOne(doc);
      return doc;
    },
    updateById: async (id: string, patch: Partial<MatchRecord>) => {
      const res = await matchCol().findOneAndUpdate(
        { _id: id },
        { $set: { ...patch, updatedAt: new Date() } as MatchKeysAndValues<MatchDoc> },
        { returnDocument: "after" },
      );
      return res as MatchDoc | null;
    },
  },
  balls: {
    find: (filter: Filter<BallDoc>, limit?: number) => {
      const cursor = ballCol().find(filter).sort({ seq: 1 });
      return limit !== undefined ? cursor.limit(limit).toArray() : cursor.toArray();
    },
    latestSeq: async (matchId: string): Promise<number> => {
      const last = await ballCol().find({ matchId }).sort({ seq: -1 }).limit(1).toArray();
      return last[0]?.seq ?? 0;
    },
    create: (data: Omit<BallRecord, "createdAt">) => insertDoc(ballCol(), { ...data, createdAt: new Date() }),
    deleteByMatch: async (matchId: string) => { await ballCol().deleteMany({ matchId }); },
    updateCommentary: async (id: string, commentary: string) => {
      await ballCol().updateOne({ _id: id }, { $set: { commentary } });
    },
  },
  predictions: {
    find: (filter: Filter<PredictionDoc>) => predictionCol().find(filter).toArray(),
    deleteByMatch: async (matchId: string) => { await predictionCol().deleteMany({ matchId }); },
    create: (data: Omit<PredictionRecord, "createdAt" | "runsActual" | "points">) =>
      insertDoc(predictionCol(), { ...data, runsActual: null, points: null, createdAt: new Date() }),
    updateResult: async (id: string, runsActual: number, points: number) => {
      await predictionCol().updateOne({ _id: id }, { $set: { runsActual, points } });
    },
    leaderboard: async (matchId: string) => {
      const rows = await predictionCol().aggregate<{ _id: string; points: number; predictions: number }>([
        { $match: { matchId } },
        { $group: { _id: "$userId", points: { $sum: { $ifNull: ["$points", 0] } }, predictions: { $sum: 1 } } },
        { $sort: { points: -1, predictions: -1 } },
        { $limit: 50 },
      ]).toArray();
      const users = await store.users.findByIds(rows.map(r => r._id));
      const byId = new Map(users.map(u => [u._id, u]));
      return rows.map((r, idx) => ({
        rank: idx + 1,
        userId: r._id,
        name: byId.get(r._id)?.name || "Fan",
        points: r.points || 0,
        predictions: r.predictions,
      }));
    },
  },
  chat: {
    recent: async (matchId: string, limit = 50) => {
      const messages = await chatCol().find({ matchId }).sort({ createdAt: -1 }).limit(limit).toArray();
      const users = await store.users.findByIds([...new Set(messages.map(m => m.userId))]);
      const byId = new Map(users.map(u => [u._id, u]));
      return messages.reverse().map(m => ({
        ...m,
        userName: byId.get(m.userId)?.name || "Fan",
        role: byId.get(m.userId)?.role || "fan",
      }));
    },
    create: (data: Omit<ChatMessageRecord, "createdAt">) => insertDoc(chatCol(), { ...data, createdAt: new Date() }),
    deleteByMatch: async (matchId: string) => { await chatCol().deleteMany({ matchId }); },
  },
  otps: {
    findRecent: (email: string, purpose: "signup" | "login", since: Date) =>
      otpCol().findOne({ email, purpose, createdAt: { $gt: since } }, { sort: { createdAt: -1 } }),
    latestUnconsumed: (email: string, purpose: "signup" | "login") =>
      otpCol().findOne({ email, purpose, consumed: false }, { sort: { createdAt: -1 } }),
    invalidatePrevious: async (email: string, purpose: "signup" | "login") => {
      await otpCol().updateMany({ email, purpose, consumed: false }, { $set: { consumed: true } });
    },
    create: (data: Omit<OtpRecord, "consumed" | "createdAt">) =>
      insertDoc(otpCol(), { ...data, consumed: false, createdAt: new Date() }),
    consumeIfValid: (id: string) =>
      otpCol().findOneAndUpdate(
        { _id: id, consumed: false, expiresAt: { $gt: new Date() } },
        { $set: { consumed: true } },
        { returnDocument: "after" },
      ) as Promise<OtpDoc | null>,
  },
  push: {
    all: () => pushCol().find({}).toArray(),
    save: async (sub: Omit<PushSubscriptionRecord, "createdAt">) => {
      await pushCol().updateOne(
        { endpoint: sub.endpoint },
        { $set: { keys: sub.keys }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true },
      );
    },
    remove: async (endpoint: string) => { await pushCol().deleteOne({ endpoint }); },
  },
};
