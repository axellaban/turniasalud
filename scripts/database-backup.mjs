// Encrypted public-schema backup. Never prints SQL, patient data or credentials.
// Restore: TURNIA_BACKUP_KEY=<secret> node scripts/database-backup.mjs decrypt in.enc out.dump
import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { createReadStream, createWriteStream, promises as fs } from "node:fs";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";

const MAGIC = Buffer.from("TURNIA-BACKUP-1\n");
const key = Buffer.from(process.env.TURNIA_BACKUP_KEY || "", "base64");
if (key.length !== 32) throw new Error("A 32-byte base64 TURNIA_BACKUP_KEY is required");
const [mode, input, output] = process.argv.slice(2);

try {
  if (mode === "decrypt") {
    const file = await fs.open(input, "r");
    const { size } = await file.stat();
    const header = Buffer.alloc(MAGIC.length + 12);
    const tag = Buffer.alloc(16);
    await file.read(header, 0, header.length, 0);
    await file.read(tag, 0, 16, size - 16);
    await file.close();
    if (!header.subarray(0, MAGIC.length).equals(MAGIC) || size < header.length + 16) throw new Error("Invalid backup");
    const decipher = createDecipheriv("aes-256-gcm", key, header.subarray(MAGIC.length));
    decipher.setAuthTag(tag);
    // Acquire exclusively before cleanup: never delete an existing output if
    // createWriteStream would reject it with EEXIST.
    const outputFile = await fs.open(output, "wx", 0o600);
    try {
      await pipeline(createReadStream(input, { start: header.length, end: size - 17 }), decipher, outputFile.createWriteStream());
    } catch (error) { await fs.rm(output, { force: true }); throw error; }
    console.log("Authenticated backup decrypted; restore only to an isolated database first.");
  } else if (mode === "backup") {
    const url = new URL(process.env.TURNIA_BACKUP_DATABASE_URL || "");
    if (!/\.pooler\.supabase\.com$/.test(url.hostname)) throw new Error("Unexpected backup database host");
    const env = { ...process.env, PGHOST: url.hostname, PGPORT: url.port || "5432", PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: url.pathname.slice(1), PGSSLMODE: "require", PGCONNECT_TIMEOUT: "30" };
    const nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, nonce);
    await fs.writeFile(input, Buffer.concat([MAGIC, nonce]), { flag: "wx", mode: 0o600 });
    // These two tables contain rebuildable marketing media, not clinical data.
    // A weekly full copy retains them without spending the Free egress budget
    // transferring the same bytea images/audio every day in hexadecimal COPY.
    const full = process.env.TURNIA_BACKUP_FULL === "true" || new Date().getUTCDay() === 0;
    const excluded = full ? [] : ["public.sales_outreach_previews", "public.web_audios"];
    const args = ["run", "--rm", ...["PGHOST", "PGPORT", "PGUSER", "PGPASSWORD", "PGDATABASE", "PGSSLMODE", "PGCONNECT_TIMEOUT"].flatMap(k => ["--env", k]), "postgres:17", "pg_dump", "--format=custom", "--schema=public", "--no-owner", "--no-acl", ...excluded.map(t => "--exclude-table-data=" + t)];
    const child = spawn("docker", args, { env, stdio: ["ignore", "pipe", "pipe"] });
    // Deliberately consume but never echo pg_dump errors (they may include data).
    child.stderr.resume();
    const exit = new Promise((resolve, reject) => { child.on("error", reject); child.on("close", code => code === 0 ? resolve() : reject(new Error("pg_dump failed"))); });
    try {
      await Promise.all([pipeline(child.stdout, cipher, createWriteStream(input, { flags: "a", mode: 0o600 })), exit]);
      await fs.appendFile(input, cipher.getAuthTag());
      const hash = createHash("sha256");
      for await (const part of createReadStream(input)) hash.update(part);
      const manifest = { format: "TURNIA-BACKUP-1", createdAt: new Date().toISOString(), bytes: (await fs.stat(input)).size, sha256: hash.digest("hex"), schema: "public", databaseMajor: 17, full, excludedTableData: excluded };
      await fs.writeFile(input + ".json", JSON.stringify(manifest, null, 2), { mode: 0o600 });
      console.log(`Encrypted backup completed (${manifest.bytes} bytes).`);
    } catch (error) { child.kill(); await fs.rm(input, { force: true }); throw error; }
  } else throw new Error("Use backup <file.enc> or decrypt <file.enc> <file.dump>");
} catch {
  // Do not leak connection strings, query text or provider diagnostics to CI.
  console.error("Database backup operation failed. Check credentials, connectivity and artifact availability.");
  process.exitCode = 1;
}
