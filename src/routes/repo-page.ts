// SPDX-License-Identifier: AGPL-3.0-or-later

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { now } from "../clock.js";
import { config } from "../config.js";
import { readBlob } from "../git/blob.js";
import { blobPage } from "../html/blob-page.js";
import { commitLogPage } from "../html/commit-log.js";
import { commitFilePage, commitPage } from "../html/commit-page.js";
import {
  badRepoName,
  errorPage,
  type Failure,
  noBlobPath,
  noSuchChange,
  noSuchCommit,
  noSuchFile,
  noSuchPage,
  noSuchPath,
  noSuchRef,
  noSuchRepo,
  noSuchTree,
  unavailable,
} from "../html/error-page.js";
import { repoHref } from "../html/hrefs.js";
import { refListPage } from "../html/ref-list.js";
import { repoShowPage } from "../html/repo-show.js";
import { treePage } from "../html/tree-page.js";
import { assetRoomBytes } from "../html/wire-weight.js";
import { parseBlobAsset, sniffRaster } from "../repos/blob-asset.js";
import {
  findBlobEntry,
  findPathKind,
  loadBlobView,
  validPath,
} from "../repos/blob-view.js";
import { loadCommit } from "../repos/commit.js";
import { type Header, maxHeaderBytes, resolveHeader } from "../repos/header.js";
import {
  type HeaderAsset,
  headerType,
  parseHeaderAsset,
} from "../repos/header-asset.js";
import { loadCommitLog } from "../repos/log.js";
import { listRefs, type RefKind } from "../repos/refs.js";
import { type ResolvedRepo, resolveRepo } from "../repos/resolve.js";
import { loadRepoView } from "../repos/show.js";
import { listTree, resolveTip } from "../repos/tree.js";
import { revalidate, sendPage, sendStatus } from "./cache.js";

type RepoRoute = { Params: { repo: string } };
type AssetRoute = RepoRoute & { Params: { asset: string } };
type BlobRoute = RepoRoute & { Params: { rev: string; "*": string } };
type CommitRoute = RepoRoute & { Params: { sha: string } };
type ChangeRoute = RepoRoute & { Params: { sha: string; "*": string } };

type TreeRoute = RepoRoute & {
  Params: { rev: string; "*": string };
  Querystring: { all?: string };
};

type TreeRefRoute = RepoRoute & {
  Params: { rev: string };
  Querystring: { all?: string };
};

type PageRoute = RepoRoute & {
  Querystring: {
    all?: string;
    ref?: string | string[];
  };
};

type LogRoute = RepoRoute & {
  Querystring: {
    ref?: string | string[];
    from?: string | string[];
    path?: string | string[];
    skip?: string | string[];
  };
};

const forever = "public, max-age=31536000, immutable";
const skipPattern = /^\d{1,6}$/;
const noImage = "No such header image.\n";
const imageFailed = "The header image failed to load. Try again shortly.\n";
const noAsset = "No such image.\n";
const assetFailed = "The image failed to load. Try again shortly.\n";

// the child dies with the response, never with the request body
function abortWith(reply: FastifyReply): AbortSignal {
  const abandoned = new AbortController();

  reply.raw.on("close", () => {
    if (!reply.raw.writableFinished) abandoned.abort();
  });

  return abandoned.signal;
}

function missingAsset(reply: FastifyReply, body: string): FastifyReply {
  return reply.code(404).type("text/plain; charset=utf-8").send(body);
}

function fail(
  request: FastifyRequest,
  reply: FastifyReply,
  status: number,
  failure: Failure,
): FastifyReply {
  return sendStatus(request, reply, status, errorPage({ failure }));
}

async function resolveOrFail(
  request: FastifyRequest<RepoRoute>,
  reply: FastifyReply,
): Promise<ResolvedRepo | null> {
  const found = await resolveRepo(request.params.repo);
  if (found.status === "found") return found.repo;

  const failure =
    found.status === "invalid" ? badRepoName : noSuchRepo(found.name);
  await fail(request, reply, 404, failure);

  return null;
}

async function showRepo(
  request: FastifyRequest<PageRoute>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const asked = request.query.ref;

  try {
    const found = await resolveOrFail(request, reply);
    if (found === null) return reply;

    // a repeated query key parses to an array (refused here)
    if (Array.isArray(asked))
      return fail(request, reply, 404, noSuchRef(found.name, String(asked)));

    // an empty ?ref= or the default branch by name has one canonical url
    if (asked === "" || asked === found.defaultBranch)
      return reply.redirect(
        repoHref(
          found.name,
          found.defaultBranch,
          found.defaultBranch,
          request.query.all === "1",
        ),
        301,
      );

    const repo = await loadRepoView({
      repo: found,
      ref: asked,
      signal: abortWith(reply),
    });

    // a ref that names nothing; the default branch never lands here
    if (repo.branch !== repo.defaultBranch && repo.tip === null)
      return fail(request, reply, 404, noSuchRef(found.name, repo.branch));

    return sendPage(
      request,
      reply,
      repoShowPage({ repo, showAll: request.query.all === "1", now: now() }),
    );
  } catch (error) {
    request.log.error({ err: error }, "repo page: the page failed to render");
    return fail(request, reply, 503, unavailable);
  }
}

function committed(header: Header, asset: HeaderAsset): boolean {
  return [header.light, header.dark].some(
    (source) => source !== "wordmark" && source.oid === asset.oid,
  );
}

async function serveHeader(
  request: FastifyRequest<AssetRoute>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  try {
    const asset = parseHeaderAsset(request.params.asset);
    if (asset === null) return missingAsset(reply, noImage);

    const found = await resolveRepo(request.params.repo);
    if (found.status !== "found") return missingAsset(reply, noImage);

    const signal = abortWith(reply);
    const commit = await resolveTip({
      repoPath: found.repo.path,
      branch: found.repo.defaultBranch,
      signal,
    });

    const header = await resolveHeader({
      repoPath: found.repo.path,
      commit: commit?.oid ?? null,
      signal,
    });

    if (!committed(header, asset)) return missingAsset(reply, noImage);

    const body = await readBlob({
      repoPath: found.repo.path,
      oid: asset.oid,
      limit: maxHeaderBytes,
      signal,
    });

    return reply.header("Cache-Control", forever).type(headerType).send(body);
  } catch (error) {
    request.log.error({ err: error }, "repo page: the header failed to load");
    return reply.code(503).type("text/plain; charset=utf-8").send(imageFailed);
  }
}

async function showBlob(
  request: FastifyRequest<BlobRoute>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const path = request.params["*"];

  try {
    const found = await resolveOrFail(request, reply);
    if (found === null) return reply;

    if (path === "") return fail(request, reply, 404, noBlobPath(found.name));

    const blob = await loadBlobView({
      repoPath: found.path,
      rev: request.params.rev,
      path,
      signal: abortWith(reply),
    });

    if (blob === null)
      return fail(request, reply, 404, noSuchFile(found.name, path));

    return sendPage(
      request,
      reply,
      blobPage({
        repo: found.name,
        defaultBranch: found.defaultBranch,
        blob,
        rawOrigin: config.rawOrigin,
      }),
    );
  } catch (error) {
    request.log.error({ err: error }, "repo page: the blob failed to render");
    return fail(request, reply, 503, unavailable);
  }
}

// no lookup, so the ref is carried as asked and ?all=1 comes along with it
function toRepoRoot(
  request: FastifyRequest<TreeRefRoute>,
  reply: FastifyReply,
): FastifyReply {
  const { repo, rev } = request.params;
  const query = new URLSearchParams({ ref: rev });
  if (request.query.all === "1") query.set("all", "1");
  return reply.redirect(`/r/${encodeURIComponent(repo)}?${query}`, 301);
}

// a path that isn't a tree is still a 404
async function showTree(
  request: FastifyRequest<TreeRoute>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const path = request.params["*"];
  if (path === "") return toRepoRoot(request, reply);

  try {
    const found = await resolveOrFail(request, reply);
    if (found === null) return reply;

    const { rev } = request.params;
    const tree = await listTree({
      repoPath: found.path,
      rev,
      path,
      signal: abortWith(reply),
    });

    if (tree === null)
      return fail(request, reply, 404, noSuchTree(found.name, path));

    return sendPage(
      request,
      reply,
      treePage({
        repo: found.name,
        rev,
        defaultBranch: found.defaultBranch,
        tree,
        showAll: request.query.all === "1",
        now: now(),
      }),
    );
  } catch (error) {
    request.log.error({ err: error }, "repo page: the tree failed to render");
    return fail(request, reply, 503, unavailable);
  }
}

async function showCommits(
  request: FastifyRequest<LogRoute>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const asked = request.query.ref;
  const from = request.query.from ?? null;
  const path = request.query.path || null;
  const skip = request.query.skip ?? "0";

  try {
    const found = await resolveOrFail(request, reply);
    if (found === null) return reply;

    // a repeated query key parses to an array, which is refused here
    if (Array.isArray(asked) || Array.isArray(from)) {
      return fail(
        request,
        reply,
        404,
        noSuchRef(found.name, String(asked ?? from)),
      );
    }

    if (Array.isArray(path) || (path !== null && !validPath(path)))
      return fail(request, reply, 404, noSuchPath(found.name, String(path)));

    if (Array.isArray(skip) || !skipPattern.test(skip))
      return fail(request, reply, 404, noSuchPage(found.name));

    const ref = asked ?? found.defaultBranch;
    const signal = abortWith(reply);
    const repoPath = found.path;

    // the kind is read at the ref, since that's where the Path links go
    const [log, kind] = await Promise.all([
      loadCommitLog({ repoPath, ref, from, path, skip: Number(skip), signal }),
      path && findPathKind({ repoPath, rev: ref, path, signal }),
    ]);

    if (log === null && (asked !== undefined || from !== null)) {
      return fail(request, reply, 404, noSuchRef(found.name, from ?? ref));
    }

    if (path !== null && kind === null)
      return fail(request, reply, 404, noSuchPath(found.name, path));

    // a ref always has a commit, so an empty page is one past the last
    if (log?.commits.length === 0)
      return fail(request, reply, 404, noSuchPage(found.name));

    return sendPage(
      request,
      reply,
      commitLogPage({
        repo: found.name,
        defaultBranch: found.defaultBranch,
        log: log ?? {
          ref,
          path: null,
          tip: null,
          skip: 0,
          more: false,
          commits: [],
        },
        now: now(),
      }),
    );
  } catch (error) {
    request.log.error({ err: error }, "repo page: the log failed to render");
    return fail(request, reply, 503, unavailable);
  }
}

async function showRefs(
  request: FastifyRequest<RepoRoute>,
  reply: FastifyReply,
  kind: RefKind,
): Promise<FastifyReply> {
  try {
    const found = await resolveOrFail(request, reply);
    if (found === null) return reply;

    const list = await listRefs({
      repoPath: found.path,
      kind,
      signal: abortWith(reply),
    });

    return sendPage(
      request,
      reply,
      refListPage({
        repo: found.name,
        list,
        defaultBranch: found.defaultBranch,
        now: now(),
      }),
    );
  } catch (error) {
    request.log.error({ err: error }, "repo page: the ref list failed");
    return fail(request, reply, 503, unavailable);
  }
}

// :sha is a full oid: a ref's slash is indistinguishable from the path
async function showCommit(
  request: FastifyRequest<CommitRoute | ChangeRoute>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const { sha } = request.params;
  const path = (request.params as ChangeRoute["Params"])["*"] ?? null;

  try {
    const found = await resolveOrFail(request, reply);
    if (found === null) return reply;

    const commit = await loadCommit({
      repoPath: found.path,
      sha,
      signal: abortWith(reply),
    });

    if (commit === null)
      return fail(request, reply, 404, noSuchCommit(found.name, sha));

    const view = { repo: found.name, commit, now: now() };
    if (path === null) return sendPage(request, reply, commitPage(view));

    const one = commitFilePage(view, path);
    if (one === null)
      return fail(request, reply, 404, noSuchChange(found.name, path));

    return sendPage(request, reply, one);
  } catch (error) {
    request.log.error({ err: error }, "repo page: the commit failed to render");
    return fail(request, reply, 503, unavailable);
  }
}

// oid-addressed and immutable; cat-file refuses anything but a blob here
async function serveBlobAsset(
  request: FastifyRequest<AssetRoute>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  try {
    const asset = parseBlobAsset(request.params.asset);
    if (asset === null) return missingAsset(reply, noAsset);

    const found = await resolveRepo(request.params.repo);
    if (found.status !== "found") return missingAsset(reply, noAsset);

    const body = await readBlob({
      repoPath: found.repo.path,
      oid: asset.oid,
      limit: assetRoomBytes + 1,
      signal: abortWith(reply),
    }).catch(() => null);

    if (body === null || body.length > assetRoomBytes)
      return missingAsset(reply, noAsset);
    if (sniffRaster(body)?.type !== asset.format.type)
      return missingAsset(reply, noAsset);

    return reply
      .header("Cache-Control", forever)
      .type(asset.format.type)
      .send(body);
  } catch (error) {
    request.log.error({ err: error }, "repo page: the blob asset failed");
    return reply.code(503).type("text/plain; charset=utf-8").send(assetFailed);
  }
}

// path-addressed, so it revalidates on the oid the path resolves to
async function serveAsset(
  request: FastifyRequest<BlobRoute>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  try {
    const found = await resolveRepo(request.params.repo);
    if (found.status !== "found") return missingAsset(reply, noAsset);

    const signal = abortWith(reply);
    const entry = await findBlobEntry({
      repoPath: found.repo.path,
      rev: request.params.rev,
      path: request.params["*"],
      signal,
    });

    if (entry === null || entry.bytes > assetRoomBytes)
      return missingAsset(reply, noAsset);

    const tag = `"${entry.oid}"`;
    const stamped = () =>
      reply.header("Cache-Control", revalidate).header("ETag", tag);

    if (request.headers["if-none-match"] === tag)
      return stamped().code(304).send();

    const body = await readBlob({
      repoPath: found.repo.path,
      oid: entry.oid,
      limit: assetRoomBytes + 1,
      signal,
    }).catch(() => null);

    if (body === null) return missingAsset(reply, noAsset);

    const format = sniffRaster(body);
    if (format === null) return missingAsset(reply, noAsset);

    return stamped().type(format.type).send(body);
  } catch (error) {
    request.log.error({ err: error }, "repo page: the readme image failed");
    return reply.code(503).type("text/plain; charset=utf-8").send(assetFailed);
  }
}

export function repoPageRoutes(app: FastifyInstance): void {
  app.get<AssetRoute>("/r/:repo/header/:asset", serveHeader);
  app.get<AssetRoute>("/r/:repo/blob-asset/:asset", serveBlobAsset);
  app.get<BlobRoute>("/r/:repo/asset/:rev/*", serveAsset);
  app.get<BlobRoute>("/r/:repo/blob/:rev/*", showBlob);
  app.get<TreeRoute>("/r/:repo/tree/:rev/*", showTree);
  app.get<TreeRefRoute>("/r/:repo/tree/:rev", toRepoRoot);
  app.get<LogRoute>("/r/:repo/commits", showCommits);
  app.get<ChangeRoute>("/r/:repo/commits/:sha/*", showCommit);
  app.get<CommitRoute>("/r/:repo/commits/:sha", showCommit);
  app.get<PageRoute>("/r/:repo", showRepo);

  app.get<RepoRoute>("/r/:repo/branches", (request, reply) =>
    showRefs(request, reply, "branch"),
  );

  app.get<RepoRoute>("/r/:repo/tags", (request, reply) =>
    showRefs(request, reply, "tag"),
  );
}
