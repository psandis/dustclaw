import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ProgressSink } from "../src/utils/progress.js";
import { dirSize, scanDir } from "../src/utils/scan.js";

const tempRoots: string[] = [];

function recordingSink() {
	const log = { items: 0, started: [] as string[], files: 0, bytes: 0, finished: 0 };
	const sink: ProgressSink = {
		addItems: (count) => {
			log.items += count;
		},
		startItem: (label) => {
			log.started.push(label);
		},
		addFile: (bytes) => {
			log.files++;
			log.bytes += bytes;
		},
		finishItem: () => {
			log.finished++;
		},
	};
	return { log, sink };
}

function makeTempDir(): string {
	const root = mkdtempSync(join(tmpdir(), "dustclaw-scan-"));
	tempRoots.push(root);
	return root;
}

afterEach(() => {
	for (const root of tempRoots.splice(0)) {
		rmSync(root, { recursive: true, force: true });
	}
});

describe("dirSize", () => {
	it("sums nested file sizes", () => {
		const root = makeTempDir();
		mkdirSync(join(root, "nested"));
		writeFileSync(join(root, "a.txt"), Buffer.alloc(5000));
		writeFileSync(join(root, "nested", "b.txt"), Buffer.alloc(6000));

		const total = dirSize(root);
		const nested = dirSize(join(root, "nested"));
		expect(total).toBeGreaterThan(nested);
		expect(total).toBeGreaterThanOrEqual(11000);
	});

	it("does not follow symlinks, so a link to a parent cannot loop", () => {
		const root = makeTempDir();
		mkdirSync(join(root, "nested"));
		writeFileSync(join(root, "nested", "b.txt"), Buffer.alloc(6000));
		symlinkSync(root, join(root, "nested", "loop"));

		const withLink = dirSize(root);
		rmSync(join(root, "nested", "loop"));
		expect(withLink).toBe(dirSize(root));
	});
});

describe("progress reporting", () => {
	it("dirSize reports every file and the same bytes it returns", () => {
		const root = makeTempDir();
		mkdirSync(join(root, "nested"));
		writeFileSync(join(root, "a.txt"), Buffer.alloc(5000));
		writeFileSync(join(root, "nested", "b.txt"), Buffer.alloc(6000));
		const { log, sink } = recordingSink();

		const total = dirSize(root, sink);

		expect(log.files).toBe(2);
		expect(log.bytes).toBe(total);
	});

	it("scanDir counts one item per visible top-level entry", () => {
		const root = makeTempDir();
		mkdirSync(join(root, "a"));
		writeFileSync(join(root, "a", "one.txt"), Buffer.alloc(5000));
		writeFileSync(join(root, "a", "two.txt"), Buffer.alloc(5000));
		writeFileSync(join(root, "b.txt"), Buffer.alloc(5000));
		writeFileSync(join(root, ".hidden"), Buffer.alloc(5000));
		const { log, sink } = recordingSink();

		scanDir(root, { depth: 0, progress: sink });

		expect(log.items).toBe(2);
		expect(log.finished).toBe(2);
		expect(log.started.sort()).toEqual(["a", "b.txt"]);
		expect(log.files).toBe(3);
	});

	it("scanDir does not count items below the top level", () => {
		const root = makeTempDir();
		mkdirSync(join(root, "a", "b", "c"), { recursive: true });
		writeFileSync(join(root, "a", "b", "c", "deep.txt"), Buffer.alloc(5000));
		const { log, sink } = recordingSink();

		scanDir(root, { depth: 3, progress: sink });

		expect(log.items).toBe(1);
		expect(log.finished).toBe(1);
		expect(log.started).toEqual(["a"]);
	});
});

describe("scanDir", () => {
	it("respects depth when deciding whether to recurse", () => {
		const root = makeTempDir();
		mkdirSync(join(root, "level1"));
		mkdirSync(join(root, "level1", "level2"));
		writeFileSync(join(root, "level1", "level2", "deep.txt"), "12345");

		const shallow = scanDir(root, { depth: 1 });
		expect(shallow.some((entry) => entry.path.endsWith("deep.txt"))).toBe(false);
		expect(shallow.some((entry) => entry.path.endsWith(join("level1", "level2")))).toBe(true);

		const deep = scanDir(root, { depth: 3 });
		expect(deep.some((entry) => entry.path.endsWith("deep.txt"))).toBe(true);
	});

	it("depth 0 lists each top-level item with its total size", () => {
		const root = makeTempDir();
		mkdirSync(join(root, "level1", "level2"), { recursive: true });
		writeFileSync(join(root, "level1", "level2", "deep.txt"), Buffer.alloc(6000));

		const entries = scanDir(root, { depth: 0 });
		expect(entries).toHaveLength(1);
		expect(entries[0].path).toBe(join(root, "level1"));
		expect(entries[0].size).toBe(dirSize(join(root, "level1")));
	});

	it("still lists symlinked files", () => {
		const root = makeTempDir();
		writeFileSync(join(root, "real.txt"), Buffer.alloc(5000));
		symlinkSync(join(root, "real.txt"), join(root, "link.txt"));

		const entries = scanDir(root, { depth: 1 });
		expect(entries.some((entry) => entry.path.endsWith("link.txt"))).toBe(true);
	});

	it("filters files and directories independently", () => {
		const root = makeTempDir();
		mkdirSync(join(root, "folder"));
		writeFileSync(join(root, "file.txt"), "123");
		writeFileSync(join(root, "folder", "inside.txt"), "1234");

		const filesOnly = scanDir(root, { depth: 2, filesOnly: true });
		expect(filesOnly.every((entry) => !entry.isDirectory)).toBe(true);

		const dirsOnly = scanDir(root, { depth: 2, dirsOnly: true });
		expect(dirsOnly.every((entry) => entry.isDirectory)).toBe(true);
		expect(dirsOnly.some((entry) => entry.path.endsWith("folder"))).toBe(false);
	});

	it("filters by modification time", () => {
		const root = makeTempDir();
		const oldFile = join(root, "old.txt");
		const recentFile = join(root, "recent.txt");
		writeFileSync(oldFile, "1");
		writeFileSync(recentFile, "2");

		const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
		utimesSync(oldFile, twoDaysAgo, twoDaysAgo);

		const entries = scanDir(root, {
			depth: 1,
			olderThan: new Date(Date.now() - 24 * 60 * 60 * 1000),
		});

		expect(entries.map((entry) => entry.path)).toContain(oldFile);
		expect(entries.map((entry) => entry.path)).not.toContain(recentFile);
	});
});
