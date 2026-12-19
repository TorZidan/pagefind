import test from 'ava';
import type * as external from "../types/index";

import { build_excerpt, calculate_excerpt_region, de_stem } from "../lib/excerpt";

test('empty excerpt regions', t => {
    const weighted_words: PagefindWordLocation[] = []
    const excerpt_start = calculate_excerpt_region(weighted_words, 10);

	t.is(excerpt_start, 0);
});

test('short excerpt regions', t => {
    const weighted_words: PagefindWordLocation[] = [
        { weight: 1, balanced_score: 1.0, location: 0},
        { weight: 1, balanced_score: 1.0, location: 5},
    ]
    const excerpt_start = calculate_excerpt_region(weighted_words, 10);

	t.is(excerpt_start, 0);
});

test('single word excerpt', t => {
    const weighted_words: PagefindWordLocation[] = [
        { weight: 1, balanced_score: 1.0, location: 30},
    ]
    const excerpt_start = calculate_excerpt_region(weighted_words, 30);

	t.is(excerpt_start, 15);
});

test('double word excerpt', t => {
    const weighted_words: PagefindWordLocation[] = [
        { weight: 1, balanced_score: 1.0, location: 30},
        { weight: 1, balanced_score: 1.0, location: 40},
    ]
    const excerpt_start = calculate_excerpt_region(weighted_words, 20);

	t.is(excerpt_start, 25);
});

test('better word excerpt', t => {
    const weighted_words: PagefindWordLocation[] = [
        { weight: 1, balanced_score: 1.0, location: 30},
        { weight: 1, balanced_score: 1.0, location: 40},
        { weight: 3, balanced_score: 3.0, location: 90},
    ]
    const excerpt_start = calculate_excerpt_region(weighted_words, 20);

	t.is(excerpt_start, 80);
});

test('build standard excerpt', t => {
    const excerpt = build_excerpt("Donec id elit non mi porta gravida at eget metus.", 1, 5, [2], "elit", de_stem("elit"));

	t.is(excerpt.excerpt, "id <mark>elit</mark> non mi porta");
});

test('build end excerpt', t => {
    const excerpt = build_excerpt("Donec id elit non mi porta gravida at eget metus.", 8, 5, [9], "metus", de_stem("metus"));

	t.is(excerpt.excerpt, "porta gravida at eget <mark>metus</mark>.");
});

test('build endcapped excerpt', t => {
    const excerpt = build_excerpt("Nullam id dolor id nibh ultricies vehicula ut id elit. Donec sed odio dui.", 6, 6, [7], "ut", de_stem("ut"), undefined, 10);

	t.is(excerpt.excerpt, "nibh ultricies vehicula <mark>ut</mark> id elit.");
});

test('build narrowcapped excerpt', t => {
    const excerpt = build_excerpt("Nullam id dolor id nibh ultricies vehicula ut id elit. Donec sed odio dui.", 6, 6, [7], "ut", de_stem("ut"), 6, 10);

	t.is(excerpt.excerpt, "vehicula <mark>ut</mark> id elit.");
});

test('build excerpt from content containing a byte order mark', t => {
    const excerpt = build_excerpt("\uFEFFDonec id elit non mi porta gravida at eget metus.", 1, 5, [2], "elit", de_stem("elit"));

	t.is(excerpt.excerpt, "id <mark>elit</mark> non mi porta");
});

test('build excerpt with ellipsis', t => {
    const excerpt = build_excerpt("Nullam id dolor id nibh ultricies vehicula ut id elit. Donec sed odio dui.", 6, 6, [7], "ut", de_stem("ut"), undefined, undefined, "…");

	t.is(excerpt.excerpt, "… vehicula <mark>ut</mark> id elit. Donec sed …");
});

test('highlight only the matching part of a word', t => {
    const excerpt = build_excerpt("The Runners were RUNNING, quickly", 0, 5, [1, 3], "run", de_stem("run"));

	t.is(excerpt.excerpt, "The <mark>Run</mark>ners were <mark>RUN</mark>NING, quickly");
	t.is(excerpt.plain_excerpt, "The Runners were RUNNING, quickly");
});

test('highlight the de-stemmed term when the exact term is absent', t => {
    const excerpt = build_excerpt("A fast runner", 0, 3, [2], "running", de_stem("running"));

	t.is(excerpt.excerpt, "A fast <mark>run</mark>ner");
});

test('highlight the whole word when neither term is present', t => {
    const excerpt = build_excerpt("Two fast runners", 0, 3, [1, 2], "fast runs", de_stem("fast runs"));

	t.is(excerpt.excerpt, "Two <mark>fast</mark> <mark>runners</mark>");
});

test('highlight a repeated location once', t => {
    const excerpt = build_excerpt("A pre-run check", 0, 3, [1, 1], "run", de_stem("run"));

	t.is(excerpt.excerpt, "A pre-<mark>run</mark> check");
});

test('highlight terms containing regex characters', t => {
    const excerpt = build_excerpt("Learn C++ today", 0, 3, [1], "c++", de_stem("c++"));

	t.is(excerpt.excerpt, "Learn <mark>C++</mark> today");
});

test('de-stem common english endings', t => {
    const cases = { flies: "fly", running: "run", walked: "walk", Cars: "car", boss: "boss", focus: "focus", run: "run" };
    for (const [word, expected] of Object.entries(cases)) {
        t.is(de_stem(word), expected);
    }
});

test('highlighting does not split escaped html', t => {
    const highlight = (word: string, term: string) => build_excerpt(word, 0, 1, [0], term, de_stem(term)).excerpt;

	t.is(highlight("&lt;template&gt;", "t"), "&lt;<mark>t</mark>empla<mark>t</mark>e&gt;");
	t.is(highlight("&lt;template&gt;", "template"), "&lt;<mark>template</mark>&gt;");
	t.is(highlight("&lt;template&gt;", "<template"), "<mark>&lt;template</mark>&gt;");
	// The term is only in the escape sequence, so the whole word is highlighted
	t.is(highlight("&lt;div&gt;", "lt"), "<mark>&lt;div&gt;</mark>");
	t.is(highlight("&lt;div&gt;", "&"), "<mark>&lt;div&gt;</mark>");
});
