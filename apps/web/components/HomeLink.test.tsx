import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { HomeLink } from "./prompter/HomeLink";

const idle = { recording: false, editing: false, pendingImport: false, starting: false, startDialog: false };
it("links Home when idle", () => {
  expect(renderToStaticMarkup(<HomeLink {...idle}>Home</HomeLink>)).toContain('href="/home"');
});
it.each(Object.keys(idle))("keeps the workspace mounted while %s", flag => {
  expect(renderToStaticMarkup(<HomeLink {...idle} {...{ [flag]: true }}>Home</HomeLink>)).toBe("");
});
