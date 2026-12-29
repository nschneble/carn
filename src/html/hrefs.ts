// SPDX-License-Identifier: AGPL-3.0-or-later

// every url the product generates

import { type RefKind, refNouns } from "../repos/refs.js";

// filenames can have #, ?, or whitespace, and refs can have a backslash
function trail(rev: string, path: string): string {
  const segments = path.split("/").map(encodeURIComponent).join("/");
  return `${encodeURIComponent(rev)}/${segments}`;
}

// the default branch is just the main repo page
export function repoHref(
  repo: string,
  rev: string,
  defaultBranch: string,
  all = false,
): string {
  const query = new URLSearchParams();
  if (rev !== defaultBranch) query.set("ref", rev);
  if (all) query.set("all", "1");

  const search = query.toString();
  return search === "" ? `/r/${repo}` : `/r/${repo}?${search}`;
}

export function blobHref(repo: string, rev: string, path: string): string {
  return `/r/${repo}/blob/${trail(rev, path)}`;
}

export function treeHref(repo: string, rev: string, path: string): string {
  return `/r/${repo}/tree/${trail(rev, path)}`;
}

export function commitsPath(repo: string): string {
  return `/r/${repo}/commits`;
}

export function commitsHref(
  repo: string,
  ref: string,
  options: { path?: string | null; from?: string | null; skip?: number } = {},
): string {
  const { path = null, from = null, skip = 0 } = options;

  let query = `${commitsPath(repo)}?ref=${encodeURIComponent(ref)}`;
  if (path !== null) query += `&path=${encodeURIComponent(path)}`;
  if (from !== null && skip > 0) query += `&from=${from}&skip=${skip}`;
  return query;
}

export function commitHref(repo: string, sha: string): string {
  return `${commitsPath(repo)}/${sha}`;
}

export function changeHref(repo: string, sha: string, path: string): string {
  const segments = path.split("/").map(encodeURIComponent).join("/");
  return `${commitHref(repo, sha)}/${segments}`;
}

export function refsHref(repo: string, kind: RefKind): string {
  return `/r/${repo}/${refNouns[kind].many}`;
}
