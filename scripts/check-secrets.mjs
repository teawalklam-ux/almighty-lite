import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Only reports paths/categories, never the matching secret itself.
const files = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACM", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
const patterns = [
  ["private key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["access token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{40,}|sk-[A-Za-z0-9_-]{32,})/],
  ["real link context", /xsec_token=(?!test-)[A-Za-z0-9_=-]{24,}/],
  ["local personal path", /(?:C:[\\/]Users[\\/](?!Public\b|example\b)|E:[\\/](?:KGames|CodexHome))/i],
];
const issues = [];
for (const file of files) {
  if (/(?:^|\/)(?:data|bin|vendor|node_modules|artifacts)\//.test(file) || (/(?:\.env|cookies?[^/]*\.txt|\.pem|\.key|\.har)$/.test(file) && file !== ".env.example")) { issues.push(`${file}: excluded file`); continue; }
  const text = execFileSync("git", ["show", `:${file}`], { maxBuffer: 8 * 1024 * 1024 }).toString("utf8");
  for (const [label, pattern] of patterns) if (pattern.test(text)) issues.push(`${file}: ${label}`);
}
if (issues.length) { console.error(issues.join("\n")); process.exitCode = 1; }
else console.log(`敏感信息检查通过：${files.length} 个暂存文件。仍需人工检查，不是安全保证。`);
