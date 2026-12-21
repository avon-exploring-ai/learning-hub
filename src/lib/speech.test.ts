import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanForSpeech, englishVoices } from "./speech.ts";

const voice = (name: string, lang = "en-US", extra: Partial<SpeechSynthesisVoice> = {}) =>
  ({ name, lang, voiceURI: name, localService: true, default: false, ...extra }) as SpeechSynthesisVoice;

function withVoices(list: SpeechSynthesisVoice[]) {
  vi.stubGlobal("window", { speechSynthesis: {} });
  vi.stubGlobal("speechSynthesis", { getVoices: () => list });
  vi.stubGlobal("navigator", { language: "en-GB" });
}

afterEach(() => vi.unstubAllGlobals());

describe("englishVoices", () => {
  it("never offers novelty voices, even though they sort first alphabetically", () => {
    withVoices([voice("Albert"), voice("Bad News"), voice("Bahh"), voice("Samantha"), voice("Zarvox")]);
    expect(englishVoices().map((v) => v.name)).toEqual(["Samantha"]);
  });

  it("prefers downloaded premium and enhanced voices, then the system default", () => {
    withVoices([
      voice("Daniel", "en-GB", { default: true }),
      voice("Ava (Enhanced)"),
      voice("Karen", "en-AU"),
      voice("Zoe (Premium)"),
      voice("Grandpa"),
      voice("French", "fr-FR"),
    ]);
    expect(englishVoices().map((v) => v.name)).toEqual(["Zoe (Premium)", "Ava (Enhanced)", "Daniel", "Karen", "Grandpa"]);
  });
});

describe("cleanForSpeech", () => {
  it("drops emoji and markdown symbols", () => {
    expect(cleanForSpeech("🎯 **Core** idea → `df.sort_values`")).toBe("Core idea to df.sort values");
  });
});
