import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { normalizeProject } from "../src/state/normalize";

const manifest = JSON.parse(readFileSync("public/assets/manifest.json", "utf8"));
const ids = (items) => items.map(item => item.id);
const models = { characters: ids(manifest.characters), props: ids(manifest.props) };

test.each([
  ["放学后不想回家", 10],
  ["你的那一罐", 13],
])("%s imports with the bundled assets alone", (name, count) => {
  const path = `skills/storyboard/examples/${name}.storyboard.json`;
  const input = JSON.parse(readFileSync(path, "utf8"));
  const { project, warnings } = normalizeProject(input, models);
  expect(warnings).toEqual([]);
  expect(project.shots).toHaveLength(count);
  const assets = ({ actors, props }) =>
    [...actors, ...props].map(item => item.model);
  expect(project.shots.map(assets)).toEqual(input.shots.map(assets));
  expect(project.album).toEqual(input.album);
});
