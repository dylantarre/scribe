import assert from "node:assert/strict";
import test from "node:test";

import {
  buildEditorialSplitDecision,
  buildTranscriptPublicationSections,
  mergeEditorialSentenceContinuations,
  wrapTranscriptDeliveryHtml,
  type EditorialTranscriptBlock,
} from "../src/transcript_editorial.ts";

function words(count: number) {
  return Array.from({ length: count }, (_, index) => `word${index}`).join(" ");
}

test("splits a coherent main argument from substantive livestream chat", () => {
  const blocks: EditorialTranscriptBlock[] = [
    { text: words(100), editorialRole: "main_argument" },
    { text: words(90), editorialRole: "main_argument", delivery: "hypothetical_voice" },
    { text: words(70), editorialRole: "source_quote" },
    { text: words(180), editorialRole: "chat_interaction" },
    { text: words(90), editorialRole: "tangent" },
  ];

  const decision = buildEditorialSplitDecision(blocks, {
    enabled: true,
    eligible: true,
    classificationComplete: true,
  });

  assert.equal(decision.split, true);
  assert.equal(decision.reason, "coherent_public_argument_with_chat_cut");
  assert.deepEqual(decision.publicBlockIndexes, [0, 1, 2]);
  assert.deepEqual(decision.hiddenBlockIndexes, [3, 4]);
  assert.equal(decision.publicWords, 260);
  assert.equal(decision.chatWords, 180);
});

test("does not split when the paid transcript would only hide a small tail", () => {
  const blocks: EditorialTranscriptBlock[] = [
    { text: words(900), editorialRole: "main_argument" },
    { text: words(800), editorialRole: "main_argument" },
    { text: words(798), editorialRole: "main_argument" },
    { text: words(51), editorialRole: "chat_interaction" },
    { text: words(98), editorialRole: "housekeeping" },
  ];

  const decision = buildEditorialSplitDecision(blocks, {
    enabled: true,
    eligible: true,
    classificationComplete: true,
  });

  assert.equal(decision.split, false);
  assert.equal(decision.reason, "hidden_word_count_below_minimum");
  assert.equal(decision.publicWords, 2498);
  assert.equal(decision.hiddenWords, 149);
  assert.equal(decision.chatWords, 51);
});

test("fails open when any block is unclassified", () => {
  const blocks: EditorialTranscriptBlock[] = [
    { text: words(180), editorialRole: "main_argument" },
    { text: words(100), editorialRole: "source_quote" },
    { text: words(50) },
  ];

  const decision = buildEditorialSplitDecision(blocks, {
    enabled: true,
    eligible: true,
    classificationComplete: false,
  });

  assert.equal(decision.split, false);
  assert.equal(decision.reason, "classification_incomplete");
});

test("does not paywall an ordinary edited video without substantive chat", () => {
  const blocks: EditorialTranscriptBlock[] = [
    { text: words(140), editorialRole: "main_argument" },
    { text: words(120), editorialRole: "main_argument" },
    { text: words(80), editorialRole: "source_quote" },
    { text: words(300), editorialRole: "tangent" },
  ];

  const decision = buildEditorialSplitDecision(blocks, {
    enabled: true,
    eligible: true,
    classificationComplete: true,
  });

  assert.equal(decision.split, false);
  assert.equal(decision.reason, "chat_word_count_below_minimum");
});

test("renders an imagined counterargument in italics without a blockquote", () => {
  assert.equal(
    wrapTranscriptDeliveryHtml("hypothetical_voice", "How are we going to limit that category?"),
    "<em>How are we going to limit that category?</em>",
  );
  assert.equal(wrapTranscriptDeliveryHtml("direct", "Anthony's direct argument."), "Anthony's direct argument.");
});

test("builds a native Ghost public preview followed by the complete transcript", () => {
  const publication = buildTranscriptPublicationSections({
    embedHtml: "<figure>video</figure>",
    watchLinkHtml: "<p>watch</p>",
    publicTranscriptHtml: "<p>main argument</p>",
    fullTranscriptHtml: "<p>main argument</p><p>chat</p>",
    split: true,
  });

  assert.equal(publication.visibility, "paid");
  assert.match(publication.html, /<h2>Main argument<\/h2>/);
  assert.match(publication.html, /<p>main argument<\/p>\n\n<!--members-only-->\n\n<h2>Full transcript<\/h2>/);
  assert.match(publication.html, /<p>main argument<\/p><p>chat<\/p>$/);
});

test("fails open to a public complete transcript when no validated preview exists", () => {
  const publication = buildTranscriptPublicationSections({
    embedHtml: "<figure>video</figure>",
    watchLinkHtml: "<p>watch</p>",
    fullTranscriptHtml: "<p>complete transcript</p>",
    split: true,
  });

  assert.equal(publication.visibility, "public");
  assert.doesNotMatch(publication.html, /members-only/);
  assert.match(publication.html, /<p>complete transcript<\/p>$/);
});

test("repairs an editorial classification boundary inside one spoken sentence", () => {
  const merged = mergeEditorialSentenceContinuations([
    {
      text: "The first half of one sentence",
      delivery: "hypothetical_voice" as const,
      editorialRole: "chat_interaction" as const,
      confidence: 0.92,
      start: "00:01.000",
    },
    {
      text: "continues into the main argument.",
      delivery: "direct" as const,
      editorialRole: "main_argument" as const,
      confidence: 0.81,
      end: "00:05.000",
    },
  ], (previous) => !/[.!?][\"')\]]?$/.test(previous.text));

  assert.deepEqual(merged, [{
    text: "The first half of one sentence continues into the main argument.",
    delivery: "direct",
    editorialRole: "main_argument",
    confidence: 0.81,
    start: "00:01.000",
    end: "00:05.000",
  }]);
});
