import { describe, expect, it } from "vitest";
import { renderTemplate } from "./template";

const fields = { Front: "soru", Back: "cevap", Extra: "<br>", Text: "{{c1::a}}" };

describe("renderTemplate", () => {
  it("fills fields, FrontSide and conditionals", () => {
    expect(renderTemplate("{{FrontSide}}|{{Back}}|{{#Front}}var{{/Front}}{{#Extra}}gizli{{/Extra}}{{^Extra}}yok{{/Extra}}{{Bilinmeyen}}", { fields, frontSide: "ön" }))
      .toBe("ön|cevap|varyok");
  });

  it("applies cloze, text, type and hint filters", () => {
    expect(renderTemplate("{{cloze:Text}}", { fields, cloze: (raw) => `[${raw}]` })).toBe("[{{c1::a}}]");
    expect(renderTemplate("{{text:Front}}{{type:Back}}{{hint:Back}}", { fields: { ...fields, Front: "<b>x</b>" } })).toBe("xcevap");
  });
});

it("does not see inherited keys as fields", () => {
  expect(renderTemplate("{{#constructor}}x{{/constructor}}{{toString}}{{valueOf}}y", { fields })).toBe("y");
});
