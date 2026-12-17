import { describe, expect, it } from "vitest";
import { withTemplateFiles } from "./templateFiles";

const f = (key: string) => ({ key, name: `${key}.pdf`, size: 10, type: "application/pdf" });

describe("withTemplateFiles", () => {
  it("adds the template's files to files already attached", () => {
    expect(withTemplateFiles([f("mine")], [], [f("t1")]).map((x) => x.key)).toEqual(["mine", "t1"]);
  });
  it("swaps the last template's files for the new one's, keeping your own", () => {
    expect(withTemplateFiles([f("mine"), f("t1")], ["t1"], [f("t2")]).map((x) => x.key)).toEqual(["mine", "t2"]);
  });
  it("picking the same template again doesn't double up", () => {
    expect(withTemplateFiles([f("t1")], ["t1"], [f("t1")]).map((x) => x.key)).toEqual(["t1"]);
  });
  it("a template with no files removes the last template's", () => {
    expect(withTemplateFiles([f("mine"), f("t1")], ["t1"], []).map((x) => x.key)).toEqual(["mine"]);
  });
});
