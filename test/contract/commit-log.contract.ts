// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { commitLogPage, shortShaLength } from "../../src/html/commit-log.js";
import {
  noSuchPage,
  noSuchPath,
  noSuchRef,
} from "../../src/html/error-page.js";
import { commitsHref } from "../../src/html/hrefs.js";
import { budgetBytes, pageWireBytes } from "../../src/html/wire-weight.js";
import { findPathKind, validPath } from "../../src/repos/blob-view.js";
import {
  type CommitLog,
  loadCommitLog,
  logRowCap,
  maxSubjectChars,
} from "../../src/repos/log.js";
import { commits, log, logDocument, logNow } from "../gallery/commit-log.js";

const dir = mkdtempSync(join(tmpdir(), "carn-commit-log-"));
const shim = join(dir, "shim");
const calls = join(shim, "calls");
const realGit = execFileSync("sh", ["-c", "command -v git"], {
  encoding: "utf8",
}).trim();

const depth = 40;
const sideCommits = 3;

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

function git(repoPath: string, args: string[], at?: string): void {
  const stamp =
    at === undefined ? {} : { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at };

  execFileSync(
    "git",
    ["-C", repoPath, "-c", "user.email=t@t", "-c", "user.name=t", ...args],
    {
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", ...stamp },
    },
  );
}

// linear main deep enough for three pages, plus a branch whose subjects
// share no text with main's, so ?ref= scoping cannot pass by coincidence
function build(): string {
  const path = mkdtempSync(join(dir, "repo-"));
  execFileSync("git", ["init", "-q", "-b", "main", "--", path]);

  for (let index = 0; index < depth; index += 1) {
    writeFileSync(join(path, "rows.txt"), `${index}\n`);
    git(path, ["add", "-A"]);
    git(
      path,
      ["commit", "-qm", `main change ${index}`],
      `2026-01-01T00:${String(index).padStart(2, "0")}:00Z`,
    );
  }

  git(path, ["checkout", "-q", "-b", "side"]);

  for (let index = 0; index < sideCommits; index += 1) {
    writeFileSync(join(path, "side.txt"), `${index}\n`);
    git(path, ["add", "-A"]);
    git(
      path,
      ["commit", "-qm", `side change ${index}`],
      `2026-02-01T00:0${index}:00Z`,
    );
  }

  git(path, ["checkout", "-q", "main"]);

  return path;
}

const repoPath = build();

mkdirSync(shim, { recursive: true });
writeFileSync(
  join(shim, "git"),
  `#!/bin/sh\nprintf '%s\\n' "$*" >> ${calls}\nexec ${realGit} "$@"\n`,
);
chmodSync(join(shim, "git"), 0o755);

// the shim is only on PATH inside this helper, so the fixture build above
// never lands in the recording
async function record<T>(run: () => Promise<T>): Promise<[T, string[]]> {
  const originalPath = process.env.PATH;
  writeFileSync(calls, "");
  process.env.PATH = `${shim}:${originalPath ?? ""}`;

  try {
    const result = await run();
    const argv = readFileSync(calls, "utf8").split("\n").filter(Boolean);

    return [result, argv];
  } finally {
    process.env.PATH = originalPath;
  }
}

async function walk(ref = "main", at = repoPath): Promise<CommitLog[]> {
  const pages: CommitLog[] = [];
  let page: CommitLog | null = null;

  do {
    page = await loadCommitLog({
      repoPath: at,
      ref,
      from: page?.tip ?? null,
      skip: pages.length * logRowCap,
    });
    assert.ok(page, `page ${pages.length + 1} of ${ref} did not resolve`);

    pages.push(page);
  } while (page.more && pages.length < 10);

  return pages;
}

function shasIn(markup: string): string[] {
  return [...markup.matchAll(/href="\/r\/[^/]+\/commits\/([0-9a-f]+)"/g)].map(
    (found) => found[1] as string,
  );
}

test("page two walks from page one's tip, in one call", async () => {
  const [first, opened] = await record(() =>
    loadCommitLog({ repoPath, ref: "main" }),
  );
  assert.ok(first?.more, "a 40-commit history reported no second page");
  assert.strictEqual(first.tip, first.commits[0]?.sha);
  assert.strictEqual(opened.length, 2, "page one is the tip, then the walk");

  const [second, argv] = await record(() =>
    loadCommitLog({
      repoPath,
      ref: "main",
      from: first.tip,
      skip: logRowCap,
    }),
  );

  assert.strictEqual(argv.length, 1, `page two ran ${argv.length} git calls`);
  const invocation = argv[0] as string;

  assert.ok(
    invocation.includes(`--skip=${logRowCap}`) &&
      invocation.includes(first.tip as string),
    `page two didn't skip from the pinned tip: ${invocation}`,
  );
  assert.ok(
    !invocation.includes(" main"),
    `page two named the ref, so a push between pages shifts its rows: ${invocation}`,
  );
  assert.strictEqual(second?.commits[0]?.subject, "main change 23");
});

// a page that started at its own first row only reached that row's
// ancestors, so commits on a branch running beside it never showed
test("a merged history shows every commit, whichever side it was made on", async () => {
  const merged = mkdtempSync(join(dir, "merged-"));
  execFileSync("git", ["init", "-q", "-b", "main", "--", merged]);
  git(merged, ["commit", "-q", "--allow-empty", "-m", "base"]);
  git(merged, ["branch", "topic"]);

  for (let index = 0; index < 24; index += 1) {
    const side = index % 2 === 0 ? "topic" : "main";
    git(merged, ["checkout", "-q", side]);
    writeFileSync(join(merged, `${side}.txt`), `${index}\n`);
    git(merged, ["add", "-A"]);
    git(
      merged,
      ["commit", "-qm", `${side} ${index}`],
      `2030-01-01T00:${String(index).padStart(2, "0")}:00Z`,
    );
  }

  git(merged, ["checkout", "-q", "main"]);
  git(merged, ["merge", "-q", "--no-ff", "-m", "merge", "topic"]);

  const shown = (await walk("main", merged)).flatMap((page) =>
    page.commits.map((commit) => commit.sha),
  );
  const all = execFileSync("git", ["-C", merged, "rev-list", "main"], {
    encoding: "utf8",
  })
    .trim()
    .split("\n");

  assert.strictEqual(new Set(shown).size, shown.length);
  assert.deepStrictEqual(shown.toSorted(), all.toSorted());
});

test("no commit is shown twice across the pages of one walk", async () => {
  const pages = await walk();
  const shown = pages.flatMap((page) =>
    page.commits.map((commit) => commit.sha),
  );

  assert.strictEqual(
    shown.length,
    depth,
    `the walk showed ${shown.length} of ${depth} commits`,
  );
  assert.strictEqual(
    new Set(shown).size,
    shown.length,
    "a commit appeared on two pages, so one of them re-read part of the other",
  );

  const first = pages[0] as CommitLog;
  const second = pages[1] as CommitLog;
  const overlap = first.commits
    .map((commit) => commit.sha)
    .filter((sha) => second.commits.some((commit) => commit.sha === sha));

  assert.deepStrictEqual(overlap, [], "page two re-read part of page one");
});

test("the rendered pages repeat no sha either", async () => {
  const pages = await walk();
  const rendered = pages.flatMap((page) =>
    shasIn(
      commitLogPage({
        repo: "linklater",
        defaultBranch: "main",
        log: page,
        now: logNow,
      }),
    ),
  );

  // three links per row all point at the same commit, so the rendered
  // count is a multiple of the rows rather than equal to them
  const unique = new Set(rendered);

  assert.strictEqual(
    unique.size,
    depth,
    `the rendered pages named ${unique.size} distinct commits, not ${depth}`,
  );
  assert.strictEqual(
    rendered.length,
    depth * 3,
    "a row rendered a different number of commit links than the three BRAND.md specifies",
  );
});

test("the last page says so, and the pages before it do not", async () => {
  const pages = await walk();

  assert.strictEqual(pages.length, Math.ceil(depth / logRowCap));

  for (const page of pages.slice(0, -1)) {
    assert.strictEqual(page.commits.length, logRowCap);
    assert.ok(page.more, "a full page offered no next page");
  }

  const last = pages.at(-1) as CommitLog;

  assert.ok(!last.more, "the last page offered a next page");
  assert.ok(last.commits.length < logRowCap);

  const tail = commitLogPage({
    repo: "linklater",
    defaultBranch: "main",
    log: last,
    now: logNow,
  });
  assert.doesNotMatch(tail, />Older</, "the last page linked onward");

  const head = commitLogPage({
    repo: "linklater",
    defaultBranch: "main",
    log: pages[0] as CommitLog,
    now: logNow,
  });
  assert.ok(
    head.includes(
      `href="/r/linklater/commits?ref=main&amp;from=${pages[0]?.tip}&amp;skip=${logRowCap}"`,
    ),
    "the first page's older link lost its ref, its tip, or its place",
  );
});

test("a page boundary falling exactly on the last commit ends the walk", async () => {
  const page = await loadCommitLog({ repoPath, ref: "main", cap: depth });

  assert.strictEqual(page?.commits.length, depth);
  assert.ok(
    !page.more,
    "a page holding the whole history still offered another",
  );
});

test("a ref scopes the log to that ref's own history", async () => {
  const [side, argv] = await record(() =>
    loadCommitLog({ repoPath, ref: "side" }),
  );

  assert.strictEqual(argv.length, 2, "one page is the tip, then the walk");
  assert.ok(side);

  const subjects = side.commits.map((commit) => commit.subject);

  assert.strictEqual(
    subjects.filter((s) => s.startsWith("side ")).length,
    sideCommits,
  );
  assert.strictEqual(side.ref, "side");
  assert.ok(
    subjects[0]?.startsWith("side "),
    `the side branch's log opened on ${subjects[0]}`,
  );

  const main = await loadCommitLog({ repoPath, ref: "main" });
  assert.ok(main);
  assert.ok(
    main.commits.every((commit) => !commit.subject.startsWith("side ")),
    "main's log carried the side branch's commits",
  );
});

test("a path scopes the log to what touched it, read literally", async () => {
  const pathed = mkdtempSync(join(dir, "pathed-"));
  execFileSync("git", ["init", "-q", "-b", "main", "--", pathed]);
  mkdirSync(join(pathed, "app/[slug]"), { recursive: true });
  mkdirSync(join(pathed, "app/s"), { recursive: true });

  for (const file of ["app/[slug]/page.tsx", "app/s/page.tsx", "README.md"]) {
    writeFileSync(join(pathed, file), `${file}\n`);
    git(pathed, ["add", "-A"]);
    git(pathed, ["commit", "-qm", file]);
  }

  const touched = async (path: string) =>
    (await loadCommitLog({ repoPath: pathed, ref: "main", path }))?.commits.map(
      (commit) => commit.subject,
    );

  assert.deepStrictEqual(await touched("README.md"), ["README.md"]);
  assert.deepStrictEqual(await touched("app"), [
    "app/s/page.tsx",
    "app/[slug]/page.tsx",
  ]);
  assert.deepStrictEqual(
    await touched("app/[slug]/page.tsx"),
    ["app/[slug]/page.tsx"],
    "a bracketed path was read as a glob",
  );
  assert.deepStrictEqual(
    await touched(":!app"),
    [],
    "a path was read as pathspec magic",
  );
  assert.deepStrictEqual(await touched("nowhere"), []);

  for (const refused of ["", "/etc/passwd", "../up", "app//s"]) {
    assert.strictEqual(
      await loadCommitLog({ repoPath: pathed, ref: "main", path: refused }),
      null,
      `${JSON.stringify(refused)} resolved to a log`,
    );
  }
});

test("a scoped log pages from the ref's tip, not its own newest row", async () => {
  const options = { repoPath, ref: "side", path: "rows.txt" };
  const first = await loadCommitLog(options);
  assert.ok(first?.more);
  assert.strictEqual(first.path, "rows.txt");
  assert.notStrictEqual(first.tip, first.commits[0]?.sha);

  const second = await loadCommitLog({
    ...options,
    from: first.tip,
    skip: logRowCap,
  });

  assert.strictEqual(first.commits[0]?.subject, "main change 39");
  assert.strictEqual(second?.commits[0]?.subject, "main change 23");
});

test("a path is a file, a folder, or nothing at that ref", async () => {
  const kinds = mkdtempSync(join(dir, "kinds-"));
  execFileSync("git", ["init", "-q", "-b", "main", "--", kinds]);
  mkdirSync(join(kinds, "src"));
  writeFileSync(join(kinds, "src/index.ts"), "a\n");
  writeFileSync(join(kinds, "gone.ts"), "b\n");
  git(kinds, ["add", "-A"]);
  git(kinds, ["commit", "-qm", "lay it down"]);
  git(kinds, ["branch", "before"]);
  git(kinds, ["rm", "-q", "gone.ts"]);
  git(kinds, [
    "update-index",
    "--add",
    "--cacheinfo",
    `160000,${"0".repeat(39)}1,vendor`,
  ]);
  git(kinds, ["commit", "-qm", "drop one, pin another"]);

  const kind = (path: string, rev = "main") =>
    findPathKind({ repoPath: kinds, rev, path });

  assert.strictEqual(await kind("src"), "tree");
  assert.strictEqual(await kind("src/index.ts"), "blob");
  assert.strictEqual(await kind("gone.ts", "before"), "blob");
  assert.strictEqual(await kind("gone.ts"), null, "a deleted file has a kind");
  assert.strictEqual(await kind("vendor"), null, "a gitlink has a kind");
  assert.strictEqual(await kind("src", "no-such-branch"), null);

  for (const path of ["src/", "", "../src", "nowhere"]) {
    assert.strictEqual(await kind(path), null, JSON.stringify(path));
  }

  // spawn throws on a NUL, which would be a 503 rather than a 404
  assert.ok(!validPath("src/a\0b"));
  assert.strictEqual(await kind("src/a\0b"), null);
});

test("a ref or tip git cannot resolve is refused, never defaulted", async () => {
  const cases: { ref: string; from?: string }[] = [
    { ref: "no-such-branch" },
    { ref: "-oops" },
    { ref: "../etc/passwd" },
    { ref: "main..side" },
    { ref: "main", from: "" },
    { ref: "main", from: "not-a-sha" },
    { ref: "main", from: "-oops" },
    { ref: "main", from: "0".repeat(40) },
  ];

  for (const { ref, from } of cases) {
    assert.strictEqual(
      await loadCommitLog({ repoPath, ref, from: from ?? null }),
      null,
      `${ref}${from === undefined ? "" : ` from ${from}`} resolved to a log`,
    );
  }
});

test("a repo with no commits gets an empty state, not an error", async () => {
  const bare = mkdtempSync(join(dir, "bare-"));
  execFileSync("git", ["init", "-q", "-b", "main", "--", bare]);

  assert.strictEqual(
    await loadCommitLog({ repoPath: bare, ref: "main" }),
    null,
    "an unborn branch resolved to a log, so the route never reaches its empty state",
  );

  const markup = logDocument({
    log: log({ tip: null, commits: [], more: false }),
  });

  assert.match(markup, /<div class="empty">/);
  assert.ok(markup.includes("No commits"));
  assert.ok(markup.includes("git push "));
  assert.doesNotMatch(markup, /<table class="tbl log"/);
  assert.doesNotMatch(markup, /class="showall"/);

  const empties = [...markup.matchAll(/<div class="empty">([\s\S]*?)<\/div>/g)]
    .map((found) => found[1] as string)
    .join("\n");

  assert.doesNotMatch(empties, /Oops|sorry|[!…]/i);
});

test("one render costs two spawns, the tip and the walk", async () => {
  const [, argv] = await record(async () => {
    const page = await loadCommitLog({ repoPath, ref: "main" });
    assert.ok(page);

    return commitLogPage({
      repo: "linklater",
      defaultBranch: "main",
      log: page,
      now: logNow,
    });
  });

  assert.strictEqual(
    argv.length,
    2,
    `a commit log render spawned git ${argv.length} times:\n${argv.join("\n")}`,
  );
  assert.ok(argv.length < 12, "the render broke CLAUDE.md's spawn budget");
});

test("a row carries three links to the commit, one per cell", () => {
  const markup = logDocument();
  const [first] = log().commits;
  assert.ok(first);

  const href = `/r/linklater/commits/${first.sha}`;

  assert.ok(
    markup.includes(
      `<th class="name short-sha" scope="row"><a class="t-mono" href="${href}">${first.sha.slice(0, shortShaLength)}</a></th>`,
    ),
    "the sha cell isn't a mono link to the commit",
  );
  assert.ok(
    markup.includes(
      `<td class="msg"><a href="${href}">${first.subject}</a></td>`,
    ),
    "the subject isn't a link to the commit",
  );
  assert.ok(
    markup.includes(
      `<td class="age"><a href="${href}"><time datetime="${first.at.toISOString()}">`,
    ),
    "the age isn't a link to the commit",
  );
  // the Age column header names the cell, so no vh label in it
  assert.doesNotMatch(markup, /<span class="vh">(Age|Committed) <\/span>/);
  assert.ok(markup.includes('<caption class="t-label">Commits</caption>'));
  assert.strictEqual([...markup.matchAll(/<h1[ >]/g)].length, 1);
});

test("the sixteen-row cap is the page size the walk uses", async () => {
  assert.strictEqual(logRowCap, 16);

  const page = await loadCommitLog({ repoPath, ref: "main" });
  assert.strictEqual(page?.commits.length, logRowCap);

  const rows = [...logDocument({ log: page }).matchAll(/<tr class="row">/g)]
    .length;
  assert.strictEqual(rows, logRowCap);
});

test("a subject longer than the cap is bounded before it renders", async () => {
  const shouting = mkdtempSync(join(dir, "shout-"));
  execFileSync("git", ["init", "-q", "-b", "main", "--", shouting]);
  writeFileSync(join(shouting, "a"), "a\n");
  git(shouting, ["add", "-A"]);
  git(shouting, ["commit", "-qm", "z".repeat(maxSubjectChars * 4)]);

  const page = await loadCommitLog({ repoPath: shouting, ref: "main" });

  assert.strictEqual(page?.commits[0]?.subject.length, maxSubjectChars);

  const ordinary = await loadCommitLog({ repoPath, ref: "main" });
  assert.strictEqual(ordinary?.commits[0]?.subject, "main change 39");
});

// a repeated character folds into the row above it, so a page of them
// measures far less pressure than a page of real subjects does
function denseSubject(seed: number, chars: number): string {
  let text = "";
  let block = createHash("sha256").update(`carn-${seed}`).digest();

  while (text.length < chars) {
    text += block.toString("base64url");
    block = createHash("sha256").update(block).digest();
  }

  return text.slice(0, chars);
}

test("every commit log page fits the budget as gzip-5 wire bytes", () => {
  const pages: [string, string][] = [
    ["full", logDocument()],
    ["last", logDocument({ log: log({ commits: commits(9), more: false }) })],
    ["empty", logDocument({ log: log({ commits: [], more: false }) })],
    [
      "long subjects",
      logDocument({
        log: log({
          commits: commits(16).map((commit, index) => ({
            ...commit,
            subject: denseSubject(index, maxSubjectChars),
          })),
        }),
      }),
    ],
  ];

  for (const [state, markup] of pages) {
    const weight = pageWireBytes(markup);

    assert.ok(
      weight <= budgetBytes,
      `the ${state} commit log weighs ${weight} wire bytes against a ${budgetBytes} B budget`,
    );
  }
});

test("the older link is a real url with an escaped separator", () => {
  const markup = logDocument({ log: log({ ref: "release/1.2" }) });

  assert.ok(
    markup.includes('href="/r/linklater/commits?ref=release%2F1.2&amp;from='),
    "the older link left its ref unencoded or its separator unescaped",
  );
  assert.doesNotMatch(markup, /<details|<summary|aria-expanded|onclick/);
  assert.ok(markup.includes('Older<span aria-hidden="true"> →</span>'));
});

test("Newer and Older step a page either way along one walk", () => {
  const tip = "a".repeat(40);
  const at = (skip: number) => logDocument({ log: log({ tip, skip }) });
  const link = (skip: number, label: string) =>
    `href="${commitsHref("linklater", "main", { from: tip, skip }).replaceAll("&", "&amp;")}">${label}`;
  const back = '<span aria-hidden="true">← </span>Newer';

  assert.doesNotMatch(at(0), /Newer/, "page one offered a way back");
  assert.ok(at(0).includes(link(16, "Older")));

  assert.ok(at(16).includes(`href="/r/linklater/commits?ref=main">${back}`));
  assert.ok(at(16).includes(link(32, "Older")));
  assert.ok(at(32).includes(link(16, back)));
  assert.ok(
    at(7).includes(`href="/r/linklater/commits?ref=main">${back}`),
    "a hand-typed skip under a page stepped back past the start",
  );
});

test("the ref reaches the heading, the title, and the canonical", () => {
  const markup = logDocument({ log: log({ ref: "14-conflict-output" }) });

  assert.ok(
    markup.includes('<h1 class="vh">Commits on 14-conflict-output</h1>'),
  );
  assert.ok(
    markup.includes("<title>Commits on 14-conflict-output · linklater · Càrn"),
  );
  assert.ok(
    markup.includes(
      'content="https://carn.fancyenchiladas.net/r/linklater/commits?ref=14-conflict-output"',
    ),
    "og:url doesn't name the page it is on",
  );

  const second = logDocument({
    log: log({ tip: "b".repeat(40), skip: 16 }),
  });
  assert.strictEqual(
    /<link rel="canonical" href="([^"]+)"/.exec(second)?.[1],
    `https://carn.fancyenchiladas.net/r/linklater/commits?ref=main&amp;from=${"b".repeat(40)}&amp;skip=16`,
    "page two's canonical claims to be page one",
  );
});

type PathItem = { href: string | null; text: string; current: boolean };

function pathItems(markup: string): PathItem[] {
  const nav =
    /<div class="page-side">\s*<nav class="list-nav" aria-labelledby="path-label">([\s\S]*?)<\/nav>/.exec(
      markup,
    )?.[1];
  assert.ok(nav, "the log carries no Path nav in its sidebar");
  assert.match(nav, /<p class="t-label" id="path-label">Path<\/p>/);
  assert.match(nav, /<ol role="list">/);

  return [...nav.matchAll(/<li( aria-current="page")?>([\s\S]*?)<\/li>/g)].map(
    (found) => ({
      href: /^<a href="([^"]+)">/.exec(found[2] as string)?.[1] ?? null,
      text: (found[2] as string).replace(/<[^>]+>/g, ""),
      current: found[1] !== undefined,
    }),
  );
}

function logPath(revHref: string, rev: string): PathItem[] {
  return [
    { href: "/r/linklater", text: "linklater/", current: false },
    { href: revHref, text: `${rev}/`, current: false },
    { href: null, text: "Commits", current: true },
  ];
}

test("the log's Path is repo, rev, then Commits as the page itself", () => {
  const markup = logDocument();

  assert.deepStrictEqual(pathItems(markup), logPath("/r/linklater", "main"));
  assert.match(markup, /<h1 class="vh">Commits on main<\/h1>/);
  assert.strictEqual([...markup.matchAll(/<h1[ >]/g)].length, 1);
  assert.ok(
    markup.indexOf('class="page-side"') < markup.indexOf('class="page-main"') &&
      markup.indexOf('class="page-main"') <
        markup.indexOf('<table class="tbl log"'),
    "the table isn't in the main column after the sidebar",
  );
});

test("the rev carries ?ref= off the default branch and drops it on it", () => {
  const off = logDocument({ log: log({ ref: "release/1.2" }) });
  assert.deepStrictEqual(
    pathItems(off),
    logPath("/r/linklater?ref=release%2F1.2", "release/1.2"),
  );

  const on = logDocument({
    defaultBranch: "release/1.2",
    log: log({ ref: "release/1.2" }),
  });
  assert.deepStrictEqual(
    pathItems(on),
    logPath("/r/linklater", "release/1.2"),
    "the rev linked with ?ref= on the repo's own default branch",
  );

  const trunk = logDocument({ defaultBranch: "trunk" });
  assert.deepStrictEqual(
    pathItems(trunk),
    logPath("/r/linklater?ref=main", "main"),
    "the rev took main to be the default rather than the repo's own",
  );
});

test("every page of the log carries the same Path", () => {
  const first = pathItems(logDocument({ log: log({ ref: "release/1.2" }) }));
  const pages = [
    logDocument({ log: log({ ref: "release/1.2", skip: 16 }) }),
    logDocument({
      log: log({ ref: "release/1.2", skip: 32, more: false }),
    }),
    logDocument({ log: log({ ref: "release/1.2", commits: [], more: false }) }),
  ];

  for (const markup of pages) {
    assert.deepStrictEqual(pathItems(markup), first);
  }
});

test("a page past the last says so, and links back", () => {
  const failure = noSuchPage("linklater");

  assert.strictEqual(failure.repo, "linklater");
  assert.doesNotMatch(`${failure.said} ${failure.next}`, /Oops|sorry|[!…]/i);
});

test("a path that isn't at the ref says which path it was", () => {
  const failure = noSuchPath("linklater", "src/gone.ts");

  assert.strictEqual(failure.path, "/404");
  assert.strictEqual(failure.repo, "linklater");
  assert.ok(failure.said.includes("src/gone.ts"));
  assert.doesNotMatch(`${failure.said} ${failure.next}`, /Oops|sorry|[!…]/i);
});

test("a refused ref says what happened, then what to do", () => {
  const failure = noSuchRef("linklater", "release/9.9");

  assert.strictEqual(failure.path, "/404");
  assert.ok(failure.said.startsWith("There's no branch, tag, or commit named"));
  assert.doesNotMatch(`${failure.said} ${failure.next}`, /Oops|sorry|[!…]/i);
});
