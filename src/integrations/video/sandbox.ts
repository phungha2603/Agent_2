import os from "node:os";
import path from "node:path";

/**
 * Generates a macOS Seatbelt (`sandbox-exec`) profile for unattended Claude CLI
 * tool sessions (`styledFilm`, `hyperframes`). Allows reading the requested
 * reference library and reading/writing inside `workDir` + temp/cache folders,
 * while blocking sensitive user secrets (~/.ssh, ~/.aws, ~/.gnupg) and the
 * dashboard's `data/` directory outside `workDir`.
 */
const sbQuote = (p: string) => JSON.stringify(path.resolve(p));

export function claudeWorkSandboxProfile(opts: {
  workDir: string;
  readDirs?: string[];
  denyDirs?: string[];
}): string {
  const home = os.homedir();
  const work = path.resolve(opts.workDir);
  const deny = [
    path.join(home, ".ssh"),
    path.join(home, ".aws"),
    path.join(home, ".gnupg"),
    path.join(home, ".config", "gh"),
    ...(opts.denyDirs ?? []),
  ];
  const lines = [
    "(version 1)",
    "(allow default)",
    // Block reading/writing sensitive credential folders and dashboard data outside workDir.
    ...deny.map((d) => `(deny file-read* file-write* (subpath ${sbQuote(d)}))`),
    // Re-allow the specific project folder and explicitly approved read-only libraries (later rules win in Seatbelt).
    ...(opts.readDirs ?? []).map((d) => `(allow file-read* (subpath ${sbQuote(d)}))`),
    `(allow file-read* file-write* (subpath ${sbQuote(work)}))`,
  ];
  return lines.join("\n") + "\n";
}
