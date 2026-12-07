import { resolve } from "node:path";
import chalk from "chalk";
import { resolveConfig } from "../utils/config.js";
import { exceedsVolume, getDiskInfo, usedRatio, volumeUsed } from "../utils/disk.js";
import {
	boxTable,
	colorSize,
	formatPercent,
	formatSize,
	SHARED_NOTE,
	sizeCell,
} from "../utils/format.js";
import { withProgress } from "../utils/progress.js";
import { scanDir } from "../utils/scan.js";

interface OverviewOptions {
	top: number;
	path: string;
	json?: boolean;
}

export function overview(opts: OverviewOptions): void {
	const { overviewDepth } = resolveConfig();
	const count = opts.top;
	const targetPath = resolve(opts.path);

	const disks = getDiskInfo();
	const entries = withProgress("Scanning", (progress) =>
		scanDir(targetPath, { depth: overviewDepth, progress }),
	);
	const topEntries = entries.sort((a, b) => b.size - a.size).slice(0, count);

	const used = volumeUsed(targetPath);

	if (opts.json) {
		console.log(
			JSON.stringify(
				{
					disks: disks.map((d) => ({
						...d,
						total: d.total,
						used: d.used,
						available: d.available,
					})),
					topItems: topEntries.map((e) => ({
						path: e.path,
						size: e.size,
						type: e.isDirectory ? "directory" : "file",
						sharedBlocks: exceedsVolume(e.size, used),
					})),
				},
				null,
				2,
			),
		);
		return;
	}

	console.log(chalk.bold("\n  Disk Usage\n"));

	const diskRows = disks.map((d) => [
		d.mountpoint,
		formatSize(d.total),
		colorSize(d.used),
		colorSize(d.available),
		formatPercent(usedRatio(d)),
	]);
	console.log(boxTable(["Mount", "Total", "Used", "Available", "Use%"], diskRows));

	console.log(chalk.bold(`\n  Top ${count} in ${targetPath}\n`));

	const itemRows = topEntries.map((e, i) => [
		String(i + 1),
		sizeCell(e.size, exceedsVolume(e.size, used)),
		e.isDirectory ? "dir" : "file",
		e.path,
	]);
	console.log(boxTable(["#", "Size", "Type", "Path"], itemRows));
	if (topEntries.some((e) => exceedsVolume(e.size, used))) {
		console.log(chalk.yellow(`\n  ${SHARED_NOTE}`));
	}
	console.log();
}
