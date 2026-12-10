// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { htmlToRemarkup, pastedLink, phorgeUrlToRemarkup } from "../src/phizziwig/paste";
import { objectReference, wikiPageSlug } from "../src/phizziwig/phorgeUrls";

const PHORGE = "https://phorge.example.com";
const PAGE = "projects/widget-lab/router/configuration/";

describe("wikiPageSlug", () => {
  it("gives the slug of a page of this wiki, with its anchor", () => {
    expect(wikiPageSlug(`${PHORGE}/w/${PAGE}`, PHORGE)).toBe(PAGE);
    expect(wikiPageSlug(`${PHORGE}/w/a/b`, PHORGE)).toBe("a/b");
    expect(wikiPageSlug(`${PHORGE}/w/a/#setup`, PHORGE)).toBe("a/#setup");
    expect(wikiPageSlug(`http://phorge.example.com/w/a/`, PHORGE)).toBe("a/");
    expect(wikiPageSlug(`${PHORGE}/w/ger%C3%A4t/`, PHORGE)).toBe("gerät/");
  });

  it("leaves other URLs alone", () => {
    for (const url of [
      `https://other.example.com/w/${PAGE}`,
      `${PHORGE}/w/`,
      `${PHORGE}/w/a/?v=3`,
      `${PHORGE}/phriction/history/a/`,
      `${PHORGE}/T123`,
      `${PHORGE}/w/a%7Cb/`,
      `${PHORGE}/w/%2E/`,
      `${PHORGE}/w/a%23b/`,
      `https://user@phorge.example.com/w/a/`,
      `ftp://phorge.example.com/w/a/`,
      "not a url",
    ]) {
      expect(wikiPageSlug(url, PHORGE), url).toBeNull();
    }
  });
});

describe("objectReference", () => {
  it("embeds a task or revision, and references a comment by its anchor", () => {
    expect(objectReference(`${PHORGE}/T4321`, PHORGE)).toBe("{T4321}");
    expect(objectReference(`${PHORGE}/D45`, PHORGE)).toBe("{D45}");
    expect(objectReference(`${PHORGE}/T4321#98765`, PHORGE)).toBe("T4321#98765");
    expect(objectReference(`http://phorge.example.com/D45#inline-12`, PHORGE)).toBe("D45#inline-12");
  });

  it("leaves other URLs alone", () => {
    for (const url of [
      `https://other.example.com/T1`,
      `${PHORGE}/T1/`,
      `${PHORGE}/T0`,
      `${PHORGE}/D45?vs=1&id=2`,
      `${PHORGE}/T1#a.b`,
      `${PHORGE}/P3`,
      `${PHORGE}/w/T1`,
    ]) {
      expect(objectReference(url, PHORGE), url).toBeNull();
    }
  });
});

describe("pasting URLs of this Phorge", () => {
  const here = location.origin;

  it("makes a URL pasted alone a wiki link or reference", () => {
    expect(phorgeUrlToRemarkup(` ${here}/w/${PAGE}\n`)).toBe(`[[ ${PAGE} ]]`);
    expect(phorgeUrlToRemarkup(`${here}/T4321`)).toBe("{T4321}");
    expect(phorgeUrlToRemarkup(`${here}/T4321#98765`)).toBe("T4321#98765");
    expect(phorgeUrlToRemarkup(`see ${here}/w/${PAGE}`)).toBeNull();
    expect(phorgeUrlToRemarkup(`${here}/w/a/\n${here}/w/b/`)).toBeNull();
    expect(phorgeUrlToRemarkup(`https://other.example.com/w/${PAGE}`)).toBeNull();
  });

  it("converts only where Phorge reads a reference: not right after a word, not in code", () => {
    const url = `${here}/T4321`;
    expect(pastedLink("See ", url)).toBe("{T4321}");
    expect(pastedLink("(", url)).toBe("{T4321}");
    expect(pastedLink("See", ` ${url}`)).toBe("{T4321}");
    expect(pastedLink("See", url)).toBeNull();
    expect(pastedLink("task_", `${here}/w/a/`)).toBeNull();
    expect(pastedLink("See `", url)).toBeNull();
  });

  it("leaves links in pasted HTML as they are", () => {
    expect(htmlToRemarkup(`<p>See <a href="${here}/w/a/b/">Setup</a>.</p>`)).toBe(`See [[ ${here}/w/a/b/ | Setup ]].`);
    expect(htmlToRemarkup(`<p><a href="${here}/T12">T12: Title</a></p>`)).toBe(`[[ ${here}/T12 | T12: Title ]]`);
  });
});
