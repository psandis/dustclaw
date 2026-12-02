import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveTargets } from "../src/utils/config.js";
import type { ProgressSink } from "../src/utils/progress.js";
import { findNodeModules, findWaste } from "../src/utils/wasteland.js";

function recordingSink() {
	const log = { items: 0, started: [] as string[], files: 0, finished: 0 };
	const sink: ProgressSink = {
		addItems: (count) => {
			log.items += count;
		},
		startItem: (label) => {
			log.started.push(label);
		},
		addFile: () => {
			log.files++;
		},
		finishItem: () => {
			log.finished++;
		},
	};
	return { log, sink };
}

const tempRoots: string[] = [];

function makeTempDir(): string {
	const root = mkdtempSync(join(tmpdir(), "dustclaw-wasteland-"));
	tempRoots.push(root);
	return root;
}

afterEach(() => {
	for (const root of tempRoots.splice(0)) {
		rmSync(root, { recursive: true, force: true });
	}
});

describe("findNodeModules", () => {
	it("finds node_modules directories and sorts by size descending", () => {
		const root = makeTempDir();
		const appA = join(root, "app-a");
		const appB = join(root, "app-b");
		const modulesA = join(appA, "node_modules");
		const modulesB = join(appB, "node_modules");

		mkdirSync(modulesA, { recursive: true });
		mkdirSync(modulesB, { recursive: true });
		writeFileSync(join(modulesA, "small.js"), Buffer.alloc(1000));
		writeFileSync(join(modulesB, "big.js"), Buffer.alloc(100000));

		const results = findNodeModules(root);

		expect(results).toHaveLength(2);
		expect(results[0]?.path).toBe(modulesB);
		expect(results[1]?.path).toBe(modulesA);
		expect(results.every((entry) => entry.name === "node_modules")).toBe(true);
	});

	it("reports the directories it searches and the files it measures", () => {
		const root = makeTempDir();
		const modules = join(root, "app", "node_modules");
		mkdirSync(modules, { recursive: true });
		writeFileSync(join(modules, "pkg.js"), Buffer.alloc(5000));
		const { log, sink } = recordingSink();

		findNodeModules(root, undefined, sink);

		expect(log.started).toContain(root);
		expect(log.started).toContain(join(root, "app"));
		expect(log.files).toBe(1);
	});

	it("respects maximum search depth", () => {
		const root = makeTempDir();
		const deepModules = join(root, "a", "b", "c", "d", "e", "f", "node_modules");

		mkdirSync(deepModules, { recursive: true });
		// Not a tiny file: NTFS stores those inside the file table with zero allocated size.
		writeFileSync(join(deepModules, "pkg.json"), Buffer.alloc(5000));

		expect(findNodeModules(root, 5)).toHaveLength(0);
		expect(findNodeModules(root, 6)).toHaveLength(1);
	});
});

describe("findWaste progress", () => {
	it("finishes every item it announces", () => {
		const { log, sink } = recordingSink();

		findWaste(sink);

		expect(log.items).toBeGreaterThanOrEqual(resolveTargets().length);
		expect(log.finished).toBe(log.items);
		expect(log.started).toHaveLength(log.items);
	});
});
