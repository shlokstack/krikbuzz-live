// Passwords are hashed with scrypt (built into Node) and a random salt.
// A login gives a signed token; the role is read from the database on every request.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';

const scryptAsync = promisify(scrypt);

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await scryptAsync(password, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}

export async function checkPassword(password, stored) {
  const [salt, hex] = stored.split(':');
  const hash = await scryptAsync(password, salt, 64);
  return timingSafeEqual(hash, Buffer.from(hex, 'hex'));
}

export const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role });

export const signToken = (user, secret) => jwt.sign({ sub: String(user.id) }, secret, { expiresIn: '7d' });

export function requireUser(db, secret) {
  return async (req, res, next) => {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    let id;
    try {
      id = Number(jwt.verify(token, secret, { algorithms: ['HS256'] }).sub);
    } catch {
      return res.status(401).json({ error: 'Log in first.' });
    }
    const [user] = await db.query('SELECT * FROM users WHERE id=$1', [id]);
    if (!user) return res.status(401).json({ error: 'Log in first.' });
    req.user = publicUser(user);
    next();
  };
}

export const requireAdmin = (req, res, next) =>
  req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admins only.' });

// Only the server can create an admin, from environment variables. Signup always makes a fan.
export async function seedAdmin(db, email, password) {
  if (!email || !password) return;
  await db.query(
    `INSERT INTO users (email,name,password_hash,role) VALUES ($1,'Admin',$2,'admin')
     ON CONFLICT (email) DO UPDATE SET role='admin', password_hash=$2`,
    [email, await hashPassword(password)],
  );
}
