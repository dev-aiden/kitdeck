import { expect, it } from "vitest";
import { stillPending } from "../sentMessages";

const turn = (at: string, prompt: string) => ({ at, prompt });
const first = turn("1", "fix it");

it("shows a message until the record has it", () => {
  const sent = [{ text: "and the  tests", after: "1", waiting: true }];
  expect(stillPending(sent, [first])).toEqual(sent);
  expect(stillPending(sent, [first, turn("2", "something typed in the terminal")])).toEqual(sent);
  expect(stillPending(sent, [first, turn("2", "and the tests")])).toEqual([]);
});

it("does not take an older turn with the same words for it", () => {
  const sent = [{ text: "fix it", after: "1", waiting: true }];
  expect(stillPending(sent, [first])).toEqual(sent);
});

it("lets any new turn replace a message to a free agent", () => {
  expect(stillPending([{ text: "/review", after: "1", waiting: false }], [first, turn("2", "Review the code")])).toEqual([]);
});
