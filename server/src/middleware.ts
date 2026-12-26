import { Request, Response, NextFunction } from "express";
import { verifyToken, JwtPayload } from "./auth.js";
import { store, toPublic } from "./db.js";

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Unauthorized" });
  try {
    const payload = verifyToken(token);
    // A signed token can outlive its user (e.g. after a DB reset). Verify the
    // account still exists before any route writes a reference to it.
    const user = await store.users.findById(payload.userId);
    if (!user) return res.status(401).json({ error: "Session expired. Please sign in again." });
    const pub = toPublic(user);
    req.user = { ...payload, role: pub.role, email: pub.email, name: pub.name };
    next();
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }
}

export function asyncRoute(fn: (req: Request, res: Response, next: NextFunction) => Promise<any>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

export function requireRole(role: "admin" | "fan") {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });
    if (req.user.role !== role) return res.status(403).json({ error: "Forbidden" });
    next();
  };
}
