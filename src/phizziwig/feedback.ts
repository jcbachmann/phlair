// Feedback on Phlair: the feedback button in Phizziwig's toolbar opens
// Phorge's form for a new task in a new tab, filled in with a title, questions
// and what helps to find a problem (the version, the tools on the page, the
// page, the browser). Screenshots can be pasted into its description; the
// task is created when it is sent.

import { OPTIONS, option, TOOLS, type Option, type Tool } from "../tools";

let feedbackProject = __FEEDBACK_PROJECT__;

/**
 * Sets the project of feedback tasks: in the Phorge library its configuration
 * (phlair.feedback-project) decides, also when it has none; the browser
 * builds keep the build's (PHLAIR_FEEDBACK_PROJECT). The library's settings
 * panel fills in the same form (PhlairSettingsPanel.php): keep the two alike.
 */
export function chooseFeedbackProject(chosen: unknown): void {
  feedbackProject = typeof chosen === "string" ? chosen.trim() : "";
}

/** The tools that run on the page (main.ts marks them) and the options on, e.g. "Phizziwig, OneDriphe". */
function toolsOnPage(): string {
  const marks = document.documentElement.dataset;
  const tools = (Object.keys(TOOLS) as Tool[]).filter((tool) => marks[tool]).map((tool) => TOOLS[tool].name);
  const options = (Object.keys(OPTIONS) as Option[]).filter(option).map((name) => OPTIONS[name].name.split(":")[0]);
  return [...tools, ...options].join(", ") || "none";
}

/** Where the form for feedback opens: with the project of feedback tasks, if there is one. */
export function feedbackUrl(project = feedbackProject): string {
  const description = [
    "//What did you do, what happened, and what did you expect? Or what would you like Phlair to do?//",
    "",
    "",
    "",
    "//Screenshots help: paste them here.//",
    "",
    "== Details ==",
    "",
    `- Phlair: ${__BUILD__} (${__TARGET__})`,
    `- Tools: ${toolsOnPage()}`,
    `- Page: ${location.href}`,
    `- Browser: ${navigator.userAgent}`,
  ].join("\n");
  const url = new URL("/maniphest/task/edit/form/default/", location.origin);
  url.searchParams.set("title", "Phlair feedback: ");
  url.searchParams.set("description", description);
  if (project) {
    url.searchParams.set("projects", project);
  }
  return url.toString();
}
