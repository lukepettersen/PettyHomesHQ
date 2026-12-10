import { describe, expect, it } from "vitest";
import { matchScore, suggest } from "./referrals";

describe("referral matching", () => {
  it("scores names", () => {
    expect(matchScore("Jack Murphy", "jack murphy")).toBe(100);
    expect(matchScore("Megan & Devin Morris", "Devin and Megan Morris")).toBe(90);
    expect(matchScore("AJ Gimme", "AJ & Sarah Gimme")).toBe(70);
    expect(matchScore("Lane O'Donnell & Sam Chute", "Lane ODonnell")).toBe(60);
    expect(matchScore("Ben Hanson", "Ben Smith")).toBe(0);
    expect(matchScore("Ben", "Ben Smith")).toBe(0); // a first name alone is too loose
  });

  it("suggests only a clear winner, never the person themselves", () => {
    const people = [{ id: "1", name: "AJ Gimme" }, { id: "2", name: "AJ & Sarah Gimme" }, { id: "3", name: "Jack Murphy" }, { id: "4", name: "Jack Murphy" }];
    expect(suggest("AJ Gimme", people).suggested).toEqual({ id: "1", name: "AJ Gimme" });
    expect(suggest("Jack Murphy", people).suggested).toBeNull(); // two contacts with that name
    expect(suggest("Jack Murphy", people).matches).toHaveLength(2);
    expect(suggest("AJ Gimme", people, "1").suggested).toEqual({ id: "2", name: "AJ & Sarah Gimme" });
  });
});
