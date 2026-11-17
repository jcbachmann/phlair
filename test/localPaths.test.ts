import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chooseSharePointFolders, sharePointOfPath } from "../src/phizziwig/localPaths";
import { sharePointToRemarkup } from "../src/phizziwig/paste";
import { sharePointLink } from "../src/phizziwig/sharepoint";

const LIBRARY = "https://contoso.sharepoint.com/sites/Company/Documents";
const FOLDER = "https://contoso.sharepoint.com/:f:/r/sites/Company/Documents";

describe("local paths of SharePoint libraries", () => {
  beforeEach(() => {
    chooseSharePointFolders({
      [LIBRARY]: [
        "Contoso Team - Documents",
        "Company - Documents",
        "OneDrive - Contoso/Documents",
        "SharePoint\\Documents",
      ],
      // A shortcut to a folder of the library, by its own name.
      [`${LIBRARY}/projects`]: ["OneDrive - Contoso/projects"],
      "https://contoso.sharepoint.com/sites/Verwaltung/Shared%20Documents": ["Verwaltung - Dokumente"],
    });
  });
  afterEach(() => chooseSharePointFolders({}));

  const url = (path: string) => sharePointOfPath(path)?.url ?? null;

  it("links a folder of a library, as Explorer, WSL, macOS, Linux and file URLs write it", () => {
    for (const path of [
      "C:\\Users\\me\\OneDrive - Contoso\\Contoso Team - Documents\\templates",
      '"C:\\Users\\me\\OneDrive - Contoso\\Contoso Team - Documents\\templates"',
      "  C:\\Users\\me\\Company - Documents\\templates\\  ",
      "C:/Users/me/OneDrive - Contoso/Documents/templates",
      "/mnt/c/Users/me/OneDrive - Contoso/Documents/templates",
      "/Users/me/Library/CloudStorage/OneDrive-Contoso/Contoso Team - Documents/templates",
      "/home/me/SharePoint/Documents/templates",
      "~/SharePoint/documents/templates",
      "file:///C:/Users/me/OneDrive%20-%20Contoso/Contoso%20Team%20-%20Documents/templates",
    ]) {
      expect(sharePointOfPath(path), path).toEqual({ url: `${FOLDER}/templates`, name: "templates" });
    }
  });

  it("links files by their path, shown in the browser", () => {
    expect(sharePointOfPath("C:\\Users\\me\\Contoso Team - Documents\\Plans 2026\\Budget [1].xlsx")).toEqual({
      url: `${LIBRARY}/Plans%202026/Budget%20%5B1%5D.xlsx?web=1`,
      name: "Budget [1].xlsx",
    });
    expect(url("C:\\x\\Verwaltung - Dokumente\\Ä & ö#.pdf")).toBe(
      "https://contoso.sharepoint.com/sites/Verwaltung/Shared%20Documents/%C3%84%20%26%20%C3%B6%23.pdf?web=1",
    );
  });

  it("takes a name whose extension is digits only for a folder", () => {
    expect(sharePointOfPath("C:\\x\\Contoso Team - Documents\\v1.2")).toEqual({ url: `${FOLDER}/v1.2`, name: "v1.2" });
    expect(url("C:\\x\\Contoso Team - Documents\\2026.11\\Plan.step")).toBe(`${LIBRARY}/2026.11/Plan.step?web=1`);
  });

  it('finds names whatever their Unicode form (macOS: "a" and "¨")', () => {
    chooseSharePointFolders({ [LIBRARY]: ["Gesch\u00e4ft"] });
    expect(url("/Users/me/Gescha\u0308ft/O\u0308l")).toBe(`${FOLDER}/%C3%96l`);
    chooseSharePointFolders({ [LIBRARY]: ["Gescha\u0308ft"] });
    expect(url("/Users/me/Gesch\u00e4ft/x")).toBe(`${FOLDER}/x`);
  });

  it("links the library itself", () => {
    expect(sharePointOfPath("C:\\Users\\me\\Contoso Team - Documents")).toEqual({
      url: FOLDER,
      name: "Contoso Team - Documents",
    });
  });

  it("takes the first library's folder from the left, and of names there the longest", () => {
    // A folder named like a library inside the library.
    expect(url("C:\\Users\\me\\Contoso Team - Documents\\a\\Company - Documents\\b")).toBe(
      `${FOLDER}/a/Company%20-%20Documents/b`,
    );
    // The shortcut to the folder, not "Documents" of another shortcut.
    expect(url("C:\\Users\\me\\OneDrive - Contoso\\projects\\1234")).toBe(`${FOLDER}/projects/1234`);
  });

  it("of names in one place, takes the longest, else the first listed", () => {
    chooseSharePointFolders({
      [LIBRARY]: ["SharePoint/Documents", "Twice"],
      [`${LIBRARY}/projects`]: ["Twice", "SharePoint"],
    });
    expect(url("/home/me/SharePoint/Documents/x")).toBe(`${FOLDER}/x`);
    expect(url("/home/me/Twice/x")).toBe(`${FOLDER}/x`);
  });

  it("leaves other text and paths as pasted", () => {
    for (const text of [
      // Not in a listed library: "Documents" alone is not one of its names.
      "C:\\Program Files\\Documents\\config",
      "C:\\Users\\me\\Desktop\\Plans",
      "/home/me/SharePoint/Other/x",
      // No absolute path.
      "Contoso Team - Documents\\templates",
      "Documents/templates",
      "see C:\\Users\\me\\Contoso Team - Documents\\x",
      "C:\\Users\\me\\Contoso Team - Documents\\a\nC:\\Users\\me\\Contoso Team - Documents\\b",
      "\\\\server\\share\\Contoso Team - Documents\\x",
      // Names that leave the folder.
      "C:\\Users\\me\\Contoso Team - Documents\\..\\Other",
      "/home/me/SharePoint/Documents/./x",
      "file:///C:/%E0%A4%A",
      // A file URL of another computer, or with more than a path.
      "file://server/share/Contoso%20Team%20-%20Documents/x",
      "file:///C:/x/Contoso%20Team%20-%20Documents/Q#1.docx",
      "file:///C:/x/Contoso%20Team%20-%20Documents/a?b",
    ]) {
      expect(sharePointOfPath(text), text).toBeNull();
    }
  });

  it("knows no libraries without a valid configuration, and no link without a name", () => {
    for (const config of [
      undefined,
      null,
      [],
      "x",
      { [LIBRARY]: "Contoso Team - Documents" },
      { [LIBRARY]: [1] },
      { "not a URL": ["Contoso Team - Documents"] },
      { "https://contoso.sharepoint.com/": ["Contoso Team - Documents"] },
    ]) {
      chooseSharePointFolders(config);
      expect(url("C:\\Users\\me\\Contoso Team - Documents"), JSON.stringify(config)).toBeNull();
    }
  });

  it("pastes as a link the SharePoint menu knows: a folder with its path, a file with its folder", () => {
    expect(sharePointToRemarkup("C:\\Users\\me\\Contoso Team - Documents\\templates")).toBe(
      `[[ ${FOLDER}/templates | templates ]]`,
    );
    expect(sharePointLink(`${FOLDER}/templates`)).toMatchObject({
      kind: "folder",
      fileUrl: `${LIBRARY}/templates`,
    });
    expect(sharePointLink(`${LIBRARY}/Plans/Budget.xlsx?web=1`)).toMatchObject({
      kind: "excel",
      fileUrl: `${LIBRARY}/Plans/Budget.xlsx`,
      folderUrl: `${LIBRARY}/Plans/`,
    });
  });

  it("pastes Office's links for its apps as their URL", () => {
    expect(sharePointToRemarkup(`ms-word:ofe|u|${LIBRARY}/Spec.docx`)).toBe(
      `[[ ${LIBRARY}/Spec.docx | Spec.docx ]]`,
    );
    expect(sharePointToRemarkup(`ms-excel:ofv|u|${LIBRARY}/Budget.xlsx`)).toBe(
      `[[ ${LIBRARY}/Budget.xlsx | Budget.xlsx ]]`,
    );
    expect(sharePointToRemarkup("ms-word:ofe|u|http://evil.com/a.docx")).toBeNull();
  });
});
