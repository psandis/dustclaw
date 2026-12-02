import { lstatSync, readdirSync, type Stats, statSync } from "node:fs";
import { join } from "node:path";
import { resolveConfig } from "./config.js";
import type { ProgressSink } from "./progress.js";

export interface ScanEntry {
	path: string;
	size: number;
	isDirectory: boolean;
	mtime: Date;
}

export interface ScanOptions {
	depth?: number;
	olderThan?: Date;
	filesOnly?: boolean;
	dirsOnly?: boolean;
	progress?: ProgressSink;
}

export function scanDir(root: string, opts: ScanOptions = {}, currentDepth = 0): ScanEntry[] {
	const { scanDepth, blockSize, opaqueDirectories } = resolveConfig();
	const { progress } = opts;
	const maxDepth = opts.depth ?? scanDepth;
	const opaqueSet = new Set(opaqueDirectories);
	const isRoot = currentDepth === 0;
	const entries: ScanEntry[] = [];

	let items: string[];
	try {
		items = readdirSync(root);
	} catch {
		return entries;
	}

	if (isRoot) {
		items = items.filter((name) => !name.startsWith("."));
		progress?.addItems(items.length);
	}

	const isOldEnough = (mtime: Date): boolean => !opts.olderThan || mtime < opts.olderThan;

	const visit = (name: string): void => {
		const fullPath = join(root, name);
		let stat: Stats;
		try {
			stat = statSync(fullPath);
		} catch {
			return;
		}

		if (stat.isDirectory()) {
			if (!opaqueSet.has(name) && currentDepth < maxDepth) {
				for (const child of scanDir(fullPath, opts, currentDepth + 1)) entries.push(child);
				return;
			}
			if (!opts.filesOnly && isOldEnough(stat.mtime)) {
				entries.push({
					path: fullPath,
					size: dirSize(fullPath, progress),
					isDirectory: true,
					mtime: stat.mtime,
				});
			}
			return;
		}

		if (!stat.isFile()) return;
		const size = stat.blocks * blockSize;
		progress?.addFile(size);
		if (opts.dirsOnly || !isOldEnough(stat.mtime)) return;
		entries.push({ path: fullPath, size, isDirectory: false, mtime: stat.mtime });
	};

	for (const name of items) {
		if (isRoot) progress?.startItem(name);
		visit(name);
		if (isRoot) progress?.finishItem();
	}

	return entries;
}

export function dirSize(dirPath: string, progress?: ProgressSink): number {
	return sumDir(dirPath, resolveConfig().blockSize, progress);
}

// lstat, not stat: symlinks are not followed, matching du. Following them
// double-counts linked data and loops forever on a link to a parent folder.
function sumDir(dirPath: string, blockSize: number, progress?: ProgressSink): number {
	let total = 0;
	let items: string[];
	try {
		items = readdirSync(dirPath);
	} catch {
		return 0;
	}
	for (const name of items) {
		const fullPath = join(dirPath, name);
		try {
			const stat = lstatSync(fullPath);
			if (stat.isFile()) {
				const size = stat.blocks * blockSize;
				total += size;
				progress?.addFile(size);
			} else if (stat.isDirectory()) {
				total += sumDir(fullPath, blockSize, progress);
			}
		} catch {}
	}
	return total;
}

export function parseAge(age: string): Date {
	const match = age.match(/^(\d+)(d|m|y)$/);
	if (!match) throw new Error(`Invalid age format: ${age}. Use e.g. 30d, 6m, 1y`);

	const num = Number.parseInt(match[1], 10);
	const unit = match[2];
	const now = new Date();

	switch (unit) {
		case "d":
			now.setDate(now.getDate() - num);
			break;
		case "m":
			now.setMonth(now.getMonth() - num);
			break;
		case "y":
			now.setFullYear(now.getFullYear() - num);
			break;
	}

	return now;
}
