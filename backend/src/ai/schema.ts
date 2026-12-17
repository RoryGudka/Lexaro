import type { LookupResult } from "../contract";
import { z } from "zod";

/**
 * JSON schema Claude's lookup output is constrained to (structured outputs).
 * Property order is the order fields stream in, so the cheap, high-signal
 * fields come first. Every field is required; "empty" means "" or [].
 */
const example = z.object({
  text: z.string().describe("Example sentence in the target language"),
  reading: z.string().describe("Reading aid for the example (kana, pinyin, romanization), or empty"),
  translation: z.string().describe("Natural translation into the native language"),
});

const entry = z.object({
  headword: z.string().describe("Dictionary form, in the target language"),
  reading: z.string().describe("Pronunciation / reading aid, or empty for languages that don't need one"),
  partOfSpeech: z.string().describe("Part(s) of speech in the native language, joined with ' · '"),
  senses: z
    .array(
      z.object({
        meaning: z.string().describe("Concise definition in the native language"),
        note: z.string().describe("Short register/nuance hint (e.g. 'formal', 'slang'), or empty"),
        examples: z.array(example).describe("Usually exactly one natural example"),
      })
    )
    .describe("1 to 4 senses, most common first"),
  forms: z
    .array(z.object({ label: z.string(), value: z.string() }))
    .describe("Up to 6 key inflections (conjugations, plural, gender, comparative). Empty if not useful"),
  related: z.array(z.string()).describe("Up to 4 synonyms or commonly confused words, in the target language"),
  usage: z.string().describe("One or two sentences on nuance or how natives actually use it, or empty"),
});

export const lookupSchema = z.object({
  kind: z.enum(["word", "sentence", "unknown"]),
  queryLanguage: z.string().describe("English name of the language the query is written in"),
  entries: z.array(entry).describe("kind=word: 1 to 3 entries. Otherwise empty"),
  translation: z.string().describe("kind=sentence: the translation. Otherwise empty"),
  targetText: z
    .string()
    .describe("kind=sentence: the target-language version (the query itself, or its translation). Otherwise empty"),
  targetReading: z.string().describe("kind=sentence: reading aid for targetText, or empty"),
  breakdown: z
    .array(
      z.object({
        text: z.string(),
        reading: z.string(),
        gloss: z.string().describe("A few words in the native language; empty for punctuation"),
      })
    )
    .describe("kind=sentence: targetText split into words/chunks in order, covering all of it. Otherwise empty"),
  notes: z.array(z.string()).describe("kind=sentence: 1 to 4 short grammar or nuance notes. Otherwise empty"),
  message: z.string().describe("kind=unknown: a short helpful reply. Otherwise empty"),
});

// Compile-time check that the schema produces the contract type.
type Assert<T extends true> = T;
type _Matches = Assert<z.infer<typeof lookupSchema> extends LookupResult ? true : false>;
