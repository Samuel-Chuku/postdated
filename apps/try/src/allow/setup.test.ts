import { expect, it } from "vitest";
import { commands, instructions } from "./setup.ts";

it("comments are safe to paste in any shell, and every other line is a command", () => {
  for (const more of [false, true])
    for (const l of commands(more).split("\n").filter(Boolean)) expect(l.startsWith("#") ? /^#[\w\s.,]*$/.test(l) : /^(git|cd|pnpm|claude) /.test(l), l).toBe(true);
});

it("only another agent gets a name", () => {
  expect(commands(false) + instructions(false)).not.toMatch(/--name|POSTDATED_AGENT/);
  for (const text of [commands(true), instructions(true)]) expect(text).toMatch(/--name[\s\S]*POSTDATED_AGENT=/);
});
