// Whitespace for JS, to align with Rust's split_whitespace
const word_separators = /[^\S\uFEFF]+/g;

export const calculate_excerpt_region = (
  word_positions: PagefindWordLocation[],
  excerpt_length: number,
): number => {
  if (word_positions.length === 0) {
    return 0;
  }

  let words: number[] = [];
  for (const word of word_positions) {
    words[word.location] = words[word.location] || 0;
    words[word.location] += word.balanced_score;
  }

  if (words.length <= excerpt_length) {
    return 0;
  }

  let densest = words
    .slice(0, excerpt_length)
    .reduce((partialSum, a) => partialSum + a, 0);
  let working_sum = densest;
  let densest_at: number[] = [0];

  for (let i = 0; i < words.length; i++) {
    const boundary = i + excerpt_length;
    working_sum += (words[boundary] ?? 0) - (words[i] ?? 0);
    if (working_sum > densest) {
      densest = working_sum;
      densest_at = [i];
    } else if (
      working_sum === densest &&
      densest_at[densest_at.length - 1] === i - 1
    ) {
      densest_at.push(i);
    }
  }

  let midpoint = densest_at[Math.floor(densest_at.length / 2)];
  return midpoint;
};

export type ExcerptResult = { excerpt: string; plain_excerpt: string };

// The content has "<" and ">" escaped, and an escape sequence must not be split by a <mark>
const html_entity = "&(?:[a-z][a-z0-9]*|#[0-9]+|#x[0-9a-f]+);";

// Fork: Wraps every occurrence of the term inside an (HTML escaped) word in <mark> tags.
// Returns null if the term isn't in the word's text. For example, "t" is not in "&lt;" (a literal "<").
const highlight_term = (word: string | undefined, term: string): string | null => {
  if (!word || !term) return null;

  const escaped_term = term.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // A bare "&" could match the start of an escape sequence
  if (escaped_term.replace(new RegExp(html_entity, "gi"), "").includes("&")) return null;

  const term_pattern = escaped_term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let found = false;
  const highlighted = word.replace(
    new RegExp(`(${term_pattern})|${html_entity}`, "gi"),
    (match, term_match) => {
      if (term_match === undefined) return match;
      found = true;
      return `<mark>${match}</mark>`;
    },
  );
  return found ? highlighted : null;
};

export const build_excerpt = (
  content: string,
  start: number,
  length: number,
  locations: number[],
  search_term: string,
  de_stemmed_search_term: string,
  not_before?: number,
  not_from?: number,
  ellipsis?: string,
): ExcerptResult => {
  let is_zws_delimited = content.includes("\u200B");
  let fragment_words: string[] = [];
  if (is_zws_delimited) {
    // If segmentation was run on the backend, count words by ZWS boundaries
    fragment_words = content.split("\u200B");
  } else {
    fragment_words = content.split(word_separators);
  }

  let endcap = not_from ?? fragment_words.length;
  let startcap = not_before ?? 0;

  if (endcap - startcap < length) {
    length = endcap - startcap;
  }

  if (start + length > endcap) {
    start = endcap - length;
  }
  if (start < startcap) {
    start = startcap;
  }

  const joiner = is_zws_delimited ? "" : " ";
  const pre = ellipsis && start > startcap ? `${ellipsis}${joiner}` : "";
  const post = ellipsis && start + length < endcap ? `${joiner}${ellipsis}` : "";
  const plain_excerpt = pre + fragment_words.slice(start, start + length).join(joiner).trim() + post;

  for (let word of locations) {
    if (fragment_words[word]?.includes(`<mark>`)) {
      // It's possible to have a word come up as multiple search hits
      continue;
    }
    // Fork: This is where search terms are highlighted in the excerpt. It wraps the word at the given location in <mark> tags,
    // which make the text appear in yellow in the browser.
    const word_val = fragment_words[word];
    // First try to highlight the exact search term  if present (e.g. "running"), then highlight the de-stemmed version if it's different (e.g., "run"),
    // then just highlight the whole word. This improves highlighting of the search term in the "excerpt".
    fragment_words[word] =
      highlight_term(word_val, search_term) ??
      highlight_term(word_val, de_stemmed_search_term) ??
      `<mark>${word_val}</mark>`;
  }

  const excerpt = pre + fragment_words.slice(start, start + length).join(joiner).trim() + post;

  return { excerpt, plain_excerpt };
};

// Fork: Does a reverse stemming of the search term, trying to get it back to its base form.
// This is a very simple implementation and may not cover all cases, but it handles common English word forms like plurals and verb tenses.
// Used to properly highglight the search term in the excerpt, even if the search term is in a different form than the indexed word.
//  TO DO: Whatif the search term has multiple words? For example, "running shoes" should ideally be de-stemmed to "run shoe".
export const de_stem = (
  search_term: string
): string => {
  let term = search_term.toLowerCase();

  // Avoid stemming very short words which are likely already in their base form.
  if (term.length <= 3) return term;

  // Handle "ies" -> "y" (e.g., flies -> fly)
  if (term.endsWith("ies") && term.length > 4) {
    return term.slice(0, -3) + "y";
  }

  // Handle "ing" (e.g., walking -> walk, running -> run)
  if (term.endsWith("ing") && term.length > 5) {
    term = term.slice(0, -3);
    // Handle doubled consonants (e.g., running -> runn -> run)
    if (term.length > 1 && term[term.length - 1] === term[term.length - 2]) {
      term = term.slice(0, -1);
    }
    return term;
  }

  // Handle "ed" (e.g., walked -> walk)
  if (term.endsWith("ed") && term.length > 4) {
    return term.slice(0, -2);
  }

  // Handle plural "s" (e.g., cars -> car), ignoring "ss" (boss) and "us" (focus)
  if (term.endsWith("s") && !term.endsWith("ss") && !term.endsWith("us") && term.length > 3) {
    return term.slice(0, -1);
  }

  return term;
};

export const extract_words = (
  content: string,
  locations: number[],
): string[] => {
  let is_zws_delimited = content.includes("\u200B");
  let fragment_words: string[] = [];
  if (is_zws_delimited) {
    // If segmentation was run on the backend, count words by ZWS boundaries
    fragment_words = content.split("\u200B");
  } else {
    fragment_words = content.split(word_separators);
  }

  return locations.map((l) => fragment_words[l]);
};
