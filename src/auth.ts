import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { IncomingMessage, ServerResponse } from "node:http";
import { db } from "./db.js";

const derive = promisify(scrypt);
const cookie = "gmap_session";
const sessionSeconds = 60 * 60 * 24 * 7;
const dummyHash = `${"0".repeat(32)}:${"0".repeat(128)}`;

export type Account = { id: string; email: string; role: "user" | "admin" };

export function readCredentials(email: unknown, password: unknown) {
  if (typeof email !== "string" || typeof password !== "string") return;
  const normalized = email.trim().toLowerCase();
  if (normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ||
      password.length < 12 || password.length > 128) return;
  return { email: normalized, password };
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await derive(password, salt, 64) as Buffer).toString("hex")}`;
}

export async function createAccount(email: string, password: string, role: Account["role"] = "user") {
  const { rows } = await db.query<Account>(
    `INSERT INTO gmap_app.users (id,email,password_hash,role) VALUES ($1,$2,$3,$4)
     ON CONFLICT (email) DO NOTHING RETURNING id,email,role`,
    [randomUUID(), email, await hashPassword(password), role],
  );
  return rows[0];
}

export async function authenticate(email: string, password: string) {
  const { rows } = await db.query<Account & { password_hash: string }>(
    "SELECT id,email,role,password_hash FROM gmap_app.users WHERE email=$1", [email],
  );
  const account = rows[0];
  const [salt, hash] = (account?.password_hash ?? dummyHash).split(":");
  const derived = await derive(password, salt, 64) as Buffer;
  if (!timingSafeEqual(derived, Buffer.from(hash, "hex")) || !account) return;
  return { id: account.id, email: account.email, role: account.role };
}

function sessionHash(req: IncomingMessage) {
  const token = req.headers.cookie?.match(/(?:^|;\s*)gmap_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  return token && createHash("sha256").update(token).digest("hex");
}

function setCookie(res: ServerResponse, token: string, age: number, secure: boolean) {
  res.setHeader("Set-Cookie", `${cookie}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secure ? "; Secure" : ""}`);
}

export async function getAccount(req: IncomingMessage) {
  const hash = sessionHash(req);
  if (!hash) return;
  const { rows } = await db.query<Account>(
    `SELECT a.id,a.email,a.role FROM gmap_app.sessions s
     JOIN gmap_app.users a ON a.id=s.account_id
     WHERE s.token_hash=$1 AND s.expires_at>now()`, [hash],
  );
  return rows[0];
}

export async function openSession(req: IncomingMessage, res: ServerResponse, account: Account, secure = false) {
  const token = randomBytes(32).toString("hex");
  await db.query("DELETE FROM gmap_app.sessions WHERE expires_at <= now() OR token_hash=$1",
    [sessionHash(req) ?? null]);
  await db.query(
    "INSERT INTO gmap_app.sessions (token_hash, account_id, expires_at) VALUES ($1,$2,$3)",
    [createHash("sha256").update(token).digest("hex"), account.id, new Date(Date.now() + sessionSeconds * 1000)],
  );
  setCookie(res, token, sessionSeconds, secure);
}

export async function closeSession(req: IncomingMessage, res: ServerResponse, secure = false) {
  const hash = sessionHash(req);
  if (hash) await db.query("DELETE FROM gmap_app.sessions WHERE token_hash=$1", [hash]);
  setCookie(res, "", 0, secure);
}
