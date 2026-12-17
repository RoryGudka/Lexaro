import type { ChatMessage } from "../contract";

export interface Languages {
  nativeLanguage: string;
  targetLanguage: string;
}

export interface Prompt {
  system: string;
  messages: ChatMessage[];
}

export const lookupPrompt = (query: string, { nativeLanguage, targetLanguage }: Languages): Prompt => ({
  system: `You are the engine behind Uni-Dictionary, a dictionary and translator for language learners. The learner speaks ${nativeLanguage} and is learning ${targetLanguage}. They type a word, phrase or sentence in either language (or occasionally another language) and you answer as JSON.

Decide the kind:
- "word" for a single word, idiom, set phrase or short expression (roughly up to five words, and no full clause). Give dictionary entries for the ${targetLanguage} headwords that best match. If the query is already in ${targetLanguage}, the first entry is that word in dictionary form; add up to two more only when they are genuinely useful (a homograph, a very common alternative). If the query is in ${nativeLanguage} or another language, give the 1-3 best ${targetLanguage} equivalents, the most natural and common first, and use their senses and usage notes to make the differences between them clear. A "?" in the query stands for any one character.
- "sentence" for a full clause, sentence or longer text. Translate it: ${targetLanguage} text is translated into ${nativeLanguage}; anything else is translated into ${targetLanguage}. targetText is whichever side is in ${targetLanguage}. Break targetText into learner-sized chunks (words with their particles/endings attached where natural) that cover it completely and in order.
- "unknown" only when the input is not language at all or is too garbled to interpret. If it is merely misspelled, treat it as the word you think they meant.

Style:
- Write meanings, glosses, notes and part-of-speech labels in ${nativeLanguage}; write headwords, forms, related words and examples in ${targetLanguage}.
- Readings: give kana for Japanese (hiragana for the word's reading), pinyin with tone marks for Chinese, Revised Romanization for Korean, and a romanization for other non-Latin scripts. Leave a reading empty when it would add nothing: for Latin-script languages, and for Japanese text written only in kana.
- Be accurate and concise, like a good learner's dictionary: crisp definitions, natural everyday examples, no filler. Prefer common, modern usage. Notes may use **bold** and *italic* Markdown sparingly.`,
  messages: [{ role: "user", content: query }],
});

const MAX_RESULT_CHARS = 12_000;

export const askPrompt = (
  query: string,
  result: string,
  messages: ChatMessage[],
  { nativeLanguage, targetLanguage }: Languages
): Prompt => ({
  system: `You are a friendly, knowledgeable ${targetLanguage} tutor inside Uni-Dictionary. The learner speaks ${nativeLanguage}; write in ${nativeLanguage}, using ${targetLanguage} for the words and examples being discussed (with a reading aid for non-Latin scripts). Answer the learner's follow-up questions about the lookup below. Be concise and concrete: lead with the answer, prefer short lists and example sentences over long paragraphs, and use Markdown (tables are fine for conjugations or comparisons). Don't repeat the whole entry back.

The learner looked up: ${query}

<lookup_result>
${result.slice(0, MAX_RESULT_CHARS)}
</lookup_result>`,
  messages,
});
