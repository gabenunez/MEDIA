interface LanguageDefinition {
  name: string;
  code: string;
  aliases: readonly string[];
}

const LANGUAGES: readonly LanguageDefinition[] = [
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
] as const;

const BY_ALIAS = new Map<string, LanguageDefinition>();
for (const language of LANGUAGES) {
  BY_ALIAS.set(language.name.toLowerCase(), language);
  for (const alias of language.aliases) BY_ALIAS.set(alias, language);
}

function lookupLanguage(value: string | null | undefined): LanguageDefinition | undefined {
  const normalized = value?.trim().toLowerCase().replace(/_/g, "-");
  if (!normalized) return undefined;
  return BY_ALIAS.get(normalized) ?? BY_ALIAS.get(normalized.split("-")[0] ?? "");
}

export function languageNameFor(value: string | null | undefined): string | undefined {
  return lookupLanguage(value)?.name;
}

export function languageCodeFor(value: string | null | undefined): string | undefined {
  return lookupLanguage(value)?.code;
}
