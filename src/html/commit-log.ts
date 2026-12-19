// SPDX-License-Identifier: AGPL-3.0-or-later

// the commit log, sha-cursor paginated, newest first

import { oidPattern } from "../git/oid.js";
import type { CommitLog } from "../repos/log.js";
import { sshRemote } from "../repos/remote.js";
import { age } from "./age.js";
import { pathNav, revTrail } from "./breadcrumb.js";
import { emptyState } from "./empty-state.js";
import { commitHref, commitsHref } from "./hrefs.js";
import { html, type Raw } from "./index.js";
import { page } from "./page.js";

export const shortShaLength = 7;
export const backStackCap = 32;

function capBack(back: string[]): string[] {
  return back.length > backStackCap ? back.slice(-backStackCap) : back;
}

// one bad entry rejects the whole list
export function parseBackStack(raw: string | string[] | undefined): string[] {
  if (raw === undefined || Array.isArray(raw)) return [];

  const entries = raw.split(",");
  return entries.every((entry) => oidPattern.test(entry))
    ? capBack(entries)
    : [];
}

function row(
  repo: string,
  commit: CommitLog["commits"][number],
  now: Date,
): Raw {
  const href = commitHref(repo, commit.sha);

  return html`<tr class="row">
            <th class="name short-sha" scope="row"><a class="t-mono" href="${href}">${commit.sha.slice(0, shortShaLength)}</a></th>
            <td class="msg"><a href="${href}">${commit.subject}</a></td>
            <td class="age"><a href="${href}"><time datetime="${commit.at.toISOString()}">${age(commit.at, now)}</time></a></td>
          </tr>`;
}

function older(
  repo: string,
  log: CommitLog,
  from: string | null,
  back: string[],
): Raw {
  if (log.next === null) return html``;
  const nextBack = capBack(from === null ? back : [...back, from]);

  return html`
      <p class="showall"><a class="t-mono" href="${commitsHref(repo, log.ref, log.next, nextBack)}">Older<span aria-hidden="true"> →</span></a></p>`;
}

// the cursor a step back is the stack's last entry, minus itself and it
function newer(
  repo: string,
  ref: string,
  from: string | null,
  back: string[],
): Raw {
  if (from === null) return html``;

  const walked = [...back, from];
  walked.pop();
  const target = walked.pop() ?? null;

  return html`
      <p class="showall"><a class="t-mono" href="${commitsHref(repo, ref, target, walked)}"><span aria-hidden="true">← </span>Newer</a></p>`;
}

function side(repo: string, ref: string, defaultBranch: string): Raw {
  return html`<div class="page-side">
          ${pathNav([
            ...revTrail(repo, ref, defaultBranch),
            { label: html`Commits`, href: null, container: false },
          ])}
        </div>`;
}

export function commitLogPage(view: {
  repo: string;
  defaultBranch: string;
  log: CommitLog;
  now: Date;
  from?: string | null;
  back?: string[];
}): string {
  const { repo, log } = view;
  const from = view.from ?? null;
  const back = view.back ?? [];

  const body =
    log.commits.length === 0
      ? emptyState(
          `No commits yet. The log for ${log.ref} is shown here once something is pushed to it.`,
          `git push ${sshRemote(repo)} ${log.ref}`,
        )
      : html`<table class="tbl log">
        <caption class="t-label">Commits</caption>
        <colgroup>
          <col />
          <col />
          <col class="age" />
        </colgroup>
        <thead>
          <tr>
            <th class="name vh" scope="col">Commit</th>
            <th class="vh" scope="col">Subject</th>
            <th class="vh" scope="col">Age</th>
          </tr>
        </thead>
        <tbody>
          ${log.commits.map((commit) => row(repo, commit, view.now))}
        </tbody>
      </table>${newer(repo, log.ref, from, back)}${older(repo, log, from, back)}`;

  return page({
    title: `Commits on ${log.ref} · ${repo} · Càrn`,
    description: `The commit log for ${log.ref} in ${repo}.`,
    path: commitsHref(repo, log.ref, from),
    main: html`<h1 class="vh">Commits on ${log.ref}</h1>
      <div class="page-body">
        ${side(repo, log.ref, view.defaultBranch)}
        <div class="page-main">
          ${body}
        </div>
      </div>`,
  });
}
