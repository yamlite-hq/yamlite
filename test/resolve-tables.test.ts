import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { ownerOf, resolveConfig, resolveTables } from "../src/config.ts";
import { read, tmpRoot, write } from "./helpers.ts";

// every file under root, relative to it
function filesUnder(root: string, dir = ""): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const path = dir === "" ? e.name : `${dir}/${e.name}`;
    return e.isDirectory() ? filesUnder(root, path) : [path];
  });
}

const CONFIG = `ignore: [scratch]
tables:
  sources: {}
  people: {}
  pages:
    files: content/*/*.md
  meta:
    path: meta/list.yaml
    key: slug
  nested:
    files: data/nested/*.yaml
`;

function layout(): string {
  const root = tmpRoot();
  write(join(root, "yamlite.yaml"), CONFIG);
  // a listed table at its default place as one file next to the config
  write(join(root, "sources.yaml"), "- id: a\n");
  // a listed table with only a folder
  write(join(root, "people/ann.yaml"), "name: Ann\n");
  // tables the conventions find
  write(join(root, "tasks/a.yaml"), "title: A\n");
  write(join(root, "tasks/deep/b.yml"), "title: B\n");
  write(join(root, "colors.yml"), "- id: red\n");
  // a root YAML file that is not a list, and one of several documents, are no tables
  write(join(root, "settings.yaml"), "a: 1\n");
  write(join(root, "lock.yaml"), "a: 1\n---\nb: 2\n");
  // a folder of other files is no table; ignored and hidden entries are skipped
  write(join(root, "notes/readme.md"), "# notes\n");
  write(join(root, "scratch/a.yaml"), "x: 1\n");
  write(join(root, ".hidden/a.yaml"), "x: 1\n");
  write(join(root, "content/guide/ja.md"), "# ja\n");
  write(join(root, "meta/list.yaml"), "- slug: a\n");
  // a declared files table inside a convention folder takes its files from it
  write(join(root, "data/nested/n.yaml"), "x: 1\n");
  write(join(root, "data/top.yaml"), "x: 1\n");
  return root;
}

test("resolveTables finds from file paths the tables resolveConfig finds on disk", () => {
  const root = layout();
  const files = filesUnder(root);
  const fromDisk = resolveConfig({ root }).tables;
  const fromPaths = resolveTables(root, CONFIG, files, (f) => read(join(root, f)));
  expect(fromPaths).toEqual(fromDisk);
  expect(fromPaths.map((t) => t.name).sort()).toEqual(
    ["colors", "data", "meta", "nested", "pages", "people", "sources", "tasks"].sort(),
  );
});

test("ownerOf over resolveTables names the table and key of each file", () => {
  const root = "/repo";
  const files = ["sources.yaml", "tasks/deep/b.yml", "content/guide/ja.md", "colors.yml", "notes/a.md"];
  const tables = resolveTables(root, CONFIG, files);
  const owner = (f: string) => {
    const o = ownerOf(tables, join(root, f));
    return o && { table: o.spec.name, key: o.key, keyColumn: o.spec.key, mode: o.spec.mode };
  };
  expect(owner("sources.yaml")).toEqual({ table: "sources", key: null, keyColumn: "id", mode: "list" });
  expect(owner("notes/a.md")).toBeNull();
  expect(owner("tasks/deep/b.yml")).toEqual({ table: "tasks", key: "deep/b", keyColumn: "id", mode: "files" });
  expect(owner("content/guide/ja.md")).toMatchObject({ table: "pages", key: "guide/ja" });
  expect(owner("colors.yml")).toMatchObject({ table: "colors", mode: "list" });
  expect(owner("yamlite.yaml")).toBeNull();
});

test("resolveTables counts a root YAML file it cannot read as a list", () => {
  const tables = resolveTables("/repo", "tables: {}\n", ["settings.yaml"]);
  expect(tables.map((t) => t.name)).toEqual(["settings"]);
  const read = resolveTables("/repo", "tables: {}\n", ["settings.yaml"], () => "a: 1\n");
  expect(read).toEqual([]);
});

test("resolveTables throws as resolveConfig does on a config it refuses", () => {
  expect(() => resolveTables("/repo", "tables:\n  a:\n    path: a\n", ["a/x.yaml"])).toThrow(
    /path must be a YAML file/,
  );
  expect(() => resolveTables("/repo", "tables: [\n", [])).toThrow();
});
