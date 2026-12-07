import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { resolveCacheNames, resolveConfig, resolveTargets } from "./config.js";
import type { ProgressSink } from "./progress.js";
import { dirSize } from "./scan.js";

export interface WasteEntry {
	name: string;
	path: string;
	size: number;
	description: string;
	safe: boolean;
	sharedBlocks?: boolean;
}

export function reclaimableSize(entries: WasteEntry[]): number {
	return entries.reduce((sum, e) => sum + (e.sharedBlocks ? 0 : e.size), 0);
}

const home = homedir();

function friendlyName(dirName: string, cacheNames: Record<string, string>): string {
	return cacheNames[dirName] ?? dirName;
}

function cacheEntry(
	cachesDir: string,
	name: string,
	progress?: ProgressSink,
): WasteEntry | undefined {
	const { minCacheSize } = resolveConfig();
	const fullPath = join(cachesDir, name);
	try {
		if (!statSync(fullPath).isDirectory()) return undefined;
	} catch {
		return undefined;
	}
	const size = dirSize(fullPath, progress);
	if (size < minCacheSize) return undefined;
	return {
		name: `Cache: ${friendlyName(name, resolveCacheNames())}`,
		path: fullPath,
		size,
		description: `${name} application cache`,
		safe: true,
	};
}

export function findCaches(progress?: ProgressSink): WasteEntry[] {
	const { cachesPath, cacheSkipList } = resolveConfig();
	const cachesDir = join(home, cachesPath);
	if (!existsSync(cachesDir)) return [];

	let items: string[];
	try {
		items = readdirSync(cachesDir);
	} catch {
		return [];
	}

	const skip = new Set(cacheSkipList);
	const candidates = items.filter((name) => !skip.has(name));
	progress?.addItems(candidates.length);

	const results: WasteEntry[] = [];
	for (const name of candidates) {
		progress?.startItem(name);
		const entry = cacheEntry(cachesDir, name, progress);
		if (entry) results.push(entry);
		progress?.finishItem();
	}

	return results.sort((a, b) => b.size - a.size);
}

export function findWaste(progress?: ProgressSink): WasteEntry[] {
	const targets = resolveTargets();
	const results: WasteEntry[] = [];
	progress?.addItems(targets.length);

	for (const target of targets) {
		progress?.startItem(target.name);
		const size = existsSync(target.path) ? dirSize(target.path, progress) : 0;
		if (size > 0) {
			results.push({
				name: target.name,
				path: target.path,
				size,
				description: target.description,
				safe: target.safe,
				sharedBlocks: target.sharedBlocks,
			});
		}
		progress?.finishItem();
	}

	results.push(...findCaches(progress));

	return results.sort((a, b) => b.size - a.size);
}

export function findNodeModules(
	root: string,
	maxDepth?: number,
	progress?: ProgressSink,
): WasteEntry[] {
	const { nodeModulesMaxDepth, opaqueDirectories } = resolveConfig();
	const results: WasteEntry[] = [];
	searchNodeModules(
		root,
		results,
		0,
		maxDepth ?? nodeModulesMaxDepth,
		new Set(opaqueDirectories),
		progress,
	);
	return results.sort((a, b) => b.size - a.size);
}

function searchNodeModules(
	dir: string,
	results: WasteEntry[],
	depth: number,
	maxDepth: number,
	opaqueSet: Set<string>,
	progress?: ProgressSink,
): void {
	if (depth > maxDepth) return;

	let items: string[];
	try {
		items = readdirSync(dir);
	} catch {
		return;
	}
	progress?.startItem(dir);

	for (const name of items) {
		if (name.startsWith(".")) continue;
		const fullPath = join(dir, name);

		if (name === "node_modules") {
			const size = dirSize(fullPath, progress);
			if (size > 0) {
				results.push({
					name: "node_modules",
					path: fullPath,
					size,
					description: `node_modules in ${dir}`,
					safe: true,
				});
			}
			continue;
		}

		if (opaqueSet.has(name)) continue;

		try {
			const stat = statSync(fullPath);
			if (stat.isDirectory()) {
				searchNodeModules(fullPath, results, depth + 1, maxDepth, opaqueSet, progress);
			}
		} catch {}
	}
}
