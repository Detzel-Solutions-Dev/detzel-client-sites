/**
 * Encrypted review packages (customer approval prototype).
 *
 * A package is JSON → gzip → AES-256-GCM, with the key derived from a passphrase using
 * PBKDF2-SHA-256 (310,000 iterations) and a random salt. The passphrase is never stored in
 * the package or the link: the shop shares it separately (phone, text, in person).
 *
 * Share links put the encrypted package in the URL FRAGMENT (after #). Browsers do not send
 * fragments to the web server, so the hosting service never receives the roster.
 *
 * Limits (stated honestly to users): anyone who has both the link and the passphrase can read
 * the package; a link cannot be revoked once sent; a response is an acknowledgement recorded
 * by the customer's browser, not a verified electronic signature.
 */

const ITERATIONS = 310000;
const MAGIC = "RS1";

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toBase64Url(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(s) {
  const b64 = String(s).replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 ? "=".repeat(4 - (b64.length % 4)) : "";
  const bin = atob(b64 + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes, stream) {
  const s = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(s).arrayBuffer());
}

const gzip = (b) => pipe(b, new CompressionStream("gzip"));
const gunzip = (b) => pipe(b, new DecompressionStream("gzip"));

async function deriveKey(passphrase, salt) {
  const base = await crypto.subtle.importKey("raw", enc.encode(String(passphrase).normalize("NFKC").trim()), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" }, base,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** Random passphrase like "K7QF-M2XD-9PRT-4HWC" (about 80 bits), easy to read aloud. */
export function generatePassphrase() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let s = "";
  for (let i = 0; i < 16; i++) { s += alphabet[bytes[i] % alphabet.length]; if (i % 4 === 3 && i < 15) s += "-"; }
  return s;
}

/** Encrypt any JSON value into a compact string token. */
export async function sealJson(value, passphrase) {
  if (!passphrase || String(passphrase).trim().length < 8) throw new Error("Use a passphrase of at least 8 characters.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const plain = await gzip(enc.encode(JSON.stringify(value)));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  return `${MAGIC}.${toBase64Url(salt)}.${toBase64Url(iv)}.${toBase64Url(cipher)}`;
}

/** Decrypt a token from sealJson. Throws a friendly error on a wrong passphrase or damaged data. */
export async function openJson(token, passphrase) {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 4 || parts[0] !== MAGIC) throw new Error("This does not look like a RosterStitch review package.");
  let salt, iv, cipher;
  try { salt = fromBase64Url(parts[1]); iv = fromBase64Url(parts[2]); cipher = fromBase64Url(parts[3]); }
  catch { throw new Error("The package text is damaged or incomplete."); }
  const key = await deriveKey(passphrase, salt);
  let plain;
  try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher)); }
  catch { throw new Error("The passphrase is not correct, or the package was changed."); }
  try { return JSON.parse(dec.decode(await gunzip(plain))); }
  catch { throw new Error("The package could not be read."); }
}

export const MAX_LINK_CHARS = 60000;
