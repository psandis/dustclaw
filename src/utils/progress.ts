import { type DustclawConfig, resolveConfig } from "./config.js";
import { formatCount, formatSize } from "./format.js";

export const CLEAR_LINE = "\r\x1b[K";

export interface ProgressSink {
	addItems(count: number): void;
	startItem(label: string): void;
	addFile(bytes: number): void;
	finishItem(): void;
}

export interface ProgressStream {
	isTTY?: boolean;
	columns?: number;
	write(text: string): unknown;
}

export interface ProgressOptions {
	stream?: ProgressStream;
	now?: () => number;
}

export class Progress implements ProgressSink {
	readonly enabled: boolean;
	private readonly title: string;
	private readonly stream: ProgressStream;
	private readonly now: () => number;
	private readonly config: DustclawConfig;
	private total = 0;
	private done = 0;
	private files = 0;
	private bytes = 0;
	private label = "";
	private lastDraw = Number.NEGATIVE_INFINITY;
	private drawn = false;

	constructor(
		title: string,
		{ stream = process.stderr, now = () => performance.now() }: ProgressOptions = {},
	) {
		this.title = title;
		this.stream = stream;
		this.now = now;
		this.config = resolveConfig();
		this.enabled = stream.isTTY === true;
	}

	addItems(count: number): void {
		this.total += count;
	}

	startItem(label: string): void {
		if (!this.enabled) return;
		this.label = label;
		this.refresh();
	}

	addFile(bytes: number): void {
		if (!this.enabled) return;
		this.files++;
		this.bytes += bytes;
		this.refresh();
	}

	finishItem(): void {
		if (!this.enabled) return;
		this.done++;
		this.refresh();
	}

	stop(): void {
		if (!this.drawn) return;
		this.stream.write(CLEAR_LINE);
		this.drawn = false;
	}

	private refresh(): void {
		const time = this.now();
		if (time - this.lastDraw < this.config.progressIntervalMs) return;
		this.lastDraw = time;
		this.draw();
	}

	private draw(): void {
		const width = (this.stream.columns || this.config.progressFallbackColumns) - 1;
		const lead = this.total > 0 ? `${this.title} ${this.bar()}` : this.title;
		const head = `  ${lead}  ${formatCount(this.files)} files  ${formatSize(this.bytes)}`;
		const room = width - head.length - 2;
		const tail = room > 1 ? `  ${fitTail(this.label, room)}` : "";
		this.stream.write(`${CLEAR_LINE}${(head + tail).slice(0, width)}`);
		this.drawn = true;
	}

	private bar(): string {
		const { progressBarWidth, progressFillChar, progressEmptyChar } = this.config;
		const ratio = Math.min(this.done / this.total, 1);
		const filled = Math.floor(ratio * progressBarWidth);
		const cells =
			progressFillChar.repeat(filled) + progressEmptyChar.repeat(progressBarWidth - filled);
		return `[${cells}] ${this.done}/${this.total} (${Math.floor(ratio * 100)}%)`;
	}
}

function fitTail(label: string, room: number): string {
	return label.length <= room ? label : `…${label.slice(label.length - (room - 1))}`;
}

export function withProgress<T>(
	title: string,
	fn: (progress: Progress) => T,
	options: ProgressOptions = {},
): T {
	const progress = new Progress(title, options);
	try {
		return fn(progress);
	} finally {
		progress.stop();
	}
}
