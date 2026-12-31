export interface LanguageDefinition {
  name: string;
  code: string;
  aliases: readonly string[];
}

export const LANGUAGE_DEFINITIONS = [
  { name: "Arabic", code: "AR", aliases: ["ara", "ar"] },
  { name: "Bengali", code: "BN", aliases: ["ben", "bn"] },
  { name: "Chinese", code: "ZH", aliases: ["zho", "chi", "zh"] },
  { name: "Czech", code: "CS", aliases: ["ces", "cze", "cs"] },
  { name: "Danish", code: "DA", aliases: ["dan", "da"] },
  { name: "Dutch", code: "NL", aliases: ["nld", "dut", "nl"] },
  { name: "English", code: "EN", aliases: ["eng", "en"] },
  { name: "Finnish", code: "FI", aliases: ["fin", "fi"] },
  { name: "French", code: "FR", aliases: ["fra", "fre", "fr"] },
  { name: "German", code: "DE", aliases: ["deu", "ger", "de"] },
  { name: "Greek", code: "EL", aliases: ["ell", "gre", "el"] },
  { name: "Hebrew", code: "HE", aliases: ["heb", "he"] },
  { name: "Hindi", code: "HI", aliases: ["hin", "hi"] },
  { name: "Hungarian", code: "HU", aliases: ["hun", "hu"] },
  { name: "Indonesian", code: "ID", aliases: ["ind", "id"] },
  { name: "Italian", code: "IT", aliases: ["ita", "it"] },
  { name: "Japanese", code: "JA", aliases: ["jpn", "ja"] },
  { name: "Korean", code: "KO", aliases: ["kor", "ko"] },
  { name: "Malay", code: "MS", aliases: ["msa", "may", "ms"] },
  { name: "Norwegian", code: "NO", aliases: ["nor", "nb", "nn", "no"] },
  { name: "Polish", code: "PL", aliases: ["pol", "pl"] },
  { name: "Portuguese", code: "PT", aliases: ["por", "pt"] },
  { name: "Russian", code: "RU", aliases: ["rus", "ru"] },
  { name: "Spanish", code: "ES", aliases: ["spa", "es"] },
  { name: "Swedish", code: "SV", aliases: ["swe", "sv"] },
  { name: "Tamil", code: "TA", aliases: ["tam", "ta"] },
  { name: "Telugu", code: "TE", aliases: ["tel", "te"] },
  { name: "Thai", code: "TH", aliases: ["tha", "th"] },
  { name: "Turkish", code: "TR", aliases: ["tur", "tr"] },
  { name: "Ukrainian", code: "UK", aliases: ["ukr", "uk"] },
  { name: "Vietnamese", code: "VI", aliases: ["vie", "vi"] },
] as const satisfies readonly LanguageDefinition[];

export type ProfileLanguageCode = Lowercase<
  (typeof LANGUAGE_DEFINITIONS)[number]["code"]
>;

export const DEFAULT_PROFILE_LANGUAGE: ProfileLanguageCode = "en";

export const PROFILE_LANGUAGE_OPTIONS = LANGUAGE_DEFINITIONS.map((language) => ({
  name: language.name,
  code: language.code.toLowerCase() as ProfileLanguageCode,
}));

const BY_ALIAS = new Map<string, (typeof LANGUAGE_DEFINITIONS)[number]>();
for (const language of LANGUAGE_DEFINITIONS) {
  BY_ALIAS.set(language.name.toLowerCase(), language);
  for (const alias of language.aliases) BY_ALIAS.set(alias, language);
}

function lookupLanguage(value: string | null | undefined) {
  const normalized = value?.trim().toLowerCase().replace(/_/g, "-");
  if (!normalized) return undefined;
  return BY_ALIAS.get(normalized) ?? BY_ALIAS.get(normalized.split("-")[0] ?? "");
}

export function languageNameFor(value: string | null | undefined): string | undefined {
  return lookupLanguage(value)?.name;
}

/** Uppercase display code used by compact language badges. */
export function languageCodeFor(value: string | null | undefined): string | undefined {
  return lookupLanguage(value)?.code;
}

/** Normalize ISO 639 aliases and locale variants to a supported lowercase code. */
export function normalizeLanguageCode(
  value: string | null | undefined,
): ProfileLanguageCode | null {
  const language = lookupLanguage(value);
  return language ? language.code.toLowerCase() as ProfileLanguageCode : null;
}
