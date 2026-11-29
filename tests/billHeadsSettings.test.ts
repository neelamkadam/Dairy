import { describe, it, expect } from "vitest";
import {
  billHeadsChange,
  draftError,
  draftOf,
  movedPriority,
  variesKeys,
} from "@/pages/Settings/billHeadsSettings";
import { parseBillHeadConfig, DEFAULT_PRIORITY } from "@/utils/billHeads";

const config = (raw: any = {}) => parseBillHeadConfig(raw);

describe("Bill Heads settings draft", () => {
  it("starts from the VLC's configuration, default names filled in", () => {
    const draft = draftOf(config({
      heads: { awshad: { enabled: true, labels: { en: "Medicine" } }, seva_shulak: { enabled: true, default_amount: 15 } },
    }));
    expect(draft.heads.awshad.enabled).toBe(true);
    expect(draft.heads.awshad.labels).toEqual({ en: "Medicine", mr: "औषध", hi: "औषधि" });
    expect(draft.heads.other3.enabled).toBe(false);
    expect(draft.sevaAmount).toBe("15");
    expect(draft.priority).toEqual(DEFAULT_PRIORITY);
  });
});

describe("Bill Heads settings change", () => {
  it("sends nothing when nothing was touched", () => {
    expect(billHeadsChange(draftOf(config()), new Set())).toEqual({});
  });

  it("sends only the touched settings", () => {
    const draft = draftOf(config());
    draft.heads.other3.enabled = true;
    draft.heads.awshad.enabled = true; // changed but not touched: not sent
    draft.heads.pashu_vima.labels.mr = "  विमा  ";
    draft.sevaAmount = "12.345";
    const change = billHeadsChange(draft, new Set([
      "other3.enabled", "pashu_vima.labels.mr", "seva_shulak.default_amount",
    ]));
    expect(change).toEqual({
      heads: {
        other3: { enabled: true },
        pashu_vima: { labels: { mr: "विमा" } },
        seva_shulak: { default_amount: 12.35 },
      },
    });
    expect(change.priority).toBeUndefined();
  });

  it("an emptied name goes as null so the server uses the head's own name", () => {
    const draft = draftOf(config({ heads: { other3: { labels: { en: "Milk Can" } } } }));
    draft.heads.other3.labels.en = "   ";
    expect(billHeadsChange(draft, new Set(["other3.labels.en"]))).toEqual({
      heads: { other3: { labels: { en: null } } },
    });
  });

  it("sends the whole order once it is moved", () => {
    const draft = draftOf(config());
    draft.priority = movedPriority(draft.priority, 5, "up"); // awshad above other3
    const change = billHeadsChange(draft, new Set(["priority"]));
    expect(change.priority).toEqual(["cattlefeed", "advance", "other1", "other2", "awshad", "other3", "pashu_vima"]);
  });
});

describe("Bill Heads settings checks", () => {
  it("accepts the defaults", () => {
    expect(draftError(draftOf(config()))).toBeNull();
  });

  it("refuses a bad Seva Shulak amount", () => {
    for (const bad of ["", "-1", "abc", "1000001"]) {
      const draft = draftOf(config());
      draft.sevaAmount = bad;
      expect(draftError(draft)).toMatch(/Seva Shulak amount/);
    }
  });

  it("refuses a name over 60 characters", () => {
    const draft = draftOf(config());
    draft.heads.awshad.labels.hi = "x".repeat(61);
    expect(draftError(draft)).toMatch(/at most 60/);
  });
});

describe("Bill Heads settings across VLCs", () => {
  it("marks the settings that differ", () => {
    const a = config({ heads: { other3: { enabled: true }, seva_shulak: { enabled: true, default_amount: 10 } } });
    const b = config({ heads: { other3: { enabled: true }, seva_shulak: { enabled: true, default_amount: 20 } }, priority: ["advance"] });
    const varies = variesKeys([a, b]);
    expect(varies.has("seva_shulak.default_amount")).toBe(true);
    expect(varies.has("priority")).toBe(true);
    expect(varies.has("other3.enabled")).toBe(false);
    expect(varies.has("awshad.labels.en")).toBe(false);
  });

  it("marks nothing for one VLC", () => {
    expect(variesKeys([config({ priority: ["advance"] })]).size).toBe(0);
  });
});

describe("Deduction order moves", () => {
  it("moves a head and leaves the ends alone", () => {
    const order = [...DEFAULT_PRIORITY];
    expect(movedPriority(order, 0, "up")).toBe(order);
    expect(movedPriority(order, order.length - 1, "down")).toBe(order);
    expect(movedPriority(order, 0, "down").slice(0, 2)).toEqual(["advance", "cattlefeed"]);
  });
});
