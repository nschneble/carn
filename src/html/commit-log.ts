// SPDX-License-Identifier: AGPL-3.0-or-later

// the commit log, newest first, paged from a pinned tip

import { type CommitLog, logRowCap } from "../repos/log.js";
import { sshRemote } from "../repos/remote.js";
import { age } from "./age.js";
import { pathNav, revTrail } from "./breadcrumb.js";
import { emptyState } from "./empty-state.js";
import { commitHref, commitsHref } from "./hrefs.js";
import { html, type Raw } from "./index.js";
import { page } from "./page.js";

export const shortShaLength = 7;

// every page of one walk hangs off the same tip, so a push between two
// pages can't shift the rows
function pageHref(repo: string, log: CommitLog, skip: number): string {
  return commitsHref(repo, log.ref, { path: log.path, from: log.tip, skip });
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

function older(repo: string, log: CommitLog): Raw {
  if (!log.more) return html``;
  const href = pageHref(repo, log, log.skip + logRowCap);

  return html`
      <p class="showall"><a class="t-mono" href="${href}">Older<span aria-hidden="true"> →</span></a></p>`;
}

function newer(repo: string, log: CommitLog): Raw {
  if (log.skip === 0) return html``;
  const href = pageHref(repo, log, Math.max(0, log.skip - logRowCap));

  return html`
      <p class="showall"><a class="t-mono" href="${href}"><span aria-hidden="true">← </span>Newer</a></p>`;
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
}): string {
  const { repo, log } = view;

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
      </table>${newer(repo, log)}${older(repo, log)}`;

  return page({
    title: `Commits on ${log.ref} · ${repo} · Càrn`,
    description: `The commit log for ${log.ref} in ${repo}.`,
    path: pageHref(repo, log, log.skip),
    main: html`<h1 class="vh">Commits on ${log.ref}</h1>
      <div class="page-body">
        ${side(repo, log.ref, view.defaultBranch)}
        <div class="page-main">
          ${body}
        </div>
      </div>`,
  });
}
