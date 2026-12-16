'use strict';
// Password hashing (scrypt) and opaque session tokens. Only the SHA-256 of a
// session token is stored, so a leaked database cannot be replayed as cookies.
const crypto = require('node:crypto');

const SESSION_MS = 14 * 24 * 3600 * 1000;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64);
  return salt.toString('hex') + ':' + key.toString('hex');
}
function verifyPassword(pw, stored) {
  const [saltHex, keyHex] = String(stored).split(':');
  if (!saltHex || !keyHex) return false;
  const key = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  const expected = Buffer.from(keyHex, 'hex');
  return expected.length === key.length && crypto.timingSafeEqual(key, expected);
}
function createSession(store, userId) {
  const now = Date.now();
  store.data.sessions = store.data.sessions.filter((s) => s.expires > now);
  const token = crypto.randomBytes(32).toString('hex');
  store.data.sessions.push({ hash: sha(token), userId, expires: now + SESSION_MS });
  store.save();
  return token;
}
function findSession(store, token) {
  if (!token) return null;
  const h = sha(token);
  return store.data.sessions.find((s) => s.hash === h && s.expires > Date.now()) || null;
}
function destroySession(store, token) {
  const h = sha(token || '');
  store.data.sessions = store.data.sessions.filter((s) => s.hash !== h);
  store.save();
}
module.exports = { hashPassword, verifyPassword, createSession, findSession, destroySession, SESSION_MS };