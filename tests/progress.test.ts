import { describe, expect, it } from "vitest";
import { resolveConfig } from "../src/utils/config.js";
import { CLEAR_LINE, Progress, type ProgressStream, withProgress } from "../src/utils/progress.js";

function fakeStream(overrides: Partial<ProgressStream> = {}) {
	const writes: string[] = [];
	const stream: ProgressStream = {
		isTTY: true,
		columns: 120,
		write: (text) => {
			writes.push(text);
			return true;
		},
		...overrides,
	};
	return { stream, writes };
}

function fakeClock() {
	let time = 0;
	return {
		now: () => time,
		advance: (ms: number) => {
			time += ms;
		},
	};
}

describe("Progress", () => {
	it("writes nothing when the stream is not a terminal", () => {
		const { stream, writes } = fakeStream({ isTTY: false });
		const progress = new Progress("Scanning", { stream });

		progress.addItems(3);
		progress.startItem("a");
		progress.addFile(4096);
		progress.finishItem();
		progress.stop();

		expect(progress.enabled).toBe(false);
		expect(writes).toEqual([]);
	});

	it("draws the bar, item count, percentage and current item", () => {
		const { progressBarWidth, progressFillChar, progressEmptyChar, progressIntervalMs } =
			resolveConfig();
		const { stream, writes } = fakeStream();
		const clock = fakeClock();
		const progress = new Progress("Scanning", { stream, now: clock.now });

		progress.addItems(4);
		progress.startItem("Library");
		clock.advance(progressIntervalMs);
		progress.finishItem();

		const filled = Math.floor(0.25 * progressBarWidth);
		const bar = `[${progressFillChar.repeat(filled)}${progressEmptyChar.repeat(progressBarWidth - filled)}]`;
		const line = writes.at(-1) ?? "";
		expect(line).toContain("Scanning");
		expect(line).toContain(bar);
		expect(line).toContain("1/4 (25%)");
		expect(line).toContain("Library");
	});

	it("shows the file count and size so far", () => {
		const { progressIntervalMs } = resolveConfig();
		const { stream, writes } = fakeStream();
		const clock = fakeClock();
		const progress = new Progress("Scanning", { stream, now: clock.now });

		progress.addFile(2048);
		clock.advance(progressIntervalMs);
		progress.addFile(2048);

		const line = writes.at(-1) ?? "";
		expect(line).toContain("2 files");
		expect(line).toContain("4.0 KB");
	});

	it("omits the bar when the total is unknown", () => {
		const { stream, writes } = fakeStream();
		const progress = new Progress("Searching", { stream, now: fakeClock().now });

		progress.startItem("/some/dir");

		const line = (writes.at(-1) ?? "").slice(CLEAR_LINE.length);
		expect(line).not.toContain("[");
		expect(line).not.toContain("%");
		expect(line).toContain("/some/dir");
	});

	it("throttles redraws by the configured interval", () => {
		const { progressIntervalMs } = resolveConfig();
		const { stream, writes } = fakeStream();
		const clock = fakeClock();
		const progress = new Progress("Scanning", { stream, now: clock.now });

		progress.startItem("a");
		for (let i = 0; i < 1000; i++) progress.addFile(512);
		expect(writes).toHaveLength(1);

		clock.advance(progressIntervalMs);
		progress.addFile(512);
		expect(writes).toHaveLength(2);
	});

	it("clears the line on stop, and only if something was drawn", () => {
		const untouched = fakeStream();
		new Progress("Scanning", { stream: untouched.stream }).stop();
		expect(untouched.writes).toEqual([]);

		const { stream, writes } = fakeStream();
		const progress = new Progress("Scanning", { stream, now: fakeClock().now });
		progress.startItem("a");
		progress.stop();
		expect(writes.at(-1)).toBe(CLEAR_LINE);

		progress.stop();
		expect(writes.filter((w) => w === CLEAR_LINE)).toHaveLength(1);
	});

	it("keeps the line within the terminal width and keeps the end of a long label", () => {
		const columns = 100;
		const { stream, writes } = fakeStream({ columns });
		const progress = new Progress("Scanning", { stream, now: fakeClock().now });
		const label = `${"x".repeat(200)}-end`;

		progress.addItems(2);
		progress.startItem(label);

		const line = (writes.at(-1) ?? "").slice(CLEAR_LINE.length);
		expect(line.length).toBeLessThanOrEqual(columns - 1);
		expect(line.endsWith("-end")).toBe(true);
	});

	it.each([undefined, 0])("falls back to the configured width when columns is %s", (columns) => {
		const { progressFallbackColumns } = resolveConfig();
		const { stream, writes } = fakeStream({ columns });
		const progress = new Progress("Scanning", { stream, now: fakeClock().now });

		progress.startItem("y".repeat(500));

		const line = (writes.at(-1) ?? "").slice(CLEAR_LINE.length);
		expect(line.length).toBe(progressFallbackColumns - 1);
	});
});

describe("withProgress", () => {
	it("returns the result and clears the line", () => {
		const { stream, writes } = fakeStream();
		const result = withProgress(
			"Scanning",
			(progress) => {
				progress.startItem("a");
				return 42;
			},
			{ stream, now: fakeClock().now },
		);

		expect(result).toBe(42);
		expect(writes.at(-1)).toBe(CLEAR_LINE);
	});

	it("clears the line when the work throws", () => {
		const { stream, writes } = fakeStream();

		expect(() =>
			withProgress(
				"Scanning",
				(progress) => {
					progress.startItem("a");
					throw new Error("boom");
				},
				{ stream, now: fakeClock().now },
			),
		).toThrow("boom");
		expect(writes.at(-1)).toBe(CLEAR_LINE);
	});
});
