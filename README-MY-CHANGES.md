# My changes to Pagefind

Local changes on top of upstream commit `189c45f`, ported from an older checkout
(`../pagefind-old`, uncommitted changes on top of `6cc6c05`). Most are marked with
`Fork:` comments in the code.

## Behavior changes

### 1. camelCase words are no longer split
`pagefind/src/fossick/splitting.rs`, `get_discrete_words()`

`.to_case(Case::Lower)` is replaced with `.to_lowercase()`. `ThreeAntelopes` is indexed only as
`threeantelopes` (stemmed), not also as `three` and `antelopes`. Words joined by punctuation
(`three-antelopes`, `three_antelopes`, `page.find`) are still split.

### 2. Much narrower fallback to shorter indexed words
`pagefind_web/src/search.rs`, `find_word_extensions()`, and the new `pagefind_web/src/partial_word.rs`

Upstream, when nothing starts with the search term, uses the longest indexed word that is a prefix
of the term (`basicsdfsdf` finds `basic`). I first removed that completely, which also broke useful
searches (see "Later fixes"). Now a shorter word is used only for:

- **Partly typed English words.** The term is completed with common endings, and must then have the indexed
  word as its stem: `installat` + `ion` has the stem `instal`, so it finds `installation`. No ending turns
  `basicsdfsdf` into `basic`.
- **Terms entirely in Chinese, Japanese, Thai or another script that is segmented by dictionary.** These keep
  the upstream behavior, because the browser and the indexer can split the same text differently.

### 3. Only the matching part of a word is highlighted
`pagefind_web_js/lib/excerpt.ts`, `sub_results.ts`, `coupled_search.ts`

`build_excerpt()` used to wrap the whole word in `<mark>`. For each matched word it now marks:

1. the search term, if the word contains it (`run` gives `<mark>run</mark>ning`);
2. otherwise the de-stemmed term, from the new `de_stem()` (`running` gives `<mark>run</mark>ner`);
3. otherwise the whole word, as before.

Trailing punctuation is therefore outside the mark in cases 1 and 2. `build_excerpt()`,
`calculate_sub_results()` and `loadFragment()` take the search term and de-stemmed term as new arguments.

### 4. Debugging output
- `pagefind/src/runner.rs`: the CLI prints the resolved `SearchOptions`.
- `pagefind/src/fossick/splitting.rs`: the CLI prints how words containing `ram` are indexed.
- `pagefind_web_js/lib/coupled_search.ts`: only a comment. `verbose` defaults to `false`, as upstream (the old
  checkout had `true`). Pass `{ verbose: true }` to `search()` to log searches to the browser console.

## Differences from the old checkout

- The Rust debug prints are off in service mode (the Node and Python APIs), where stdout carries the
  messages between processes: printing there would corrupt them or hang the indexer.
- The `SearchOptions` and `ram` prints are also off with `--quiet` and `--silent`.
- Upstream added an `ellipsis` argument to `build_excerpt()` and `calculate_sub_results()`. It is kept,
  after the new arguments.
- Upstream moved word normalization to `normalize_word()`, so those comments moved with it.
- The old changes to `wrappers/node/package-lock.json` and `wrappers/python/uv.lock` were not copied.

## Later fixes

These fix problems that the original changes caused:

| Problem | Fix |
| --- | --- |
| Partly typed words found nothing: `installation` is indexed as `instal`, so `installa` to `installatio` had no results while typing. | The English endings in `partial_word.rs` (change 2). |
| Some Chinese and Japanese words found nothing, such as `高速公路` and `とても`. | The upstream fallback is kept for those scripts (change 2). |
| Highlighting broke escaped HTML: searching `t` on a page showing `<template>` gave `&l<mark>t</mark>;`, displayed as stray text. | `highlight_term()` skips escape sequences (change 3). |

Measured on the 63,072 plain lowercase words of 4 or more letters in `/usr/share/dict/american-english`:

- Of all their partly typed forms (3 letters or more), 47,986 of 337,416 did not find their own word without
  a fallback. 45,651 of those (95%) now do.
- Of 252,288 words with junk added (such as `sdfsdf` or `xyz`), the upstream fallback matched 249,684.
  The new one matched none.

## Known limitations

- A few partly typed words still find nothing (the other 5%), mostly with rare endings.
- A correctly spelled word that is not on the site can find a shorter one that looks like its stem. For
  example, `canton` finds `canto`. This affected about 1% of the dictionary words.
- The endings are English only. Partly typed words in other stemmed languages can still find nothing.
  To support one, add its endings to `partial_word.rs`.
- Terms of several words (change 3) are compared as one string, so each word is highlighted whole.
- With `noWorker: true`, after `destroy()` and `init()` in another language, the first language's WASM stays
  loaded and the wrong stemming is used. This is an upstream bug that the upstream fallback used to hide.
  It is not fixed.

## Test changes

Unit tests:
- `splitting.rs`: camelCase expectations.
- `search.rs`, `partial_word.rs`: new tests for which shorter words are and are not used. The English ones need
  `--features en`, so `just test` has an extra command for them.
- `excerpt.test.ts`: new arguments, punctuation outside the mark, new tests for highlighting, escaped HTML and `de_stem()`.
- `sub_results.test.ts`, `fetch_failures.test.ts`: new arguments.

Integration tests (`pagefind/integration_tests`):
- Highlighting: expected `<mark>` positions, in `anchors`, `anchors_example`, `metadata`, `sentences` and
  two `web_components` snapshots.
- camelCase: `punctuated-compound-words-...` expects only the whole word. Three `weighting` tests use
  hyphenated words, to keep testing compound words.
- Fallback: searching `documentation` no longer finds `doc` (`...-backtrack-a-word-to-find-a-prefix`), while
  `installat` still finds `installation` (`...-to-find-a-stem`, with a new `<mark>` position). The
  `fallback-pagefind-can-be-destroyed-...` test searches for a partial word, because of the upstream bug above.

## Build and test

```bash
just build   # WASM, JS and UI first, then the binary that embeds them
just test
```

Rebuild the WASM after changing `pagefind_web`, and the JS after changing `pagefind_web_js`; otherwise
the binary embeds the old versions.
