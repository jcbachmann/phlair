// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { chooseFeedbackProject, feedbackUrl } from "../src/phizziwig/feedback";
import { chooseOptions } from "../src/tools";

describe("feedbackUrl", () => {
  afterEach(() => {
    delete document.documentElement.dataset.phizziwig;
    delete document.documentElement.dataset.phuture;
    chooseOptions({});
  });

  it("opens the form for a new task on Phlair with a title, questions and the details", () => {
    const url = new URL(feedbackUrl(""));
    expect(url.pathname).toBe("/maniphest/task/edit/form/default/");
    expect(url.searchParams.get("title")).toBe("Phlair feedback: ");
    expect(url.searchParams.get("description")).toContain(`- Page: ${location.href}`);
    expect(url.searchParams.has("projects")).toBe(false);
  });

  it("names the tools that run on the page and the options that are on", () => {
    const tools = () => new URL(feedbackUrl("")).searchParams.get("description")!.match(/- Tools: (.*)/)![1];
    expect(tools()).toBe("none");
    document.documentElement.dataset.phizziwig = "phorge";
    expect(tools()).toBe("Phizziwig");
    document.documentElement.dataset.phuture = "phorge";
    chooseOptions({ onedriphe: true });
    expect(tools()).toBe("Phizziwig, Phuture, OneDriphe");
  });

  it("gives the task the project of feedback tasks, if there is one", () => {
    expect(new URL(feedbackUrl("phlair")).searchParams.get("projects")).toBe("phlair");
  });

  it("takes the project the configuration chose, also none", () => {
    const project = () => new URL(feedbackUrl()).searchParams.get("projects");
    expect(project()).toBeNull();
    chooseFeedbackProject("phlair");
    expect(project()).toBe("phlair");
    chooseFeedbackProject(null);
    expect(project()).toBeNull();
  });
});
