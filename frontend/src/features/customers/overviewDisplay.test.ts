import { describe, expect, it } from "vitest";
import { barWidth, deltaText, describeOverviewWindow, insightTexts, metricDelta, metricValue, sparkSegments, tierNetText } from "./overviewDisplay";
import type { CustomerOverviewData, OverviewLensData } from "../../types";

const lens = (patch: Partial<OverviewLensData> = {}): OverviewLensData => ({
  customers: { value: 1200, new: 35 },
  active: { value: 400, delta: 6.2 },
  basket: { value: 3_850_000, delta: -2.3 },
  repeat: { value: 31.4, delta: 1.8 },
  spark: { customers: [], active: [], basket: [], repeat: [] },
  ...patch,
});

describe("customer overview formatting", () => {
  it("formats values in Persian digits with the reference units", () => {
    expect(metricValue("customers", 199266)).toBe("۱۹۹٬۲۶۶");
    expect(metricValue("basket", 3_850_000)).toBe("۳٬۸۵۰");
    expect(metricValue("repeat", 31.4)).toBe("۳۱٪");
    expect(metricValue("active", null)).toBe("—");
  });

  it("shows ▲/▼ percent, percentage points for repeat, and new buyers for customers", () => {
    expect(deltaText(6.2)).toBe("▲ ۶٫۲٪");
    expect(deltaText(-12.2)).toBe("▼ ۱۲٫۲٪");
    expect(metricDelta("repeat", lens())).toEqual({ text: "▲ ۱٫۸ واحد", up: true, title: "" });
    expect(metricDelta("customers", lens())).toEqual({ text: "+۳۵ جدید", up: true, title: "" });
    expect(metricDelta("active", lens({ active: { value: 3, delta: null } }))).toEqual({
      text: "—",
      up: null,
      title: "داده مقایسه کافی نیست",
    });
  });

  it("draws the sparkline oldest-left and breaks it on missing buckets", () => {
    const [first, second] = sparkSegments([null, 1, 2, null, 4, 5]);
    expect(first.startsWith("20.4,31.0")).toBe(true);
    expect(second.endsWith("94.0,3.0")).toBe(true);
    expect(sparkSegments([null, null])).toEqual([]);
  });

  it("sizes bars and tier deltas like the reference", () => {
    expect(barWidth(5, 1000)).toBe(2);
    expect(barWidth(500, 1000)).toBe(50);
    expect(barWidth(null, 1000)).toBe(0);
    expect(tierNetText(-18)).toBe("−۱۸");
    expect(tierNetText(310)).toBe("+۳۱۰");
  });

  it("builds the three insight sentences and skips missing ones", () => {
    const data = {
      insights: {
        best_active: { lens: "gorgan", delta: 18.7 },
        worst_active: { lens: "digipay", delta: -12.2 },
        top_tier: null,
      },
    } as unknown as CustomerOverviewData;
    expect(insightTexts(data).map((row) => row.text)).toEqual([
      "بیشترین رشد خریدار فعال: گرگان ▲ ۱۸٫۷٪",
      "بیشترین افت خریدار فعال: دیجی‌پی ▼ ۱۲٫۲٪",
    ]);
  });

  it("formats overview window and comparison labels in Persian digits", () => {
    expect(
      describeOverviewWindow({
        window: { start: "2026-10-23", end: "2026-11-21", start_jalali: "1405/08/01", end_jalali: "1405/08/30" },
        compare: "prev",
        compare_window: { start: "2026-09-23", end: "2026-10-22", start_jalali: "1405/07/01", end_jalali: "1405/07/30" },
      }),
    ).toBe("۱۴۰۵/۰۸/۰۱ تا ۱۴۰۵/۰۸/۳۰ · در برابر ۱۴۰۵/۰۷/۰۱ تا ۱۴۰۵/۰۷/۳۰ (دوره قبل)");
    expect(
      describeOverviewWindow({
        window: { start: "2026-10-23", end: "2026-10-23", start_jalali: "1405/08/01", end_jalali: "1405/08/01" },
        compare: "none",
        compare_window: null,
      }),
    ).toBe("۱۴۰۵/۰۸/۰۱ · بدون مقایسه");
  });
});
