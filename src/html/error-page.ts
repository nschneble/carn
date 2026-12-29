// SPDX-License-Identifier: AGPL-3.0-or-later

import { html, type Raw } from "./index.js";
import { page } from "./page.js";

// path is each failure's own og:url, e.g. /404 or /503; repo is the
// resolved repo the failure was reached inside, or null when unknown
export type Failure = {
  title: string;
  heading: string;
  said: string;
  next: string;
  path: string;
  repo: string | null;
};

export const noSuchRepo = (name: string): Failure => ({
  title: `No repo named "${name}" · Càrn`,
  heading: "No repo here",
  said: `There's no repo named "${name}" on this server.`,
  next: "Check the spelling, or push to this name to create it.",
  path: "/404",
  repo: null,
});

export const noSuchFile = (repo: string, path: string): Failure => ({
  title: `No file at ${path} · Càrn`,
  heading: "No file here",
  said: `There's no file at ${path} on that ref.`,
  next: "Check the path and the ref, or browse the repo.",
  path: "/404",
  repo,
});

export const noBlobPath = (repo: string): Failure => ({
  title: "No path here · Càrn",
  heading: "No path here",
  said: "That URL names a ref but no file inside it.",
  next: "A file URL ends with the path to a file. The repo page lists what's there.",
  path: "/404",
  repo,
});

export const noSuchTree = (repo: string, path: string): Failure => ({
  title: `No "${path}" directory · Càrn`,
  heading: "No dir here",
  said: `There's no "${path}" directory on that ref.`,
  next: "Check the path and the ref, or browse the repo.",
  path: "/404",
  repo,
});

export const noSuchRef = (repo: string, ref: string): Failure => ({
  title: `No ref named ${ref} · Càrn`,
  heading: "No ref here",
  said: `There's no branch, tag, or commit named ${ref} in this repo.`,
  next: "Check the ref, or browse the repo.",
  path: "/404",
  repo,
});

export const noSuchCommit = (repo: string, sha: string): Failure => ({
  title: `No commit ${sha} · Càrn`,
  heading: "No commit here",
  said: `There's no commit ${sha} in this repo.`,
  next: "Check the id, or find it in the log.",
  path: "/404",
  repo,
});

export const noSuchChange = (repo: string, path: string): Failure => ({
  title: `No change to ${path} · Càrn`,
  heading: "No change here",
  said: `That commit doesn't change ${path}.`,
  next: "Check the path, or read the whole commit.",
  path: "/404",
  repo,
});

export const unavailable: Failure = {
  title: "Unavailable · Càrn",
  heading: "Unavailable",
  said: "The page failed to load on the server.",
  next: "Try again shortly.",
  path: "/503",
  repo: null,
};

export const badRepoName: Failure = {
  title: "Not a repo name · Càrn",
  heading: "Not a repo name",
  said: "That URL doesn't carry a repo name this server can look up.",
  next: "A name is letters, numbers, dots, dashes, and underscores, up to 40 characters. Check the URL.",
  path: "/404",
  repo: null,
};

export const noSuchPath = (repo: string, path: string): Failure => ({
  title: `Nothing at ${path} · Càrn`,
  heading: "Nothing here",
  said: `There's nothing at ${path} on that ref.`,
  next: "Check the path and the ref, or browse the repo.",
  path: "/404",
  repo,
});

export const noSuchPage = (repo: string): Failure => ({
  title: "No page here · Càrn",
  heading: "No page here",
  said: "The log doesn't go back that far.",
  next: "Start over from the newest commit.",
  path: "/404",
  repo,
});

// no route matched, so there is no repo, ref, or path here to name
export const noSuchRoute: Failure = {
  title: "Nothing here · Càrn",
  heading: "Nothing here",
  said: "That URL doesn't match a route on this server.",
  next: "Check the URL.",
  path: "/404",
  repo: null,
};

function message(failure: Failure): Raw {
  return html`<div class="empty">
        <p class="t-body">
          <span>${failure.said}</span>
          <span>${failure.next}</span>
        </p>
        ${
          failure.repo
            ? html`<p><a class="t-mono" href="/r/${failure.repo}">Browse repo</a></p>`
            : html`<p><a class="t-mono" href="/">All repos</a></p>`
        }
      </div>`;
}

export function errorPage(view: { failure: Failure }): string {
  const { failure } = view;

  return page({
    title: failure.title,
    description: failure.said,
    path: failure.path,
    main: html`<h1 class="t-l">${failure.heading}</h1>
      ${message(failure)}`,
  });
}
