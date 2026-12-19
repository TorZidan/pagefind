//! Fork: a narrower version of upstream's "inverse fallback", which matched the longest indexed word
//! that is a prefix of the search term, e.g. "basic" when searching "basicsdfsdf".
//! It is used only when no indexed word starts with the search term.

use pagefind_stem::Stemmer;

/// Common English word endings that the stemmer removes.
#[cfg(feature = "en")]
const ENDINGS: &[&str] = &[
    "ability", "able", "ably", "al", "alism", "ality", "alize", "alizing", "ally", "ance", "ancy",
    "ant", "antly", "ate", "ately", "ating", "ation", "ational", "ative", "ator", "ed", "ement",
    "ence", "ency", "ent", "ently", "er", "es", "ful", "fully", "fulness", "ibility", "ible",
    "ibly", "ic", "ical", "ically", "ication", "iness", "ing", "ingly", "ion", "ional", "ism",
    "ity", "ive", "ively", "iveness", "ization", "ize", "izer", "izing", "ly", "ment", "ness",
    "or", "ous", "ously", "ousness",
];
#[cfg(not(feature = "en"))]
const ENDINGS: &[&str] = &[];

/// Finds the longest indexed word to use for a term that no indexed word starts with, if it is either:
/// - the stem of a word that `term` is the start of: "installat" finds "instal", as "installation" does
/// - the start of a Chinese, Japanese or Southeast Asian term. The browser can segment those
///   differently to the indexer, so that its word spans two of ours
pub fn find_shorter_word(
    term: &str,
    stemmer: Option<&Stemmer>,
    is_indexed: impl Fn(&str) -> bool,
) -> Option<String> {
    if !term.is_empty() && term.chars().all(is_segmented_script) {
        return term
            .char_indices()
            .skip(1)
            .map(|(end, _)| &term[..end])
            .filter(|prefix| is_indexed(prefix))
            .last()
            .map(str::to_string);
    }

    let stemmer = stemmer?;
    let mut longest: Option<String> = None;
    for ending in ENDINGS {
        // The term can stop anywhere in the ending, including right before it: "runn" + "ing"
        for typed in (0..ending.len()).filter(|typed| term.ends_with(&ending[..*typed])) {
            let completed = format!("{term}{}", &ending[typed..]);
            let stem = stemmer.stem(&completed);
            if stem.len() > longest.as_ref().map_or(0, String::len)
                && term.starts_with(stem.as_ref())
                && is_indexed(&stem)
            {
                longest = Some(stem.into_owned());
            }
        }
    }
    longest
}

/// The scripts that are segmented into words by a dictionary.
/// Matches `is_segmented_cluster` in pagefind/src/fossick/splitting.rs.
fn is_segmented_script(c: char) -> bool {
    matches!(
        u32::from(c),
        0x3400..=0x4DBF
            | 0x4E00..=0x9FFF
            | 0xF900..=0xFAFF
            | 0x20000..=0x2FA1F
            | 0x30000..=0x323AF
            | 0x3041..=0x30FF
            | 0x31F0..=0x31FF
            | 0xFF66..=0xFF9F
            | 0x0E00..=0x0EFF
            | 0x1000..=0x109F
            | 0x1780..=0x17FF
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn segmented_terms_use_the_longest_indexed_start() {
        let find = |term: &str, words: &[&str]| find_shorter_word(term, None, |w| words.contains(&w));

        assert_eq!(find("高速公路", &["高", "高速", "公路"]).as_deref(), Some("高速"));
        assert_eq!(find("とても", &["とて", "ても"]).as_deref(), Some("とて"));
        assert_eq!(find("高速公路", &["公路"]), None);
        // Other scripts need more than a shared start
        assert_eq!(find("basicsdfsdf", &["basic"]), None);
        assert_eq!(find("高速abc", &["高速"]), None);
    }

    // Run with `cargo test --features en`
    #[cfg(feature = "en")]
    #[test]
    fn partly_typed_words_find_the_stem_of_the_whole_word() {
        let stemmer = Stemmer::try_create_default().ok();
        let find =
            |term: &str, word: &str| find_shorter_word(term, stemmer.as_ref(), |w| w == word);

        for (word, stem) in [
            ("installation", "instal"),
            ("documentation", "document"),
            ("configuration", "configur"),
            ("running", "run"),
            ("programming", "program"),
            ("usefulness", "use"),
        ] {
            for end in stem.len() + 1..word.len() {
                let typed = &word[..end];
                let stemmed = stemmer.as_ref().unwrap().stem(typed);
                assert!(
                    stem.starts_with(stemmed.as_ref()) || find(typed, stem).as_deref() == Some(stem),
                    "{typed:?} should find {stem:?}"
                );
            }
        }

        for (term, word) in [
            ("basicsdfsdf", "basic"),
            ("installxyz", "instal"),
            ("documentation", "doc"),
            ("runway", "run"),
            ("carpet", "car"),
        ] {
            assert_eq!(find(term, word), None, "{term:?} should not find {word:?}");
        }
    }
}
