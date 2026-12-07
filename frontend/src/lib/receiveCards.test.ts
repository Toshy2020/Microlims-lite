import { describe, expect, it } from "vitest";
import {
  cardDetail, cardFields, cardSummary, cardsFromPaste, chosenLocationNames, detectHeader, duplicateCard, formatMonth, guessMapping, isCardPristine,
  monthToDate, newCard, nextCard, parseMonth, parsePasteText, parseServerError, storageText, toReceiveRow, validateCard, visibleErrors,
} from "./receiveCards";
import type { Checklist } from "./types";

const NOW = new Date(2026, 11, 5, 12, 0);

function product(over: Record<string, string> = {}) {
  const c = newCard("FinishedProduct", { causeOfTesting: "Routine", sampledAt: "2026-12-05T07:15", batchLot: "B-1", ...over });
  c.subjectId = 3;
  return c;
}

describe("months", () => {
  it("converts to the first day of the month and back to MM/yyyy", () => {
    expect(monthToDate("2026-11")).toBe("2026-11-01");
    expect(monthToDate("2026-13")).toBeNull();
    expect(monthToDate("")).toBeNull();
    expect(formatMonth("2026-11")).toBe("11/2026");
  });
  it("parses typed months and full dates", () => {
    expect(parseMonth("11/2026")).toBe("2026-11");
    expect(parseMonth("3-2027")).toBe("2027-03");
    expect(parseMonth("2026-11")).toBe("2026-11");
    expect(parseMonth("03/11/2026")).toBe("2026-11");
    expect(parseMonth("2026-11-15")).toBe("2026-11");
    expect(parseMonth("soon")).toBe("soon");
  });
});

describe("card validation", () => {
  it("accepts a complete product card", () => {
    expect(validateCard(product(), NOW)).toEqual({});
  });
  it("requires subject, batch, cause and sampled at for items", () => {
    const c = newCard("RawMaterial");
    expect(Object.keys(validateCard(c, NOW)).sort()).toEqual(["batchLot", "causeOfTesting", "sampledAt", "subject"]);
    expect(validateCard(c, NOW).subject).toBe("Choose a material");
  });
  it("requires previous product and batch for after cleaning, only a group otherwise", () => {
    const ac = newCard("AfterCleaning", { causeOfTesting: "Routine", sampledAt: "2026-12-05T07:15" });
    expect(Object.keys(validateCard(ac, NOW)).sort()).toEqual(["previousBatch", "previousProduct", "subject"]);
    const water = newCard("Water", { causeOfTesting: "Routine", sampledAt: "2026-12-05T07:15" });
    water.subjectId = 1;
    expect(validateCard(water, NOW)).toEqual({});
  });
  it("flags an unmatched pasted name and future or malformed dates", () => {
    const c = product({ sampledAt: "2027-06-01T08:00" });
    c.subjectId = null;
    c.subjectText = "Mystery tablets";
    const e = validateCard(c, NOW);
    expect(e.subject).toContain("Mystery tablets");
    expect(e.sampledAt).toContain("future");
    expect(validateCard(product({ sampledAt: "yesterday" }), NOW).sampledAt).toBe("Enter a valid date and time");
  });
  it("checks months, expiry order and volume", () => {
    expect(validateCard(product({ mfgDate: "2026-11", expDate: "2028-11" }), NOW)).toEqual({});
    expect(validateCard(product({ mfgDate: "2026-11", expDate: "2026-10" }), NOW).expDate).toContain("before");
    expect(validateCard(product({ mfgDate: "11/26" }), NOW).mfgDate).toBe("Use MM/yyyy");
    const w = newCard("Water", { causeOfTesting: "Routine", sampledAt: "2026-12-05T07:15", volume: "abc" });
    w.subjectId = 1;
    expect(validateCard(w, NOW).volume).toBeTruthy();
  });
  it("shows only touched errors until the user submits", () => {
    const c = newCard("FinishedProduct");
    const errors = validateCard(c, NOW);
    expect(Object.keys(visibleErrors(c, errors, false))).toEqual([]);
    c.touched.batchLot = true;
    expect(Object.keys(visibleErrors(c, errors, false))).toEqual(["batchLot"]);
    expect(Object.keys(visibleErrors(c, errors, true)).length).toBe(Object.keys(errors).length);
  });
});

describe("summary lines", () => {
  it("summarises a product like the mockup", () => {
    const c = product({ batchLot: "AZI-2606-009" });
    expect(cardSummary(c, { subjectName: "Azithromycin 250 mg tablets", testCount: 5 })).toBe("Azithromycin 250 mg tablets · Batch AZI-2606-009 · Routine · 5 tests");
    expect(cardDetail(c)).toBe("Batch AZI-2606-009 · Routine");
    expect(cardSummary(c, { subjectName: "X", testCount: 1 })).toContain("1 test");
  });
  it("shows points / rooms / parts, or that they are not chosen yet", () => {
    const w = newCard("Water", { causeOfTesting: "Routine" });
    expect(cardSummary(w, { subjectName: "Water system", locationCount: 3 })).toBe("Water system · Routine · 3 points");
    expect(cardSummary(w, { subjectName: "Water system", locationCount: 0 })).toBe("Water system · Routine · points not chosen yet");
    const ac = newCard("AfterCleaning", { causeOfTesting: "Routine", previousProduct: "Osteocare", previousBatch: "OT-1" });
    expect(cardSummary(ac, { subjectName: "Granulator", locationCount: 1 })).toBe("Granulator · after Osteocare OT-1 · Routine · 1 part");
    expect(cardSummary(newCard("EnvironmentalMonitoring"), { subjectName: "" })).toBe("No department chosen · rooms not chosen yet");
  });
  it("lists the chosen locations and the storage", () => {
    const checklist = { group: {}, locations: [
      { location: { name: "SP101" }, parent: null, tests: [{ limitConfigId: 1 }, { limitConfigId: 2 }] },
      { location: { name: "SP102" }, parent: null, tests: [{ limitConfigId: 3 }] },
    ] } as unknown as Checklist;
    expect(chosenLocationNames(checklist, [2])).toEqual(["SP101"]);
    expect(storageText({ limitConfigIds: [1], storageCondition: "Refrigerator", storageHours: "24" })).toBe("Refrigerator 24 h");
    expect(storageText({ limitConfigIds: [1], storageCondition: "RoomTemperature", storageHours: "" })).toBe("Room temperature");
    expect(storageText(null)).toBe("");
  });
});

describe("cards", () => {
  it("carries cause, sampler and time over to the next card", () => {
    const prev = product({ sampledBy: "A. Hassan" });
    const n = nextCard(prev, "FinishedProduct", "2026-12-05T09:00");
    expect(n.values).toMatchObject({ causeOfTesting: "Routine", sampledBy: "A. Hassan", sampledAt: "2026-12-05T07:15", batchLot: "" });
    expect(n.subjectId).toBeNull();
    expect(isCardPristine(n)).toBe(true);
    expect(isCardPristine(prev)).toBe(false);
  });
  it("duplicates all fields under a new key", () => {
    const c = product({ comments: "x" });
    c.testDefIds = [1, 2];
    const d = duplicateCard(c);
    expect(d.key).not.toBe(c.key);
    expect(d).toMatchObject({ subjectId: 3, testDefIds: [1, 2] });
    expect(d.values.comments).toBe("x");
  });
});

describe("receive rows", () => {
  it("sends item rows with first-of-month dates and chosen tests", () => {
    const c = product({ mfgDate: "2026-11", expDate: "2028-11", quantity: "12" });
    c.testDefIds = [4, 5];
    expect(toReceiveRow(c)).toMatchObject({ itemId: 3, batchLot: "B-1", mfgDate: "2026-11-01", expDate: "2028-11-01", quantity: "12", testDefIds: [4, 5], sampledAt: "2026-12-05T07:15" });
  });
  it("sends water volume as mL, sampling method, points and storage", () => {
    const w = newCard("Water", { causeOfTesting: "Routine", sampledAt: "2026-12-05T07:15", volume: "500", samplingMethod: "Direct tap" });
    w.subjectId = 9;
    w.prep = { limitConfigIds: [1, 2], storageCondition: "Refrigerator", storageHours: "24" };
    expect(toReceiveRow(w)).toMatchObject({ groupId: 9, quantity: "500 mL", samplingMethod: "Direct tap", limitConfigIds: [1, 2], storageCondition: "Refrigerator", storageHours: 24 });
    w.prep = null;
    expect(toReceiveRow(w)).toMatchObject({ limitConfigIds: [], storageCondition: null, storageHours: null });
  });
  it("sends after-cleaning fields", () => {
    const a = newCard("AfterCleaning", { causeOfTesting: "Routine", sampledAt: "2026-12-05T07:15", previousProduct: "P", previousBatch: "B", cleaningDate: "2026-12-04" });
    a.subjectId = 2;
    expect(toReceiveRow(a)).toMatchObject({ groupId: 2, previousProduct: "P", previousBatch: "B", cleaningDate: "2026-12-04" });
  });
  it("maps server errors to the row", () => {
    expect(parseServerError("Row 2: Batch / lot number is required.")).toEqual({ row: 2, text: "Batch / lot number is required." });
    expect(parseServerError("Boom")).toEqual({ row: null, text: "Boom" });
  });
});

describe("paste", () => {
  const fields = cardFields("FinishedProduct");
  it("splits tab separated text and quoted cells", () => {
    expect(parsePasteText("a\tb\r\nc\t\"d\te\"\n\n")).toEqual([["a", "b"], ["c", "d\te"]]);
  });
  it("detects a header row", () => {
    expect(detectHeader([["Product", "Batch", "Cause"], ["X", "B1", "Routine"]], fields)).toBe(true);
    expect(detectHeader([["Osteocare", "B1", "Routine"], ["X", "B2", "Retest"]], fields)).toBe(false);
    expect(detectHeader([["Sampled at", "2026-11-03"], ["x", "y"]], fields)).toBe(false);
  });
  it("guesses the mapping from header text, or from the field order", () => {
    const m = guessMapping(4, ["Batch no.", "Product *", "Weird", "Exp date"], fields);
    expect(m).toEqual(["batchLot", "subject", null, "expDate"]);
    expect(guessMapping(3, null, fields)).toEqual(["subject", "batchLot", "causeOfTesting"]);
    expect(guessMapping(2, ["Batch", "batch lot"], fields)).toEqual(["batchLot", null]);
    expect(guessMapping(13, null, fields).slice(10)).toEqual(["comments", null, null]);
  });
  it("creates one card per row, matching names or codes and flagging the rest", () => {
    const matchSubject = (t: string) => (t.toLowerCase() === "fp-cef-400" ? { id: 7, category: "FinishedProduct" as const } : null);
    const cards = cardsFromPaste(
      [["FP-CEF-400", "B-9", "03/11/2026 14:05", "11/2026", "11.2028"], ["Unknown", "B-10", "2026-11-04", "", ""]],
      ["subject", "batchLot", "sampledAt", "mfgDate", "expDate"], { category: "FinishedProduct", matchSubject, nameOf: () => "", now: "2026-12-05T09:00" });
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({ subjectId: 7, expanded: false });
    expect(cards[0].values).toMatchObject({ batchLot: "B-9", sampledAt: "2026-11-03T14:05", mfgDate: "2026-11", expDate: "2028-11", causeOfTesting: "Routine" });
    expect(validateCard(cards[0], NOW)).toEqual({});
    expect(cards[1]).toMatchObject({ subjectId: null, subjectText: "Unknown" });
    expect(validateCard(cards[1], NOW).subject).toContain("Unknown");
  });
  it("sets raw or packaging from the matched item and strips the mL unit from volumes", () => {
    const cards = cardsFromPaste([["Foil", "B1"]], ["subject", "batchLot"],
      { category: "RawMaterial", matchSubject: () => ({ id: 2, category: "PackagingMaterial" }), nameOf: () => "", now: "2026-12-05T09:00" });
    expect(cards[0].category).toBe("PackagingMaterial");
    const w = cardsFromPaste([["PW", "500 mL"]], ["subject", "volume"], { category: "Water", matchSubject: () => ({ id: 1, category: "Water" }), nameOf: () => "", now: "x" });
    expect(w[0].values.volume).toBe("500");
  });
});
