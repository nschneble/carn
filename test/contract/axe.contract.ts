// SPDX-License-Identifier: AGPL-3.0-or-later

// axe drops experimental and deprecated rules from a tag selection; the
// experimental ones are computed back on and the deprecated ones aren't,
// which the pinned list below asserts by their own tag rather than by name

import assert from "node:assert";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import type { AxeResults, NodeResult, Result } from "axe-core";
import type { Page } from "playwright";
import {
  errorPage,
  noSuchFile,
  noSuchRepo,
} from "../../src/html/error-page.js";
import { styleHref } from "../../src/html/styles.js";
import { renderMarkdown } from "../../src/markdown/render.js";
import {
  blobAssetPath,
  type RasterFormat,
  sniffRaster,
} from "../../src/repos/blob-asset.js";
import { headerAssetPath } from "../../src/repos/header-asset.js";
import { logRowCap } from "../../src/repos/log.js";
import {
  binaryBlob,
  blobDocument,
  imageBlob,
  pngBody,
  rawOrigin,
  sampleSource,
  textBlob,
} from "../gallery/blob.js";
import {
  binaryFile,
  changeDocument,
  commitDocument,
  detail,
  noisyFiles,
  textFile,
} from "../gallery/commit.js";
import { commits, log, logDocument } from "../gallery/commit-log.js";
import { galleryCss, galleryDocument } from "../gallery/document.js";
import {
  branches,
  quietBranch,
  refList,
  refsDocument,
} from "../gallery/refs.js";
import { hoverSimulation, indexDocument } from "../gallery/repo-index.js";
import { committedHeader, showDocument, view } from "../gallery/repo-show.js";
import { treeDocument, wideTree, withSubmodule } from "../gallery/tree.js";
import {
  type BrowserDocument,
  browser,
  closeBrowser,
} from "../support/browser.js";
import { fixtureHeaders } from "../support/fixture-repos.js";
import { renderPaths } from "../support/render-paths.js";
import { type Served, type ServedAsset, serve } from "../support/serve.js";
import { dark, light } from "../support/tokens.js";

declare const document: BrowserDocument;
declare const axe: {
  getRules(): { ruleId: string; tags: string[] }[];
  run(
    context: object,
    options: {
      runOnly: string[];
      rules: Record<string, { enabled: boolean }>;
    },
  ): Promise<AxeResults>;
};

type Audit = {
  results: AxeResults;
  forced: string[];
  unevaluated: string[];
  deprecated: string[];
};

const axeSource = createRequire(import.meta.url).resolve("axe-core");
const ruleset = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
  "best-practice",
];

const beyondWcag20 = [
  "autocomplete-valid",
  "avoid-inline-spacing",
  "target-size",
];

const experimentalInRuleset = [
  "css-orientation-lock",
  "focus-order-semantics",
  "hidden-content",
  "label-content-name-mismatch",
  "p-as-heading",
  "table-fake-caption",
  "td-has-header",
];

const retiredByAxe = [
  "aria-roledescription",
  "audio-caption",
  "landmark-complementary-is-top-level",
];

// the pair is in a served sheet, not a style attribute: the app's own
// style-src 'self' drops an inline one and takes the defect with it
const plantedContrastCss = `.faint {
  color: #d3d3d3;
  background: #ffffff;
}`;

// no lang attribute on purpose: html-has-lang is one of the three planted
const plantedFailures = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Planted failures</title>
    <link rel="stylesheet" href="/planted-failures.css" />
  </head>
  <body>
    <main>
      <h1>Three defects</h1>
      <p class="faint">This pair measures 1.5 to 1</p>
      <img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" width="40" height="40" />
    </main>
  </body>
</html>
`;

const plantedNameMismatch = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Planted name mismatch</title>
  </head>
  <body>
    <main>
      <h1>One defect</h1>
      <button type="button" aria-label="Close">Save changes</button>
    </main>
  </body>
</html>
`;

const tableSource = `| Ref                    | Kind   | Note              |
| ---------------------- | ------ | ----------------- |
| \`main\`               | branch | the default       |
| \`v1.0.0\`             | tag    | signed, annotated |
| \`14-conflict-output\` | branch | ahead by 3        |
`;

const renderedTable = renderMarkdown(tableSource, {
  repo: "linklater",
  rev: "main",
}).value;

// repoint at the shared page shell once a wave gives markdown one
const readmeTable = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Rendered README table · Càrn</title>
    <link rel="stylesheet" href="${styleHref}" />
  </head>
  <body>
    <main id="main" tabindex="-1">
      <h1 class="t-label">Refs</h1>
      ${renderedTable}
    </main>
  </body>
</html>
`;

const buckets = ["violations", "incomplete", "passes", "inapplicable"] as const;
const galleryHref = "/gallery.css";

const fixtures: Record<string, string> = {
  "/gallery": galleryDocument(galleryHref),
  "/readme-table": readmeTable,
  "/planted-failures": plantedFailures,
  "/planted-name-mismatch": plantedNameMismatch,
};

const styles: Record<string, string> = {
  [galleryHref]: galleryCss,
  "/planted-failures.css": plantedContrastCss,
};

// nothing has been said about a repo pushed into existence, so this is
// also the state the description's dash is audited in
const emptyRepo = view({
  description: null,
  tip: null,
  entries: [],
  readme: null,
  license: null,
});

// a commit that leaves nothing behind: the history exists and the tree
// doesn't, so the page owes a different sentence than a repo with no commits
const emptiedTree = view({
  entries: [],
  readme: null,
  license: null,
});

// the show page's only external subresource; without it the audited
// header is a broken image and the committed path goes unmeasured
const headerAssets: Record<string, ServedAsset> = {
  [headerAssetPath("linklater", committedHeader.light)]: {
    type: "image/svg+xml",
    body: fixtureHeaders.light,
  },
  [headerAssetPath("linklater", committedHeader.dark)]: {
    type: "image/svg+xml",
    body: fixtureHeaders.dark,
  },
  [blobAssetPath("linklater", {
    oid: imageBlob.oid,
    format: sniffRaster(pngBody) as RasterFormat,
  })]: { type: "image/png", body: pngBody },
};

// one document per state: nothing is stamped, so the two render paths
// audit the same bytes under two system preferences
const states = {
  populated: indexDocument(),
  hover: indexDocument({ hover: true }),
  empty: indexDocument({ repos: [] }),
  show: showDocument(),
  "show-all": showDocument({ showAll: true }),
  "show-bare": showDocument({ repo: view({ readme: null, license: null }) }),
  "show-new": showDocument({ repo: emptyRepo }),
  "show-empty": showDocument({ repo: emptiedTree }),
  "show-header": showDocument({ repo: view({ header: committedHeader }) }),
  "not-found": errorPage({ failure: noSuchRepo("linklater") }),
  "no-file": errorPage({ failure: noSuchFile("linklater", "src/nowhere.ts") }),
  blob: blobDocument(),
  "blob-image": blobDocument({ blob: imageBlob, rawOrigin }),

  // sheetWire squeezes the budget until the page truncates; this line
  // holds from 28,850 to 28,918
  "blob-cut": blobDocument({ rawOrigin, sheetWire: 28_884 }),

  "blob-binary": blobDocument({
    blob: binaryBlob("media/clip.mp4", 4_404_019),
    rawOrigin,
  }),

  "commits-tail": logDocument({
    log: log({ commits: commits(9), more: false }),
  }),

  // sheetWire squeezes the budget until the page truncates; this line
  // holds from 25,666 to 25,966
  "commit-cut": commitDocument({
    commit: detail({ files: noisyFiles(12, 8) }),
    sheetWire: 25_816,
  }),

  "commits-none": logDocument({ log: log({ commits: [], more: false }) }),
  commits: logDocument(),
  commit: commitDocument(),
  "commit-binary": commitDocument({ commit: detail({ files: [binaryFile] }) }),
  "commit-file": changeDocument("src/reader.ts"),
  branches: refsDocument(),
  "branches-cut": refsDocument({ list: refList("branch", { more: true }) }),
  "branches-none": refsDocument({ list: refList("branch", { refs: [] }) }),

  "branches-quiet": refsDocument({
    list: refList("branch", { refs: [quietBranch, ...branches.slice(0, 2)] }),
  }),

  tags: refsDocument({ kind: "tag" }),
  "tags-none": refsDocument({ list: refList("tag", { refs: [] }) }),
  tree: treeDocument(),
  "tree-cut": treeDocument({ tree: wideTree }),
  "tree-all": treeDocument({ tree: wideTree, showAll: true }),
  "tree-sub": treeDocument({ tree: withSubmodule }),
};

for (const [state, markup] of Object.entries(states)) {
  fixtures[`/${state}`] = markup;
}

// a path carries no space to break at, so whichever element holds one
// decides on its own whether the page scrolls sideways
const committedPath = "prisma/migrations/20260824223229_init/migration.sql";
const requestedPath = `objects/pack/${"0123456789abcdef".repeat(5)}.pack`;

const longDirectory = `vendored_${"dependency_".repeat(6)}snapshots`;
const longFile = `${"generated_".repeat(7)}schema.ts`;

const reflowCases = [
  { path: "/error-long-path", selector: ".empty p", width: 320 },
  { path: "/blob-long-path", selector: "h1.t-item", width: 320 },
  {
    path: "/blob-long-name",
    selector: ".list-nav li[aria-current]",
    width: 320,
  },
  {
    path: "/blob-long-name",
    selector: ".list-nav li:nth-last-child(2)",
    width: 320,
  },
  { path: "/tree-sub", selector: ".is-sub .name > *", width: 375 },
  { path: "/commit-long-name", selector: ".files .name > *", width: 320 },
  {
    path: "/change-long-name",
    selector: ".list-nav li[aria-current]",
    width: 320,
  },
];

fixtures["/blob-long-path"] = blobDocument({
  blob: textBlob(committedPath, sampleSource),
});

fixtures["/blob-long-name"] = blobDocument({
  blob: textBlob(`${longDirectory}/${longFile}`, sampleSource),
});

const longChange = detail({
  files: [textFile(`${longDirectory}/${longFile}`, 3, 1)],
});

fixtures["/commit-long-name"] = commitDocument({ commit: longChange });

fixtures["/change-long-name"] = changeDocument(`${longDirectory}/${longFile}`, {
  commit: longChange,
});

fixtures["/error-long-path"] = errorPage({
  failure: noSuchFile("linklater", requestedPath),
});

let site: Served;

before(async () => {
  site = await serve({
    documents: fixtures,
    styles,
    assets: headerAssets,
    extraCss: hoverSimulation,
  });
});

after(async () => {
  await closeBrowser();
  await site?.close();
});

const families = ["Carn Sans", "Carn Mono"];

async function fontState(page: Page): Promise<Record<string, string[]>> {
  return page.evaluate(
    (wanted) =>
      Object.fromEntries(
        wanted.map((family) => [
          family,
          [...document.fonts]
            .filter((face) => face.family === family)
            .map((face) => face.status),
        ]),
      ),
    families,
  );
}

// document.fonts.check() answers true for a family with no face, and false
// for a face the page has not demanded yet
async function expectFonts(page: Page, where: string): Promise<void> {
  const state = await fontState(page);

  for (const family of families) {
    const faces = state[family] ?? [];
    const seen = `${where} rendered ${family} as [${faces.join(", ") || "no face at all"}]`;

    assert.ok(
      faces.length > 0 && !faces.includes("error"),
      `${seen}, so the audit measured a fallback face and every font-sensitive rule (target-size above all) sized the wrong glyphs`,
    );
    assert.ok(
      faces.includes("loaded"),
      `${seen}, so nothing on the page ever asked for ${family} and its metrics went unmeasured`,
    );
  }
}

// Playwright's default viewport is 1280 wide and sits above the sheet's
// only breakpoint; Tuffgal captures 375+1440, which bracket the breakpoint
const narrowWidth = 375;
const wideWidth = 1440;
const auditWidths = [narrowWidth, wideWidth];

// mirrors the sheet's one @media (min-width: 640px)
const breakpoint = 640;

async function audit(
  load: (page: Page) => Promise<void>,
  colorScheme: "light" | "dark",
  fonts: string | null,
  width: number,
): Promise<Audit> {
  const page = await (await browser()).newPage();

  try {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    await load(page);
    await page.evaluate(() => document.fonts.ready);
    if (fonts) await expectFonts(page, fonts);

    return await page.evaluate(async (tags) => {
      const selected = new Set(tags);
      const inSelection = axe
        .getRules()
        .filter((rule) => rule.tags.some((tag) => selected.has(tag)));
      const forced = inSelection
        .filter((rule) => rule.tags.includes("experimental"))
        .map((rule) => rule.ruleId)
        .sort();

      const results = await axe.run(document, {
        runOnly: tags,
        rules: Object.fromEntries(forced.map((id) => [id, { enabled: true }])),
      });

      const evaluated = new Set(
        (["violations", "incomplete", "passes", "inapplicable"] as const)
          .flatMap((bucket) => results[bucket])
          .map((rule) => rule.id),
      );

      return {
        results,
        forced,
        unevaluated: inSelection
          .map((rule) => rule.ruleId)
          .filter((id) => !evaluated.has(id))
          .sort(),
        deprecated: inSelection
          .filter((rule) => rule.tags.includes("deprecated"))
          .map((rule) => rule.ruleId)
          .sort(),
      };
    }, ruleset);
  } finally {
    await page.close();
  }
}

// every audit navigates: page.setContent leaves the document at
// about:blank, where the sheet's root-relative @font-face src cannot
// resolve and the whole audit silently measures the system fallback;
// the served CSP blocks addScriptTag, so an init script goes over CDP
async function fetched(
  path: string,
  colorScheme: "light" | "dark",
  fonts: string | null = path,
  width: number = wideWidth,
): Promise<Audit> {
  return audit(
    async (page) => {
      await page.addInitScript({ path: axeSource });
      await page.goto(`${site.origin}${path}`);
    },
    colorScheme,
    fonts,
    width,
  );
}

let planted = 0;

// a gallery served against a doctored copy of its own stylesheet, so a
// planted regression reaches the audit the way a real one would
async function galleryOn(
  css: string,
  colorScheme: "light" | "dark",
  where: string,
): Promise<Audit> {
  planted += 1;
  const path = `/planted-${planted}`;
  styles[`${path}.css`] = css;
  fixtures[path] = galleryDocument(`${path}.css`);

  return fetched(path, colorScheme, where);
}

function report(found: Result[]): string {
  return found
    .map((rule) => `${rule.id} (${rule.impact}) ${rule.nodes[0]?.html ?? ""}`)
    .join("\n");
}

// hiddenContentEvaluate only ever returns undefined or true, so this rule
// can never violate; its incomplete isn't a deferred verdict
const alwaysIncomplete = new Set(["hidden-content"]);

// axe declines contrast on the decorative arrow's non-text glyph
function nonText(node: NodeResult): boolean {
  return node.any.some(
    (check) =>
      check.id === "color-contrast" &&
      (check.data as { messageKey?: string } | null)?.messageKey === "nonBmp",
  );
}

// the exemption above is only safe while the arrow inherits its parent's
// color; pin that a passing ancestor still covers each exempted node
function coveredByAPass(results: AxeResults, node: NodeResult): boolean {
  const contrast = results.passes.find((rule) => rule.id === "color-contrast");
  return (
    contrast?.nodes.some((passed) => passed.html.includes(node.html)) ?? false
  );
}

function decided(results: AxeResults): void {
  const undecided = results.incomplete.flatMap((rule) =>
    rule.nodes
      .filter(
        (node) =>
          !alwaysIncomplete.has(rule.id) &&
          !(nonText(node) && coveredByAPass(results, node)),
      )
      .map((node) => `${rule.id} ${node.html}`),
  );

  assert.deepStrictEqual(
    undecided,
    [],
    `axe reached no verdict on these, so the clean violations list is measuring fewer nodes than it looks like:\n${undecided.join("\n")}`,
  );
}

// a clean violations list says nothing about how many nodes reached a
// verdict; a gradient, translucent fill, or background image moves
// contrast nodes from decided to incomplete with every gate still green,
// so count what color-contrast actually measured and settled
function measured(results: AxeResults, id: string): number {
  return (["violations", "passes"] as const).reduce(
    (total, bucket) =>
      total +
      (results[bucket].find((rule) => rule.id === id)?.nodes.length ?? 0),
    0,
  );
}

function contrastPin(results: AxeResults, where: string, pinned: number): void {
  const undecided = results.incomplete.find(
    (rule) => rule.id === "color-contrast",
  );

  assert.strictEqual(
    undecided?.nodes.filter((node) => !nonText(node)).length ?? 0,
    0,
    `${where}: color-contrast reached no verdict on a text node, so the gate is green over an unmeasured one`,
  );

  assert.strictEqual(
    measured(results, "color-contrast"),
    pinned,
    `${where}: color-contrast settled a different number of nodes than the ${pinned} pinned here. A gradient, translucent fill, or background image moves nodes out of the decided set with the violations list still empty`,
  );
}

// measured once per fixture, identical in both schemes: the two paths
// audit the same bytes and differ only in which token block applies
const contrastNodes: Record<string, number> = {
  gallery: 63,
  populated: 24,
  hover: 24,
  empty: 6,
  show: 108,
  "show-all": 201,
  "show-bare": 79,
  "show-new": 12,
  "show-empty": 11,
  "show-header": 108,
  "not-found": 7,
  "no-file": 7,
  blob: 77,
  "blob-cut": 15,
  "blob-image": 12,
  "blob-binary": 13,
  commits: 57,
  "commits-tail": 35,
  "commits-none": 9,
  commit: 41,
  "commit-cut": 136,
  "commit-binary": 21,
  "commit-file": 37,
  branches: 40,
  "branches-cut": 40,
  "branches-none": 8,
  "branches-quiet": 20,
  tags: 30,
  "tags-none": 8,
  tree: 53,
  "tree-cut": 77,
  "tree-all": 170,
  "tree-sub": 24,
};

const foldedContrastNodes: Record<string, number> = {
  branches: 16,
  "branches-cut": 16,
  "branches-quiet": 11,
  gallery: 58,
  hover: 9,
  populated: 9,
  show: 63,
  "show-all": 102,
  "show-bare": 34,
  "show-header": 63,
  tags: 15,
  tree: 26,
  "tree-all": 71,
  "tree-cut": 32,
  "tree-sub": 14,
};

for (const width of auditWidths) {
  for (const path of renderPaths) {
    for (const state of ["gallery", ...Object.keys(states)]) {
      test(`no axe violations on the ${state} page, ${path.name} at ${width}px`, async () => {
        const { results } = await fetched(
          `/${state}`,
          path.colorScheme,
          `/${state}`,
          width,
        );

        assert.deepStrictEqual(
          results.violations.map((rule) => rule.id),
          [],
          report(results.violations),
        );
        decided(results);
        contrastPin(
          results,
          `${state} ${path.name} at ${width}px`,
          (width < breakpoint ? foldedContrastNodes[state] : undefined) ??
            (contrastNodes[state] as number),
        );
      });
    }
  }
}

// the densest hit area in the product; the log's subject is the row's link
// to that commit, so it's rendered at every width
test("every link in a commit row reaches a target-size verdict", async (t) => {
  for (const width of auditWidths) {
    for (const path of renderPaths) {
      const { results } = await fetched(
        "/commits",
        path.colorScheme,
        "/commits",
        width,
      );
      const columns = 3;
      const where = `${path.name} at ${width}px`;
      const settled = (["violations", "passes"] as const).flatMap(
        (bucket) =>
          results[bucket].find((rule) => rule.id === "target-size")?.nodes ??
          [],
      );
      // the cell carries the column class, not the link inside it, so the
      // selector axe reports is what says which column a target sits in
      const rows = settled.filter((node) =>
        node.target.some((target) => /\.(name|msg|age)\b/.test(String(target))),
      );

      assert.strictEqual(
        results.incomplete.find((rule) => rule.id === "target-size")?.nodes
          .length ?? 0,
        0,
        `${where}: target-size reached no verdict on a commit row link`,
      );
      assert.strictEqual(
        rows.length,
        logRowCap * columns,
        `${where}: target-size settled ${rows.length} of the ${logRowCap * columns} links sixteen commit rows carry there`,
      );
      t.diagnostic(`${where}: ${rows.length} row targets settled`);
    }
  }
});

// the three columns hold at every width, so the band holds at every width
// too; no breakpoint at which a row link stops being a target of its own
test("a commit row link clears 24px at both widths", async (t) => {
  const page = await (await browser()).newPage();

  try {
    for (const width of [narrowWidth, wideWidth]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${site.origin}/commits`);
      await page.evaluate(() => document.fonts.ready);

      const heights = await page
        .locator(".log tbody .row")
        .first()
        .evaluate((row) =>
          [...row.querySelectorAll("a")]
            .filter((link) => link.getClientRects().length > 0)
            .map((link) => link.getBoundingClientRect().height),
        );

      const columns = 3;

      assert.strictEqual(
        heights.length,
        columns,
        `${width}px: the row lays out ${heights.length} links, not the ${columns} its columns carry there`,
      );
      for (const height of heights) {
        assert.ok(
          height >= 24,
          `${width}px: a row link is ${height}px tall, under the 24px floor`,
        );
      }
      t.diagnostic(`${width}px: row links ${heights.join(", ")}px tall`);
    }
  } finally {
    await page.close();
  }
});

test("every link in a ref row reaches a target-size verdict", async (t) => {
  for (const path of renderPaths) {
    const { results } = await fetched("/branches", path.colorScheme);
    const settled = (["violations", "passes"] as const).flatMap(
      (bucket) =>
        results[bucket].find((rule) => rule.id === "target-size")?.nodes ?? [],
    );
    const rows = settled.filter((node) =>
      /commits\?ref=/.test(node.html),
    ).length;

    assert.strictEqual(
      results.incomplete.find((rule) => rule.id === "target-size")?.nodes
        .length ?? 0,
      0,
      `${path.name}: target-size reached no verdict on a ref row link`,
    );
    assert.strictEqual(
      rows,
      branches.length,
      `${path.name}: target-size settled ${rows} of the ${branches.length} links ${branches.length} ref rows carry`,
    );
    t.diagnostic(`${path.name}: ${rows} ref row targets settled`);
  }
});

// the cut is squeezed out of the cap rather than the file's length, so a
// formula change could quietly leave this fixture rendering whole and the
// truncated DOM shape would go unaudited with every gate still green
test("the truncated blob fixture is genuinely truncated", () => {
  const cut = states["blob-cut"];

  assert.match(cut, /<p class="t-note" id="blob-cut">Showing the first /);
  assert.match(
    cut,
    /Showing the first line of/,
    "the one-line fixture counts where the noun alone says it",
  );
  assert.match(cut, /aria-describedby="blob-cut"/);
  assert.ok(cut.includes("Show entire file"));
  assert.doesNotMatch(
    states.blob,
    /id="blob-cut"/,
    "the whole-file fixture is truncated too, so the pair proves no contrast",
  );
});

// the cut is squeezed out of the room rather than the commit's size, so a
// formula change could leave this fixture rendering whole and the state
// where an inlined diff sits beside a link would go unaudited
test("the cut commit fixture really is cut", () => {
  const cut = states["commit-cut"];
  const inlined = [...cut.matchAll(/<pre class="src diff"/g)].length;
  const linked = [
    ...cut.matchAll(/href="\/r\/linklater\/commits\/[0-9a-f]+\//g),
  ].length;

  assert.ok(inlined > 0, "nothing inlined, so the page under audit is a list");
  assert.ok(linked > 0, "nothing linked, so the whole commit fitted");
  assert.strictEqual(
    [...states.commit.matchAll(/href="\/r\/linklater\/commits\/[0-9a-f]+\//g)]
      .length,
    0,
    "the whole-commit fixture links a file too, so the pair proves no contrast",
  );
});

test("every audited fixture has a pinned contrast count", () => {
  assert.deepStrictEqual(
    Object.keys(contrastNodes).sort(),
    ["gallery", ...Object.keys(states)].sort(),
    "a fixture was added or dropped without its contrast count, so the loop above would pin undefined and settle nothing",
  );
  assert.deepStrictEqual(
    Object.keys(foldedContrastNodes).filter(
      (state) => !(state in contrastNodes),
    ),
    [],
    "a folded count names a fixture that no longer exists, so it pins nothing at the narrow width",
  );
});

// a 404 header is still alt="", so axe stays clean over a broken image
test("the committed header the audit renders is a real 4:1 image", async (t) => {
  const page = await (await browser()).newPage();

  assert.ok(
    states["show-header"].includes("<picture>"),
    "the show-header fixture skipped the <picture> branch, which is the only thing that resolves two committed slots now that nothing is stamped",
  );

  try {
    for (const path of renderPaths) {
      await page.emulateMedia({ colorScheme: path.colorScheme });
      await page.goto(`${site.origin}/show-header`);

      const measured = await page.locator("img.hdr").evaluate((node) => {
        const image = node as HTMLImageElement;
        const box = image.getBoundingClientRect();
        return {
          natural: [image.naturalWidth, image.naturalHeight],
          ratio: box.width / box.height,
        };
      });

      assert.deepStrictEqual(
        measured.natural,
        [1600, 400],
        `the ${path.name} header decoded to ${measured.natural.join("x")}, so the audit measured a broken or off-spec image`,
      );
      assert.ok(
        Math.abs(measured.ratio - 4) < 0.02,
        `the ${path.name} header box is ${measured.ratio.toFixed(3)}:1, not 4:1`,
      );
      t.diagnostic(`${path.name}: ${measured.ratio.toFixed(3)}:1`);
    }
  } finally {
    await page.close();
  }
});

// axe rewrites its target selectors whenever the row's shape moves, so the
// wash is read off the verdict itself rather than off a generated path
test("the hover wash is what color-contrast measured the row against", async (t) => {
  for (const path of renderPaths) {
    const { results } = await fetched("/hover", path.colorScheme);
    const contrast: Result | undefined = results.passes.find(
      (rule) => rule.id === "color-contrast",
    );

    assert.ok(
      contrast,
      `color-contrast evaluated nothing on the ${path.name} hover fixture, so the stylesheet never reached the page and a clean run proves nothing`,
    );

    const fill = (path.palette === "dark" ? dark : light).get("--accent-fill");
    assert.ok(fill, "--accent-fill is undeclared");

    const washed = contrast.nodes.filter((node) =>
      node.any.some(
        (check) =>
          check.id === "color-contrast" &&
          (
            check.data as { bgColor?: string } | null
          )?.bgColor?.toLowerCase() === fill.toLowerCase(),
      ),
    );

    assert.ok(
      washed.length > 0,
      `color-contrast settled nothing against ${fill} on the ${path.name} hover fixture, so the wash the row takes is unmeasured`,
    );
    t.diagnostic(`${path.name}: ${washed.length} nodes settled on ${fill}`);
  }
});

test("the ruleset's experimental rules are the ones forced on", async () => {
  const { forced } = await fetched("/gallery", "dark");

  assert.deepStrictEqual(
    forced,
    experimentalInRuleset,
    "the computed override no longer matches the pinned set, so axe has added or dropped an experimental rule under these tags; read the diff and decide what to do",
  );
});

test("only axe's own deprecated rules go unevaluated", async () => {
  const { unevaluated, deprecated } = await fetched("/gallery", "dark");

  assert.deepStrictEqual(
    unevaluated,
    retiredByAxe,
    "a rule the ruleset selects didn't execute and isn't one of the deprecated rules held off deliberately; axe is excluding it by a mechanism this file doesn't know about",
  );

  assert.deepStrictEqual(
    deprecated,
    retiredByAxe,
    "the pinned list is no longer exactly the rules axe itself tags deprecated, so it's drifted into a list of rules this project abandoned",
  );
});

test("the rules above WCAG 2.0 report which of them found anything", async (t) => {
  const { results } = await fetched("/gallery", "dark");
  const bucketOf = (name: string) =>
    buckets.find((bucket) => results[bucket].some((rule) => rule.id === name));

  for (const name of beyondWcag20) {
    const landed = bucketOf(name);

    assert.ok(
      landed,
      `${name} is in no bucket, so the ruleset stopped loading it; wcag21a, wcag21aa, and wcag22aa are pinned by criterion 11, not decoration`,
    );
    assert.notStrictEqual(landed, "violations", `${name} is violated`);
    t.diagnostic(`${name}: ${landed}`);
  }

  for (const name of experimentalInRuleset) {
    const landed = bucketOf(name);

    assert.ok(
      landed,
      `${name} isn't in a bucket, so the rules override stopped forcing it on; axe leaves every experimental rule out of tag selection`,
    );
    assert.notStrictEqual(landed, "violations", `${name} is violated`);
    t.diagnostic(`${name}: ${landed}`);
  }

  const hitAreas = results.passes.find((rule) => rule.id === "target-size");
  assert.ok(
    hitAreas && hitAreas.nodes.length > 0,
    "target-size evaluated nothing, so wcag22aa pins no hit area and the repo row rests on the screenshot baseline alone",
  );
  t.diagnostic(`target-size evaluated ${hitAreas.nodes.length} hit areas`);
});

// the server cannot know a client's viewport or font metrics, so the
// block carries tabindex unconditionally; it only proves anything when the
// fixture's longest line really does overflow
test("the source block is a focusable scroll region on the widest path", async (t) => {
  for (const path of renderPaths) {
    const { results } = await fetched("/blob", path.colorScheme);
    const focusable = results.passes.find(
      (rule) => rule.id === "scrollable-region-focusable",
    );

    assert.ok(
      focusable && focusable.nodes.length > 0,
      `scrollable-region-focusable evaluated nothing on the ${path.name} blob page, so the fixture's longest line no longer overflows`,
    );
    t.diagnostic(`${path.name}: ${focusable.nodes.length} scroll region`);
  }

  const page = await (await browser()).newPage();

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${site.origin}/blob`);

    const overflow = await page.locator("pre.src").evaluate((node) => ({
      scroll: node.scrollWidth,
      client: node.clientWidth,
      tabindex: node.getAttribute("tabindex"),
      role: node.getAttribute("role"),
    }));

    assert.ok(
      overflow.scroll > overflow.client,
      `the block scrolls to ${overflow.scroll} inside ${overflow.client} at 1440px, so nothing overflows`,
    );
    assert.strictEqual(overflow.tabindex, "0");
    assert.strictEqual(overflow.role, "region");
  } finally {
    await page.close();
  }
});

// 1.4.10 asks for nothing lost and nothing scrolled in two directions at
// narrow widths, which axe cannot see: it reads the DOM, not the layout
test("narrow content reflows rather than scrolling the page", async (t) => {
  const page = await (await browser()).newPage();

  try {
    const overflowing: string[] = [];

    for (const { path, selector, width } of reflowCases) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${site.origin}${path}`);
      await page.evaluate(() => document.fonts.ready);

      const carrier = await page
        .locator(selector)
        .first()
        .evaluate((node) => ({
          scroll: node.scrollWidth,
          client: node.clientWidth,
        }));

      const sideways = await page
        .locator("html")
        .evaluate((node) => node.scrollWidth);

      if (carrier.client === 0) {
        overflowing.push(`${selector} on ${path} renders no box to fit`);
      }

      if (carrier.scroll > carrier.client) {
        overflowing.push(
          `${selector} on ${path} wants ${carrier.scroll}px inside ${carrier.client}px, so it runs past its box`,
        );
      }

      if (sideways > width) {
        overflowing.push(
          `${path} scrolls to ${sideways}px inside a ${width}px viewport`,
        );
      }

      t.diagnostic(
        `${path} ${selector}: ${carrier.scroll} in ${carrier.client}`,
      );
    }

    assert.deepStrictEqual(overflowing, [], overflowing.join("\n"));
  } finally {
    await page.close();
  }
});

// LAYOUT §02's rule is split by column: a name is the link text and cannot
// lose characters, a subject is metadata and can; the header cell carries
// its own nowrap, so this reads a tbody cell's child
test("the name wraps and the subject ellipses", async () => {
  const page = await (await browser()).newPage();

  try {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(`${site.origin}/show-all`);

    const name = await page
      .locator(".tree tbody .row:not(.is-sub) .name > *")
      .first()
      .evaluate((node) => ({
        wrap: getComputedStyle(node).whiteSpace,
        clipped: getComputedStyle(node).textOverflow,
        anywhere: getComputedStyle(node).overflowWrap,
      }));

    assert.strictEqual(name.wrap, "normal", "the name still refuses to wrap");
    assert.strictEqual(name.clipped, "clip", "the name still ellipses");
    assert.strictEqual(
      name.anywhere,
      "anywhere",
      "nothing breaks a name with no space in it, so a long one overflows",
    );

    await page.setViewportSize({ width: 1440, height: 900 });
    const subject = await page
      .locator(".tree tbody .row:not(.is-sub) .msg > *")
      .first()
      .evaluate((node) => ({
        wrap: getComputedStyle(node).whiteSpace,
        clipped: getComputedStyle(node).textOverflow,
      }));

    assert.strictEqual(subject.wrap, "nowrap");
    assert.strictEqual(subject.clipped, "ellipsis");
  } finally {
    await page.close();
  }
});

// a token reads back as the hex the sheet declares; a background reads
// back as the rgb the browser resolved it to
function rgb(token: string): string {
  const hex = token.trim().replace("#", "");
  const channels = [0, 2, 4].map((at) =>
    Number.parseInt(hex.slice(at, at + 2), 16),
  );

  return `rgb(${channels.join(", ")})`;
}

// the name is the tree row's only link, so the wash is on the name cell:
// hovering the cell washes it and hovering the row's plain text doesn't
test("the tree row's link fills its cell and the wash stops there", async (t) => {
  const page = await (await browser()).newPage();

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${site.origin}/show`);

    const cell = page.locator(".tree tbody .row:not(.is-sub) .name").first();
    const filled = await cell.evaluate((node) => {
      const link = node.firstElementChild as HTMLElement;
      return {
        tag: link.tagName,
        display: getComputedStyle(link).display,
        covers:
          link.getBoundingClientRect().width /
          node.getBoundingClientRect().width,
        cells: node.parentElement?.children.length ?? 0,
      };
    });

    assert.strictEqual(filled.tag, "A", "a linking row isn't an anchor");
    assert.strictEqual(
      filled.display,
      "block",
      "the name link isn't a block, so it no longer fills its own cell",
    );
    assert.ok(
      filled.covers > 0.99,
      `the name link covers ${filled.covers.toFixed(2)} of its cell`,
    );
    assert.strictEqual(
      filled.cells,
      2,
      `the tree row lays out ${filled.cells} cells, so a column collapsed`,
    );

    const fill = rgb(
      await cell.evaluate((node) =>
        getComputedStyle(node).getPropertyValue("--accent-fill"),
      ),
    );
    const subject = page.locator(".tree tbody .row:not(.is-sub) .msg").first();
    const read = () =>
      cell.evaluate((node) => getComputedStyle(node).backgroundColor);

    const rest = await read();
    await cell.hover();
    const washed = await read();

    assert.strictEqual(washed, fill, "the hover wash isn't --accent-fill");
    assert.notStrictEqual(
      washed,
      rest,
      "hovering the name cell changed nothing, so the wash is switched off",
    );

    await subject.hover();
    assert.strictEqual(
      await read(),
      rest,
      "hovering the subject washes the name, so the wash outruns the link",
    );
    t.diagnostic(`tree row cells: ${filled.cells}, name-cell wash ${washed}`);
  } finally {
    await page.close();
  }
});

// a submodule offers nothing, so its name takes no wash and no link
test("a gitlink row is inert", async () => {
  const page = await (await browser()).newPage();

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${site.origin}/tree-sub`);

    const row = page.locator(".tree tbody .is-sub").first();
    const cell = row.locator(".name");
    const inert = await row.evaluate((node) => ({
      tag: (node.querySelector(".name")?.firstElementChild ?? node).tagName,
      links: node.querySelectorAll("a").length,
    }));

    assert.strictEqual(inert.tag, "SPAN", "a gitlink row grew a link");
    assert.strictEqual(inert.links, 0, "a gitlink row links somewhere");

    const rest = await cell.evaluate(
      (node) => getComputedStyle(node).backgroundColor,
    );
    await cell.hover();
    const washed = await cell.evaluate(
      (node) => getComputedStyle(node).backgroundColor,
    );

    assert.strictEqual(
      washed,
      rest,
      "a gitlink name washes on hover, so it offers a target it doesn't have",
    );
  } finally {
    await page.close();
  }
});

const tableWidths = [320, narrowWidth, wideWidth];
const tablePaths = ["/populated", "/tree", "/commits", "/branches", "/commit"];
const tableColumns: Record<number, number> = { 320: 2, 375: 2, 1440: 2 };

test("every column header is legible at every width", async (t) => {
  const page = await (await browser()).newPage();

  try {
    for (const width of tableWidths) {
      await page.setViewportSize({ width, height: 900 });
      let counted = 0;

      for (const path of tablePaths) {
        await page.goto(`${site.origin}${path}`);
        await page.evaluate(() => document.fonts.ready);

        const columns = await page
          .locator(".tbl thead")
          .first()
          .evaluate((head) =>
            [...head.querySelectorAll("th")]
              .filter((cell) => cell.getClientRects().length > 0)
              // a vh header is named for the reader, not laid out for the eye
              .filter((cell) => !cell.classList.contains("vh"))
              .map((cell) => ({
                label: (cell.textContent ?? "").trim(),
                scroll: cell.scrollWidth,
                client: cell.clientWidth,
              })),
          );

        for (const column of columns) {
          assert.ok(
            column.label.length > 0,
            `${path} at ${width}px leaves a column unnamed`,
          );
          assert.ok(
            column.scroll <= column.client,
            `${path} at ${width}px cuts ${column.label} to ${column.client}px of the ${column.scroll}px it needs`,
          );
        }

        counted += columns.length;
      }

      const wanted = tableColumns[width] as number;

      assert.strictEqual(
        counted,
        wanted,
        `${width}px lays out ${counted} column headers, not the ${wanted} the five tables carry there`,
      );
      t.diagnostic(`${width}px: ${counted} column headers whole`);
    }
  } finally {
    await page.close();
  }
});

const ruledHeads: Record<string, boolean> = {
  "/populated": false,
  "/tree": false,
  "/commits": false,
  "/branches": false,
  "/commit": true,
};

test("only a visible header row draws a rule under its labels", async () => {
  const page = await (await browser()).newPage();

  try {
    for (const path of renderPaths) {
      await page.emulateMedia({ colorScheme: path.colorScheme });

      for (const width of [narrowWidth, wideWidth]) {
        await page.setViewportSize({ width, height: 900 });

        for (const [route, ruled] of Object.entries(ruledHeads)) {
          await page.goto(`${site.origin}${route}`);

          const table = page.locator(".tbl").first();
          const soft = await table
            .locator("tbody td")
            .first()
            .evaluate((cell) => getComputedStyle(cell).borderBottomColor);
          const heads = await table.locator("thead th").evaluateAll((cells) =>
            cells.map((cell) => ({
              hidden: cell.classList.contains("vh"),
              width: getComputedStyle(cell).borderBottomWidth,
              color: getComputedStyle(cell).borderBottomColor,
            })),
          );
          const where = `${route} at ${width}px, ${path.name}`;

          assert.ok(heads.length > 0, `${where} has no header row`);

          for (const head of heads) {
            assert.strictEqual(head.hidden, !ruled, `${where} header class`);
            assert.strictEqual(
              head.width,
              ruled ? "1px" : "0px",
              `${where} header rule width`,
            );
            if (ruled) assert.strictEqual(head.color, soft, where);
          }
        }
      }
    }
  } finally {
    await page.close();
  }
});

const rowSamples = 40;

async function rowTargets(
  page: Page,
  path: string,
  width: number,
): Promise<{
  width: number;
  covered: number;
  foreign: number;
  inside: number;
  touching: number;
  targets: number;
}> {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${site.origin}${path}`);
  await page.evaluate(() => document.fonts.ready);

  return page
    .locator(".tbl tbody tr")
    .first()
    .evaluate((row, samples) => {
      const box = row.getBoundingClientRect();
      const middle = box.top + box.height / 2;
      const boxes = [...row.querySelectorAll("a")].map((link) =>
        link.getBoundingClientRect(),
      );

      // a sample landing w/in a pixel of a link's edge can round either
      // way, so the boxes are counted twice (inset + outset) and the hits
      // are bracketed
      const within = (across: number, slack: number): boolean =>
        boxes.some(
          (one) => across >= one.left - slack && across < one.right + slack,
        );

      const hit: Element[] = [];
      let foreign = 0;
      let inside = 0;
      let touching = 0;

      for (let step = 0; step < samples; step += 1) {
        const across = box.left + (box.width * (step + 0.5)) / samples;
        if (within(across, -1)) inside += 1;
        if (within(across, 1)) touching += 1;

        const link = row.ownerDocument
          .elementFromPoint(across, middle)
          ?.closest("a");
        if (!link) continue;

        hit.push(link);
        if (!row.contains(link)) foreign += 1;
      }

      return {
        width: Math.round(box.width),
        covered: hit.length,
        foreign,
        inside,
        touching,
        targets: new Set(hit).size,
      };
    }, rowSamples);
}

test("a row's targets reach exactly as far as its own links do", async (t) => {
  const page = await (await browser()).newPage();

  try {
    for (const width of tableWidths) {
      for (const [path, wanted] of [
        ["/tree", 1],
        ["/populated", 1],
        ["/commit", 1],
        ["/commits", 3],
        ["/branches", 1],
      ] as const) {
        const read = await rowTargets(page, path, width);

        assert.strictEqual(
          read.foreign,
          0,
          `${path} at ${width}px lands on a link outside its own row at ${read.foreign} of ${rowSamples} points`,
        );
        assert.ok(
          read.covered >= read.inside,
          `${path} at ${width}px lays out ${read.inside} of ${rowSamples} points inside a link box but only ${read.covered} land on one, so something covers its own link`,
        );
        assert.ok(
          read.covered <= read.touching,
          `${path} at ${width}px leads somewhere at ${read.covered} of ${rowSamples} points, past the ${read.touching} its links occupy; a target is stretched beyond its own box`,
        );
        assert.strictEqual(
          read.targets,
          wanted,
          `${path} at ${width}px covers its row with ${read.targets} target(s), wanted ${wanted}`,
        );

        const share = ((read.covered / rowSamples) * 100).toFixed(0);
        t.diagnostic(
          `${path} at ${width}px: ${read.width}px row, ${read.targets} target(s) over ${share}%`,
        );
      }
    }
  } finally {
    await page.close();
  }
});

test("a rendered README table exercises the table rules", async (t) => {
  const { results } = await fetched("/readme-table", "dark");

  assert.deepStrictEqual(
    results.violations.map((rule) => rule.id),
    [],
    report(results.violations),
  );

  for (const name of ["table-fake-caption", "td-has-header"]) {
    const passed = results.passes.find((rule) => rule.id === name);

    assert.ok(
      passed && passed.nodes.length > 0,
      `${name} evaluated no table, so forcing it on buys nothing; the fixture stopped rendering a table, or markdown-it stopped emitting one`,
    );
    t.diagnostic(`${name} passed on ${passed.nodes.length} table`);
  }
});

test("axe reports a planted failure", async () => {
  const { results } = await fetched("/planted-failures", "light", null);
  const found = results.violations;

  for (const rule of ["html-has-lang", "image-alt", "color-contrast"]) {
    assert.ok(
      found.some((violation) => violation.id === rule),
      `axe did not report ${rule}, so a clean gallery run proves nothing:\n${report(found)}`,
    );
  }
});

test("axe reports a planted accessible name mismatch", async () => {
  const { results } = await fetched("/planted-name-mismatch", "light", null);
  const found = results.violations;

  assert.ok(
    found.some((violation) => violation.id === "label-content-name-mismatch"),
    `a button labeled "Close" over the words "Save changes" went unreported, so the rules override isn't reaching axe:\n${report(found)}`,
  );
});

test("axe reads the gallery's own stylesheet, in both palettes", async () => {
  const planted = [
    {
      palette: "dark",
      from: "\n  --ink: #f2f4f4;",
      to: "\n  --ink: #1a1c1c;",
    },
    {
      palette: "light",
      from: "\n    --ink: #0e0f0f;",
      to: "\n    --ink: #eceeee;",
    },
  ] as const;

  for (const { palette, from, to } of planted) {
    assert.strictEqual(
      galleryCss.split(from).length,
      2,
      `the ${palette} --ink declaration is no longer unique in the stylesheet, so the control moves the wrong token or none`,
    );

    const doctored = galleryCss.replace(from, to);
    const other = palette === "dark" ? "light" : "dark";

    const hit = await galleryOn(doctored, palette, `${palette} plant`);
    assert.ok(
      hit.results.violations.some((rule) => rule.id === "color-contrast"),
      `a ${palette} token moved onto its own ground went unreported, so this palette's half of the gate is measuring a bare document:\n${report(hit.results.violations)}`,
    );

    const clear = await galleryOn(
      doctored,
      other,
      `${palette} plant, ${other}`,
    );
    assert.deepStrictEqual(
      clear.results.violations.map((rule) => rule.id),
      [],
      `the ${palette} plant also failed under colorScheme ${other}, so the two paths aren't selecting different blocks`,
    );
  }
});

test("the font check rejects a document with no stylesheet", async () => {
  fixtures["/no-stylesheet"] = galleryDocument("/absent.css");

  await assert.rejects(
    () => fetched("/no-stylesheet", "dark"),
    /measured a fallback face/,
    "a gallery whose stylesheet 404s passed the font check, so document.fonts.check alone is being trusted and it answers true for a family with no face at all",
  );
});
