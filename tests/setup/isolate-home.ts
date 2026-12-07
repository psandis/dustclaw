import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Tests write and delete ~/.dustclaw/last-scan.json and read ~/.dustclaw.json.
// Point HOME at a throwaway folder so a test run never touches real user data.
export default function setup(): () => void {
	const base = mkdtempSync(join(tmpdir(), "dustclaw-test-"));
	const temp = join(base, "T");
	const home = join(temp, "home");
	mkdirSync(home, { recursive: true });
	process.env.TMPDIR = temp;
	process.env.HOME = home;
	process.env.USERPROFILE = home;
	return () => rmSync(base, { recursive: true, force: true });
}
