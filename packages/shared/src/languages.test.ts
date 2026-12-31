import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROFILE_LANGUAGE,
  PROFILE_LANGUAGE_OPTIONS,
  languageCodeFor,
  languageNameFor,
  normalizeLanguageCode,
} from "./languages.js";

describe("profile language normalization", () => {
  it("normalizes ISO 639 aliases and locale variants to lowercase codes", () => {
    expect(normalizeLanguageCode("eng")).toBe("en");
    expect(normalizeLanguageCode("English")).toBe("en");
    expect(normalizeLanguageCode("pt-BR")).toBe("pt");
    expect(normalizeLanguageCode("por")).toBe("pt");
  });

  it("rejects unsupported languages and defaults profiles to English", () => {
    expect(normalizeLanguageCode("xx")).toBeNull();
    expect(normalizeLanguageCode("")).toBeNull();
    expect(DEFAULT_PROFILE_LANGUAGE).toBe("en");
    expect(PROFILE_LANGUAGE_OPTIONS.some((language) => language.code === "es")).toBe(true);
  });

  it("keeps compact uppercase display codes and readable names", () => {
    expect(languageCodeFor("spa")).toBe("ES");
    expect(languageNameFor("es-MX")).toBe("Spanish");
  });
});
