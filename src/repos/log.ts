// SPDX-License-Identifier: AGPL-3.0-or-later

// one git log per page

import { captureGit } from "../git/capture.js";
import { oidPattern } from "../git/oid.js";
import { validPath, validRev } from "./blob-view.js";
import { resolveRev } from "./tree.js";

export type Commit = {
  sha: string;
  subject: string;
  author: string;
  at: Date;
};

export type CommitLog = {
  ref: string;
  commits: Commit[];
  path: string | null;
  tip: string | null;
  skip: number;
  more: boolean;
};

export const logRowCap = 16;
export const logTimeoutMs = 5_000;
export const maxSubjectChars = 500;
export const maxAuthorChars = 100;

const bytesPerCommit = 8192;

function parse(listing: string, cap: number): Commit[] {
  const commits: Commit[] = [];

  for (const record of listing.split("\n")) {
    const [sha, seconds, author, subject] = record.split("\0");
    if (sha === undefined) continue;
    if (seconds === undefined) continue;
    if (author === undefined) continue;
    if (subject === undefined) continue;
    if (!oidPattern.test(sha)) continue;

    commits.push({
      sha,
      subject: subject.slice(0, maxSubjectChars),
      author: author.slice(0, maxAuthorChars),
      at: new Date(Number(seconds) * 1000),
    });

    if (commits.length === cap) break;
  }

  return commits;
}

export async function loadCommitLog(options: {
  repoPath: string;
  ref: string;
  from?: string | null;
  path?: string | null;
  skip?: number;
  cap?: number;
  signal?: AbortSignal;
}): Promise<CommitLog | null> {
  const { repoPath, ref, from = null, path = null, skip = 0, signal } = options;
  const cap = options.cap ?? logRowCap;

  if (!validRev(ref)) return null;
  if (from !== null && !oidPattern.test(from)) return null;
  if (path !== null && !validPath(path)) return null;

  const tip = from ?? (await resolveRev({ repoPath, rev: ref, signal }))?.oid;
  if (tip === undefined) return null;

  const { code, stdout } = await captureGit({
    args: [
      "log",
      `--max-count=${cap + 1}`,
      `--skip=${skip}`,
      "--format=%H%x00%at%x00%an%x00%s",
      "--end-of-options",
      tip,
      "--",
      ...(path === null ? [] : [`:(literal)${path}`]),
    ],
    cwd: repoPath,
    signal,
    limit: (cap + 1) * bytesPerCommit,
    timeoutMs: logTimeoutMs,
  });

  if (code !== 0) return null;

  const walked = parse(stdout.toString("utf8"), cap + 1);
  const commits = walked.slice(0, cap);

  return { ref, path, tip, skip, more: walked.length > cap, commits };
}
