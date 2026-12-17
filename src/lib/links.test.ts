import { describe, expect, it } from "vitest";
import { hasLink, splitLinks } from "./links";

describe("splitLinks", () => {
  it("finds links in the middle of a note", () => {
    expect(splitLinks("See https://zillow.com/homes/123 for photos")).toEqual([
      { text: "See " }, { text: "https://zillow.com/homes/123", href: "https://zillow.com/homes/123" }, { text: " for photos" },
    ]);
  });
  it("leaves trailing punctuation out and opens www links as https", () => {
    expect(splitLinks("Docs at www.docusign.com/abc.")).toEqual([{ text: "Docs at " }, { text: "www.docusign.com/abc", href: "https://www.docusign.com/abc" }, { text: "." }]);
    expect(splitLinks("(see https://a.com/x)")).toEqual([{ text: "(see " }, { text: "https://a.com/x", href: "https://a.com/x" }, { text: ")" }]);
    expect(splitLinks("https://en.wikipedia.org/wiki/Foo_(bar)")[0].href).toBe("https://en.wikipedia.org/wiki/Foo_(bar)");
  });
  it("handles several links, none, and lookalikes", () => {
    expect(splitLinks("a http://x.com b https://y.com").filter((p) => p.href).map((p) => p.href)).toEqual(["http://x.com", "https://y.com"]);
    expect(splitLinks("No links here")).toEqual([{ text: "No links here" }]);
    expect(splitLinks("")).toEqual([]);
    expect(hasLink("javascript:alert(1) or ftp://x")).toBe(false);
    expect(hasLink("email me at sam@www.com")).toBe(false);
  });
});
