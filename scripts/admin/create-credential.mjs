#!/usr/bin/env node

import { randomBytes, scryptSync } from "node:crypto";

// Jersey Valley — local admin credential generator.
// Run it yourself, locally, when you decide to enable the panel:
//     node scripts/admin/create-credential.mjs
// It writes no file and changes no environment variable. The plaintext value is
// never printed or logged, and is never accepted as a command-line argument.

const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_MAX_MEM = 64 * 1024 * 1024;
const SALT_BYTES = 16;
const KEY_BYTES = 64;
const SIGNING_BYTES = 32;
const MIN_LENGTH = 12;

async function readHidden(question) {
  if (!process.stdin.isTTY) {
    throw new Error("A real terminal is required; piped input is refused.");
  }

  process.stdout.write(question);

  return await new Promise((resolve, reject) => {
    const stdin = process.stdin;
    stdin.resume();
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");

    let value = "";

    const finish = (error, result) => {
      stdin.removeListener("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(result);
    };

    const onData = (char) => {
      if (char === "\u0003") {
        finish(new Error("Cancelled."));
        return;
      }
      if (char === "\r" || char === "\n") {
        finish(null, value);
        return;
      }
      if (char === "\u007f" || char === "\b") {
        value = value.slice(0, -1);
        return;
      }
      value += char;
    };

    stdin.on("data", onData);
  });
}

// Matches src/lib/server/admin/values.ts exactly:
// scrypt$N$r$p$saltHex$derivedHex
function derive(value) {
  const salt = randomBytes(SALT_BYTES);
  const derived = scryptSync(value, salt, KEY_BYTES, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAX_MEM,
  });

  return [
    "scrypt",
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString("hex"),
    derived.toString("hex"),
  ].join("$");
}

function signingSecret() {
  return randomBytes(SIGNING_BYTES).toString("base64url");
}

async function main() {
  if (process.argv.length > 2) {
    console.error("No arguments are accepted. Run the script with none.");
    process.exitCode = 1;
    return;
  }

  console.log("Jersey Valley — admin credential generation (local only)\n");

  const first = await readHidden("Choose the admin secret (input hidden): ");
  const second = await readHidden("Repeat it: ");

  if (first.length < MIN_LENGTH) {
    console.error(`\nRefused: use at least ${MIN_LENGTH} characters.`);
    process.exitCode = 1;
    return;
  }

  if (first !== second) {
    console.error("\nRefused: the two entries differ.");
    process.exitCode = 1;
    return;
  }

  const verifier = derive(first);
  const secret = signingSecret();

  console.log("\nAdd these two settings to your deployment environment");
  console.log("(Vercel project settings, or .env.local for local use only):\n");
  console.log(`ADMIN_PASSWORD_HASH=${verifier}\n`);
  console.log(`ADMIN_SESSION_SECRET=${secret}\n`);
  console.log("Also set ADMIN_USERNAME and ADMIN_TRUSTED_ORIGIN yourself.");
  console.log("Store the values in your hosting provider, never in git.");
  console.log("Clear this terminal scrollback when you are done.");
}

main().catch((error) => {
  console.error(`\nFailed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
});
