import assert from "node:assert/strict";
import test from "node:test";
import {
  correctSectionBoundaries,
  correctionSections,
  sectionPromptContext,
  wholeTranscriptEdits,
} from "../src/transcript_correction_sections.ts";

test("a short transcript keeps the exact original prompt and UTF-16 range", () => {
  const text = "  🎵 They’re playing Gíslí and 森 tonight.\n";
  const [section] = correctionSections(text, 4500);
  assert.deepEqual(section, { start: 0, end: text.length, words: 6, before: "", after: "" });
  assert.equal(sectionPromptContext(section), "");
});

test("long videos cover every character exactly once, with bounded passages and adjacent reading context", () => {
  const paragraph = "🎵 A recording by Björk and Jean-Michel with Esmé’s choir.\r\n\r\n";
  const text = "  " + paragraph.repeat(620);
  const sections = correctionSections(text, 4500);
  assert.equal(sections.map((s) => text.slice(s.start, s.end)).join(""), text);
  assert.equal(
    sections.reduce((n, s) => n + s.words, 0),
    620 * 10,
  );
  assert.ok(sections.every((s) => s.words > 0 && s.words <= 1000));
  assert.ok(sections.every((s, i) => i === 0 || s.start === sections[i - 1].end));
  assert.ok(
    sections.slice(1).every((s) => s.before.length <= 300 && text.slice(0, s.start).endsWith(s.before)),
  );
  assert.ok(
    sections.slice(0, -1).every((s) => s.after.length <= 300 && text.slice(s.end).startsWith(s.after)),
  );
  assert.ok(sections.slice(1).every((s) => text.slice(s.start - 4, s.start) === "\r\n\r\n"));
});

test("keeps maximum sizes for single-run prose and exact empty input", () => {
  assert.equal(correctionSections("", 5)[0].end, 0);
  const text = "z ".repeat(29) + "z";
  const parts = correctionSections(text, 5);
  assert.deepEqual(
    parts.map((p) => p.words),
    [5, 5, 5, 5, 5, 5],
  );
  assert.equal(parts.map((p) => text.slice(p.start, p.end)).join(""), text);
});

test("multi-section audit offsets use each correction stage's own input lengths", () => {
  const edits = wholeTranscriptEdits([
    { inputLength: 14, applied: [{ offset: 2, find: "A" }] },
    { inputLength: 9, applied: [{ offset: 3, find: "B" }] },
  ]);
  assert.deepEqual(edits, [
    { offset: 2, find: "A", section: 1 },
    { offset: 17, find: "B", section: 2 },
  ]);
  assert.deepEqual(wholeTranscriptEdits([{ inputLength: 14, applied: [{ offset: 2, find: "A" }] }]), [
    { offset: 2, find: "A" },
  ]);
});

test("only corrections verified using both sides may cross a section boundary", () => {
  const parts = ["🎷 Heard Nigh ", "Song by Vera. Stay Rill."];
  const verify = (s: string) => ({
    applied: [
      ["Nigh Song", "Night Song"],
      ["Rill", "Rillz"],
    ]
      .filter(([name]) => s.includes(name))
      .map(([find, replace]) => ({ offset: s.indexOf(find), find, replace })),
  });
  const result = correctSectionBoundaries(parts, verify);
  assert.deepEqual(result.applied, [
    { offset: parts.join("").indexOf("Nigh Song"), find: "Nigh Song", replace: "Night Song" },
  ]);
  assert.equal(result.text, "🎷 Heard Night Song by Vera. Stay Rill.");
});
