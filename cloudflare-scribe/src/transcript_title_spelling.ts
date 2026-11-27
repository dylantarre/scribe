// Audio can render an official spelling with different spaces or a spoken
// "and". A catalog title alone cannot add or remove a determiner or conjunction.
const functionWords = new Set(
  "a an the this that these those my your his her its our their some any each every both either neither and or but nor".split(
    " ",
  ),
);

function spokenTitleTokens(value: string): string[] {
  return (
    value
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[‘’]/g, "'")
      .replace(/&/g, " and ")
      .replace(/'n'|\bn'(?=[\p{L}])|'n\b/gu, " and ")
      .match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) || []
  );
}

export function changesSpokenTitleWords(heard: string, credited: string) {
  const source = spokenTitleTokens(heard),
    target = spokenTitleTokens(credited);
  if (source.join("") === target.join("")) return false;
  const functional = (words: string[]) => words.filter((w) => functionWords.has(w)).join(" ");
  if (functional(source) === functional(target)) return false;
  // A misheard initial syllable can be split into "a" plus a complete
  // word. Preserve it only when the single credited word still sounds
  // that syllable and contains the complete adjoining word.
  if (
    source.length === 2 &&
    source[0] === "a" &&
    source[1].length >= 4 &&
    target.length === 1 &&
    /^[aeiou]/.test(target[0]) &&
    target[0].slice(1).startsWith(source[1]) &&
    target[0].length - source[1].length <= 2
  )
    return false;
  return true;
}

export function presentationOnlyTitleDifference(heard: string, credited: string) {
  return spokenTitleTokens(heard).join(" ") === spokenTitleTokens(credited).join(" ");
}
