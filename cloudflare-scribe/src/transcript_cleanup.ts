export interface TranscriptCommaRepairResult {
  text: string;
  replacements: Record<string, number>;
}

type Replacement = string | ((match: string, ...captures: string[]) => string);

export function repairRogueTranscriptCommas(text: string): TranscriptCommaRepairResult {
  let next = text;
  const replacements: Record<string, number> = {};

  next = replaceCounted(
    next,
    "rogue_comma_after_coordinator",
    /\b(and|but|or|so|because),\s+(?=[A-Za-z])/gi,
    "$1 ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_after_subordinator",
    /\b(if|although|while|when|whenever|unless|until|since|whether),\s+(?=(?:I|you|he|she|it|we|they|there|this|that|these|those|a|an|the|my|your|his|her|our|their)\b)/gi,
    "$1 ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_after_kind_sort_of",
    /\b(kind|sort) of,\s+(?!(?:I mean|I guess|I don't know|you know|for example|for instance|in a way|at least|if anything|though|however)\b)(?=[A-Za-z])/gi,
    "$1 of ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_after_auxiliary",
    /\b(am|is|are|was|were|be|been|being|have|has|had|do|does|did|can|could|will|would|should|may|might|must|it's|that's),\s+(?=(?:just|really|actually|basically|kind of|sort of|somewhat|pretty|super|very|still|already|also|even|only|probably|maybe|definitely|certainly|clearly|seemingly|apparently|finally|ultimately|not|never|no longer|going|trying|doing|making|getting|having|being|coming|included)\b)/gi,
    "$1 ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_after_existential",
    /\b(there(?:'s| is| are| was| were)),\s+(?=(?:no|not|a|an|the|this|that|some|any|more|little|room|far)\b)/gi,
    "$1 ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_after_feel_like",
    /\b(feel|feels|felt|look|looks|looked|sound|sounds|sounded|seem|seems|seemed) like,\s+(?=(?:a|an|the|this|that|these|those|I|you|he|she|it|we|they|there)\b)/gi,
    "$1 like ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_between_adverb_and_verb",
    /\b(really|actually|basically|simply|literally|just),\s+(?=(?:be|being|been|have|having|do|doing|make|making|get|getting|go|going|come|coming|see|seeing|say|saying|think|thinking|feel|feeling|look|looking|sound|sounding|seem|seeming|enjoy|appreciate|appreciating|recognize|remember|recall|understand|know|like|love|hate|want|need|try|trying|bring|bringing|hit|hitting|drop|dropping|write|writing|read|reading|listen|listening|watch|watching|work|working|play|playing|sing|singing|perform|performing|create|creating|call|calling|become|becoming)\b)/gi,
    "$1 ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_after_determiner",
    /\b(a|an|the|this|these|those|my|your|his|her|our|their),\s+(?=(?:really|very|pretty|kind of|sort of|somewhat|super|good|great|bad|new|old|first|last|big|small)\b)/gi,
    "$1 ",
    replacements,
  );
  // Restrict the repair to a grammatical phrase. A dangling preposition
  // ("the band I grew up with, the ...") can legitimately end a clause.
  next = replaceCounted(
    next,
    "rogue_comma_inside_prepositional_phrase",
    /\b(in terms of|(?:idea|length|version|iteration|handful|use|sound) of|(?:as opposed|when it comes|closer|speaks?|callback) to|(?:away|comes?|coming) from|in touch with),[ \t]+(?=(?:the|an?|my|your|his|her|their|our|those|these)\s+[\p{L}\p{N}])/giu,
    "$1 ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_before_music_noun",
    /\b(the|The|an?|An?),[ \t]+(?=(?:vocals?|lyrics?|guitars?|melod(?:y|ies)|chorus|albums?|records?|songs?|tracks?|production|instrumentals?|project|remix|band|songwriting|bassline)\b)/g,
    "$1 ",
    replacements,
  );
  next = replaceRelativeWordCommas(next, replacements);
  next = replaceCounted(
    next,
    "rogue_comma_between_subject_and_predicate",
    /\b(record|album|track|song|project|production|instrumental|voice|vocals|writing|songwriting|band|artist|artists|he|she|it|they|we|I|you|this|that|these|those),\s+(?=(?:am|is|are|was|were|has|have|had|does|do|did|can|could|will|would|should|seems|feels|sounds|looks|comes|goes|makes|gets)\b)/gi,
    "$1 ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_between_verb_and_object",
    /\b(have|has|had|need|needs|needed|want|wants|wanted|get|gets|got|make|makes|made|take|takes|took|give|gives|gave|bring|brings|brought|see|sees|saw|hear|hears|heard|enjoy|enjoys|enjoyed|appreciate|appreciates|appreciated|recognize|recognizes|recognized|remember|remembers|remembered|consider|considers|considered|mention|mentions|mentioned|discuss|discusses|discussed|address|addresses|addressed|cover|covers|covered|review|reviews|reviewed|rate|rates|rated|rank|ranks|ranked|call|calls|called|feature|features|featured),\s+(?=(?:a|an|the|this|that|these|those|my|your|his|her|our|their|some|any|no|what|how|number)\b)/gi,
    "$1 ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_after_selected_preposition",
    /\b(about|after|at|before|between|by|for|from|in|into|of|off|on|over|through|to|under|with|without),\s+(?=(?:just|kind of|sort of)\b)/gi,
    "$1 ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_after_infinitive_to",
    /\bto,\s+(?=(?:be|have|do|focus|paint|write|read|listen|watch|make|get|go|come|see|say|think|feel|look|sound|enjoy|appreciate|recognize|remember|understand|know|like|love|hate|want|need|try|bring|hit|drop|work|play|sing|perform|create|call|become)\b)/gi,
    "to ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_after_transitive_phrase",
    /\b(bringing in|bring in|brought in|going for|go for|went for|eke out|eking out|thinking more about),\s+(?=(?:a|an|the|these|those|this|that|some|where|what|why|how)\b)/gi,
    "$1 ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_after_copula",
    /\b(is|it's|that's),\s+(?=(?:a|an|the|this|that|some|room|far|little|more)\b)/gi,
    "$1 ",
    replacements,
  );
  next = replaceCounted(next, "rogue_comma_in_as_for", /\bAs,\s+for\b/g, "As for", replacements);
  next = replaceCounted(next, "rogue_comma_after_given_that", /\bgiven that,\s+/gi, "given that ", replacements);
  next = replaceCounted(
    next,
    "rogue_comma_after_back_to",
    /\b(circle|circles|circled|circling|come|comes|came|coming|go|goes|went|going|refer|refers|referred|referring) back to,\s+/gi,
    "$1 back to ",
    replacements,
  );
  next = replaceCounted(
    next,
    "rogue_comma_after_off_of_determiner",
    /\b(off of (?:this|that|the)),\s+(?=[A-Z0-9])/g,
    "$1 ",
    replacements,
  );

  return { text: next, replacements };
}

export function detectRogueTranscriptCommaRules(text: string) {
  return Object.keys(repairRogueTranscriptCommas(text).replacements);
}

function replaceRelativeWordCommas(text: string, replacements: Record<string, number>) {
  const parentheticalStart = /^(?:again|of course|at first glance|in theory|frankly|by comparison|for me|to me|in my opinion|throughout\b|despite\b|as\b|over on\b|of all\b|I think\b|I guess\b|you know\b|if anything\b)/i;
  let count = 0;
  const next = text.replace(/\b(that|which|who|where|when),\s+/gi, (match, relative: string, offset: number, input: string) => {
    const preceding = input.slice(Math.max(0, offset - 48), offset);
    if (relative.toLowerCase() === "that") {
      const demonstrativeCue = /\b(?:for|about|with|from|to|of|on|at|by|after|before|under|over|through|against|without|within|like|than|as|beyond|doing|following|despite|notwithstanding)\s+$/i.test(preceding) ||
        /\bhaving said\s+$/i.test(preceding);
      if (demonstrativeCue) return match;
    }
    const following = input.slice(offset + match.length, offset + match.length + 140);
    const parenthetical = following.match(parentheticalStart);
    if (parenthetical) {
      const closingComma = following.indexOf(",", parenthetical[0].length);
      if (closingComma >= 0) return match;
    }
    count += 1;
    return `${relative} `;
  });
  if (count) replacements.rogue_comma_after_relative_word = count;
  return next;
}

function replaceCounted(
  text: string,
  key: string,
  pattern: RegExp,
  replacement: Replacement,
  replacements: Record<string, number>,
) {
  let count = 0;
  const next = text.replace(pattern, (...args: unknown[]) => {
    count += 1;
    if (typeof replacement === "string") {
      return replacement.replace(/\$(\d+)/g, (_match, index: string) => String(args[Number(index)] || ""));
    }
    const offsetIndex = args.findIndex((arg, index) => index > 0 && typeof arg === "number");
    const captures = (offsetIndex > 1 ? args.slice(1, offsetIndex) : args.slice(1, -2)).map((arg) => String(arg || ""));
    return replacement(String(args[0] || ""), ...captures);
  });
  if (count) replacements[key] = (replacements[key] || 0) + count;
  return next;
}
