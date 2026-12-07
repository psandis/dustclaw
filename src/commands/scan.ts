import { resolve } from "node:path";
import chalk from "chalk";
import { exceedsVolume, volumeUsed } from "../utils/disk.js";
import { boxTable, SHARED_NOTE, sizeCell } from "../utils/format.js";
import { withProgress } from "../utils/progress.js";
import { type ScanOptions, scanDir } from "../utils/scan.js";

interface ScanCommandOptions {
	top: number;
	depth: number;
	olderThan?: Date;
	filesOnly?: boolean;
	dirsOnly?: boolean;
	json?: boolean;
}

export function scan(path: string | undefined, opts: ScanCommandOptions): void {
	const targetPath = resolve(path ?? ".");
	const count = opts.top;

	const scanOpts: ScanOptions = {
		depth: opts.depth,
		filesOnly: opts.filesOnly,
		dirsOnly: opts.dirsOnly,
		olderThan: opts.olderThan,
	};

	const entries = withProgress("Scanning", (progress) =>
		scanDir(targetPath, { ...scanOpts, progress }),
	);
	const sorted = entries.sort((a, b) => b.size - a.size).slice(0, count);

	const used = volumeUsed(targetPath);

	if (opts.json) {
		console.log(
			JSON.stringify(
				sorted.map((e) => ({
					path: e.path,
					size: e.size,
					type: e.isDirectory ? "directory" : "file",
					modified: e.mtime.toISOString(),
					sharedBlocks: exceedsVolume(e.size, used),
				})),
				null,
				2,
			),
		);
		return;
	}

	if (sorted.length === 0) {
		console.log(chalk.yellow("\n  No items found.\n"));
		return;
	}

	console.log(chalk.bold(`\n  Scan: ${targetPath}\n`));

	const rows = sorted.map((e, i) => [
		String(i + 1),
		sizeCell(e.size, exceedsVolume(e.size, used)),
		e.isDirectory ? "dir" : "file",
		e.path,
	]);
	console.log(boxTable(["#", "Size", "Type", "Path"], rows));
	if (sorted.some((e) => exceedsVolume(e.size, used))) {
		console.log(chalk.yellow(`\n  ${SHARED_NOTE}`));
	}
	console.log();
}
