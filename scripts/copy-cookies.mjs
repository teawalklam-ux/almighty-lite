// Run only in a one-off container with /source read-only and /target writable.
// Existing target cookies are never overwritten. Never prints credential data.
import { constants } from "node:fs";
import { mkdir, lstat, copyFile, chmod, chown } from "node:fs/promises";
await mkdir("/target/cookies", { recursive: true });
let imported = 0;
for (const platform of [
  "bilibili",
  "douyin",
  "xiaohongshu",
  "kuaishou",
  "weibo",
]) {
  const source = `/source/cookies/${platform}.txt`,
    target = `/target/cookies/${platform}.txt`;
  try {
    if (!(await lstat(source)).isFile()) continue;
    await copyFile(source, target, constants.COPYFILE_EXCL);
    await chmod(target, 0o600);
    await chown(target, 1000, 1000);
    imported++;
  } catch (error) {
    if (!["ENOENT", "EEXIST"].includes(error.code)) throw error;
  }
}
await chown("/target/cookies", 1000, 1000);
console.log(JSON.stringify({ imported, sourceUnchanged: true }));
