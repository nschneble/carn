// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from "node:crypto";

import { minifyCss } from "./minify-css.js";

function css(strings: TemplateStringsArray, ...values: unknown[]): string {
  return String.raw({ raw: strings }, ...values);
}

const faces = css`@font-face {
  font-family: "Carn Sans";
  src: url("/fonts/carn-sans.woff2") format("woff2-variations");
  font-weight: 400 900;
  font-stretch: 100% 125%;
  font-display: swap;
}

@font-face {
  font-family: "Carn Mono";
  src: url("/fonts/carn-mono-400.woff2") format("woff2");
  font-weight: 400;
  font-display: swap;
}

@font-face {
  font-family: "Carn Mono";
  src: url("/fonts/carn-mono-500.woff2") format("woff2");
  font-weight: 500;
  font-display: swap;
}`;

export const tokens = css`:root {
  color-scheme: dark;

  /* ground → surface → sunk */
  --ground: #0e0f0f;
  --surface: #171919;
  --sunk: #1e2121;

  /* ink ramp */
  --ink: #f2f4f4;
  --ink-soft: #c6caca;
  --ink-mid: #8e9494;
  --ink-faint: #828888;

  /* rules */
  --rule: #2b2e2e;
  --rule-soft: #212424;

  /* brand */
  --accent: #ff4d95; /* 6.17:1 against --ground, 5.21:1 against --sunk */
  --accent-text: #ff6ea8; /* 7.36:1 against --ground, 6.22:1 against --sunk */
  --accent-fill: var(--accent);
  --accent-wash: #331020;
  --on-accent: #0e0f0f;

  /* diff */
  --diff-add: #7ee08a; /* 9.98:1 against --sunk */
  --diff-del: #cf7848; /* 4.97:1 against --sunk */

  /* type */
  --f-display: "Carn Sans", "Archivo", "Helvetica Neue", Helvetica, Arial, sans-serif;
  --f-mono: "Carn Mono", "IBM Plex Mono", "SF Mono", Menlo, monospace;

  /* spacing (4px base) */
  --s1: 4px;
  --s2: 8px;
  --s3: 12px;
  --s4: 16px;
  --s5: 22px;
  --s6: 30px;
  --s7: 44px;
  --s8: 62px;
  --s9: 84px;

  --measure: 66ch;
}

@media (prefers-color-scheme: light) {
  :root {
    color-scheme: light;
    --ground: #f4f6f6;
    --surface: #ffffff;
    --sunk: #e9eded;
    --ink: #0e0f0f;
    --ink-soft: #3a3e3e;
    --ink-mid: #5c6261;
    --ink-faint: #666c6b;
    --rule: #dce0e0;
    --rule-soft: #e7eaea;
    --accent: #e7156c;
    --accent-text: #c9105c;
    --accent-fill: var(--accent-text);
    --accent-wash: #fbe2ed;
    --on-accent: #ffffff;
    --diff-add: #1c6e2f; /* 5.36:1 against --sunk */
    --diff-del: #5a1c00; /* 11.12:1 against --sunk */
  }
}

@media (prefers-contrast: more) {
  /* tripled :root outranks the light block by specificity, not order */
  :root:root:root {
    --rule: var(--ink-mid);
    --rule-soft: var(--ink-faint);
  }
}`;

export const components = css`body {
  display: flex;
  flex-direction: column;
  min-height: 100svh;
  background: var(--ground);
  color: var(--ink);
  font-family: var(--f-display);
  font-variation-settings: "wdth" 100, "wght" 400;
  font-size: 16.5px;
  line-height: 1.62;
  margin: 0;
  -webkit-font-smoothing: antialiased;
}

/* focus */
:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/* utilities */

.vh,
.skip:not(:focus) {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.skip {
  display: inline-block;
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--ink);
  padding: 14px 18px;
  font-family: var(--f-mono);
  font-size: 12px;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  text-decoration: none;
}

/* type roles */

.t-xl {
  font-variation-settings: "wdth" 118, "wght" 780;
  font-size: clamp(2.5rem, 7.6vw, 5rem);
  line-height: 0.92;
  letter-spacing: -0.035em;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}

.t-l {
  font-variation-settings: "wdth" 115, "wght" 760;
  font-size: clamp(1.75rem, 4.4vw, 2.7rem);
  line-height: 0.97;
  letter-spacing: -0.03em;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}

.t-m {
  font-variation-settings: "wdth" 110, "wght" 700;
  font-size: 1.14rem;
  letter-spacing: -0.01em;
}

.t-item {
  font-variation-settings: "wdth" 110, "wght" 700;
  font-feature-settings: "case" 1;
  font-weight: 700;
  font-size: clamp(1.05rem, 2.5vw, 1.42rem);
  line-height: 1.18;
  overflow-wrap: anywhere;
}

.t-body {
  font-variation-settings: "wdth" 100, "wght" 400;
  font-size: 16.5px;
  line-height: 1.62;
  text-wrap: pretty;
}

.t-label {
  font-family: var(--f-mono);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  color: var(--ink-faint);
}

.refs > caption.t-label,
.repos > caption.t-label,
.tree > caption.t-label,
.log > caption.t-label {
  text-align: left;
  padding: 0 var(--s2);
  border-bottom: 1px solid var(--rule);
}

/* a short explanatory sentence */
.t-note {
  font-family: var(--f-mono);
  font-size: 11px;
  color: var(--ink-mid);
}

.t-micro {
  font-family: var(--f-mono);
  font-size: 9.5px;
  font-weight: 400;
  letter-spacing: 0.13em;
  text-transform: uppercase;
  color: var(--ink-faint);
}

.t-mono {
  font-family: var(--f-mono);
  font-size: 12.5px;
}

/* the whole name at full size; .sc nests inside it for the extension */
.caps {
  text-transform: uppercase;
}

/* compensated small caps (base: "wdth" 110, "wght" 700) */
.sc {
  font-variation-settings: "wdth" 117, "wght" 824;
  font-size: 0.79em;
  letter-spacing: 0.056em;
  text-transform: uppercase;
  margin-right: -0.056em;
}

/* buttons */

.btn {
  display: inline-flex;
  background: var(--accent-fill);
  color: var(--on-accent);
  border: 1px solid var(--accent-fill);
  padding: 14px 18px;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  font-family: var(--f-mono);
  font-size: 12px;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  text-decoration: none;
  cursor: pointer;
}

.btn--block {
  display: flex;
  width: 100%;
}

.btn--ghost {
  background: none;
  border-color: var(--ink);
  color: var(--ink);
}

.btn:hover {
  filter: brightness(1.08);
}

.btn--ghost:hover {
  background: var(--sunk);
  filter: none;
}

.btn[aria-disabled="true"] {
  background: none;
  color: var(--ink-faint);
  border: 1px dashed var(--rule);
  cursor: not-allowed;
  filter: none;
}

.btn[aria-disabled="true"] .chev {
  display: none;
}

/* form fields */

.field {
  margin-bottom: var(--s5);
}

.field > label {
  display: block;
  margin-bottom: var(--s2);
  color: var(--ink-mid);
  font-family: var(--f-mono);
  font-size: 10.5px;
  font-weight: 500;
  letter-spacing: 0.11em;
  text-transform: uppercase;
}

.field .box {
  display: block;
  box-sizing: border-box;
  width: 100%;
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--ink-mid);
  border-radius: 0;
  padding: 13px 15px;
  font-family: var(--f-display);
  font-variation-settings: "wdth" 100, "wght" 400;
  font-size: 15.5px;
}

.field .box::placeholder {
  color: var(--ink-faint);
  opacity: 1;
}

.field .box--area {
  min-height: 104px;
}

.field .hint {
  margin-top: var(--s2);
  color: var(--ink-faint);
  font-family: var(--f-mono);
  font-size: 10.5px;
}

/* chips */

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}

.chip {
  display: inline-block;
  background: var(--sunk);
  color: var(--ink-soft);
  border: 1px solid var(--ink-mid);
  border-radius: 999px;
  padding: 8px 15px;
  font-family: var(--f-mono);
  font-size: 11px;
  letter-spacing: 0.05em;
}

.chip--current {
  background: var(--accent-fill);
  border: 2px solid var(--accent-fill);
  color: var(--on-accent);
  padding: 7px 14px;
  font-weight: 500;
}

/* row tables (list views) */

/* no display values on any table element; fixed not auto */
.tbl {
  width: calc(100% + (var(--s2) * 2));
  margin-inline: calc(var(--s2) * -1);
  border-collapse: collapse;
  table-layout: fixed;
}

.tbl th,
.tbl td {
  padding: 0;
  font-weight: inherit;
  text-align: left;
  vertical-align: baseline;
}

.tbl thead th {
  padding: 0 var(--s2) var(--s2) 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tbl thead th:not(.vh) {
  border-bottom: 1px solid var(--rule-soft);
}

.tbl thead .age,
.tbl thead .counts {
  padding-right: 0;
  text-align: right;
}

.tbl tbody th,
.tbl tbody td {
  border-bottom: 1px solid var(--rule-soft);
}

.tbl thead th:first-child {
  padding-left: var(--s2);
}

/* gutter bleed sits inside link so the whole wash width is clickable */
.tbl tbody th:first-child > * {
  padding-left: var(--s2);
}

/* every cell here is a link */
.log tbody tr:hover,
.log tbody tr:focus-within {
  background: var(--sunk);
}

/* the name is the only link so the wash stays inside the clickable area */

.files tbody .name:hover,
.files tbody .name:focus-within {
  background: var(--sunk);
}

.repos .name:hover,
.repos .name:focus-within,
.refs .name:hover,
.refs .name:focus-within,
.tree .name:hover,
.tree .name:focus-within {
  background: var(--accent-fill);
  color: var(--on-accent);
}

/* every cell is a target, so the box sits on the child that fills it */
.tbl tbody th > *,
.tbl tbody td > * {
  display: block;
  min-height: 24px;
  padding: var(--s2) var(--s4) var(--s2) 0;
}

.tbl tbody td.msg {
  padding: 0 var(--s2) 0 var(--s4);
}

.tbl tbody td.msg > * {
  padding: 0;
}

.repos .msg > *,
.refs .msg > *,
.tree .msg > * {
  min-height: 0;
}

.repos .msg,
.refs .msg,
.tree .msg {
  vertical-align: middle;
}

.tbl a {
  text-decoration: none;
}

.tbl a:hover,
.tbl a:focus-visible {
  text-decoration: underline;
}

/* name is link text + row's a11y name, so it wraps not truncates */

.repos .name > *,
.page-body .refs .name > *,
.page-body .tree .name > *,
.page-head .name > * {
  font-size: clamp(1.75rem, 7.5vw, 3rem);
  color: var(--ink);
}

.page-body .tree .is-dir .name > * {
  color: var(--accent);
}

.repos .name:hover > *,
.repos .name:focus-within > *,
.refs .name:hover > *,
.refs .name:focus-within > *,
.tree .name:hover > *,
.tree .name:focus-within > * {
  background: var(--accent-fill);
  color: var(--on-accent);
}

.tbl .name a:focus-visible {
  outline-offset: -2px;
}

.tbl .name > * {
  color: var(--ink);
}

.tbl .is-dir .name > * {
  color: var(--accent-text);
}

.tbl .is-dir .name:hover > *,
.tbl .is-dir .name:focus-within > *{
  color: var(--on-accent);
}

.tbl .msg > *,
.tbl .age > * {
  font-family: var(--f-mono);
  font-size: 10px;
  color: var(--ink-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* the metadata reads as one right-hand segment, against the name */
.tbl thead .msg,
.tbl .msg > * {
  text-align: right;
}

/* metadata goes below the breakpoint; a subject that is a link stays */
.repos .msg,
.refs .msg,
.tree .msg,
.tree .pin {
  display: none;
}

.tbl .age {
  width: 46px;
}

.tbl .age > * {
  padding-right: 0;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.repos .msg time {
  font-variant-numeric: tabular-nums;
}

.repos .c-name,
.refs .c-name,
.tree .c-name {
  width: 100%;
}

@media (min-width: 640px) {
  .repos .msg,
  .refs .msg,
  .tree .msg,
  .tree .pin {
    display: table-cell;
  }

  .repos .c-name,
  .refs .c-name,
  .tree .c-name {
    width: 65%;
  }
}

/* meta blocks (labeled fields on show views) */

.meta {
  display: grid;
  grid-template-columns: 1fr;
  border-top: 1px solid var(--ink);
  margin: 0;
}

@media (min-width: 640px) {
  .meta {
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  }
}

.meta > div {
  padding: var(--s3) var(--s4) var(--s3) 0;
  border-bottom: 1px solid var(--rule);
}

.meta dt {
  font-family: var(--f-mono);
  font-size: 9.5px;
  font-weight: 500;
  letter-spacing: 0.13em;
  text-transform: uppercase;
  color: var(--ink-faint);
  margin: 0 0 5px;
}

.meta dd {
  color: var(--ink-soft);
  font-size: 13.5px;
  line-height: 1.5;
  margin: 0;
}

/* state tags */

.tag {
  display: inline-block;
  background: var(--accent-fill);
  border: 1px solid var(--accent-fill);
  color: var(--on-accent);
  padding: 4px 9px;
  font-family: var(--f-mono);
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.tag--quiet {
  background: var(--sunk);
  border-color: var(--sunk);
  color: var(--ink-mid);
}

@media (forced-colors: active) {
  :focus-visible {
    outline-color: Highlight;
  }

  .btn {
    border-color: ButtonText;
  }

  .btn[aria-disabled="true"] {
    color: GrayText;
    border-color: GrayText;
  }

  .chip,
  .tag {
    border-color: CanvasText;
  }

  .chip--current {
    border-color: Highlight;
  }
}`;

export const identity = css`.hdr {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 1;
  object-fit: cover;
}

.mark {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 1;
  height: auto;
  font-variation-settings: normal;
}

.hdr-light {
  display: none;
}

.hdr-dark {
  display: block;
}

@media (prefers-color-scheme: light) {
  .hdr-light {
    display: block;
  }

  .hdr-dark {
    display: none;
  }
}`;

export const source = css`.src {
  background: var(--sunk);
  border: 1px solid var(--rule);
  color: var(--ink);
  font-family: var(--f-mono);
  font-size: 12.5px;
  line-height: 1.55;
  margin: var(--s5) 0 0;
  padding: var(--s3) var(--s4);
  overflow-x: auto;
  tab-size: 2;
}

.src code {
  font-family: inherit;
  counter-reset: line;
}

.src .line {
  counter-increment: line;
}

/* generated, so a copy takes the code without them; the empty alt keeps a
   screen reader from reading one before every line */
.src .line::before {
  content: counter(line) / "";
  display: inline-block;
  width: 4ch;
  margin-right: 2ch;
  text-align: right;
  color: var(--ink-mid);
  user-select: none;
}

.hljs-comment,
.hljs-quote {
  color: var(--ink-mid);
}

.hljs-addition,
.hljs-attr,
.hljs-attribute,
.hljs-bullet,
.hljs-char,
.hljs-character,
.hljs-code,
.hljs-deletion,
.hljs-link,
.hljs-literal,
.hljs-named-character,
.hljs-number,
.hljs-pattern,
.hljs-regex,
.hljs-regexp,
.hljs-rest_arg,
.hljs-selector-attr,
.hljs-selector-pseudo,
.hljs-slot,
.hljs-string,
.hljs-symbol,
.hljs-template-variable,
.hljs-variable {
  color: var(--ink-soft);
}

/* 500 so the distinction survives grayscale and forced-colors */
.hljs-built_in,
.hljs-builtin-symbol,
.hljs-computation-expression,
.hljs-doctag,
.hljs-keyword,
.hljs-label,
.hljs-message-name,
.hljs-meta,
.hljs-name,
.hljs-section,
.hljs-selector-class,
.hljs-selector-id,
.hljs-selector-tag,
.hljs-tag,
.hljs-template-tag,
.hljs-title,
.hljs-type {
  color: var(--accent-text);
  font-weight: 500;
}

.hljs-emphasis {
  font-style: italic;
}

.hljs-strong {
  font-weight: 500;
}

.preview {
  display: block;
  max-width: 100%;
  height: auto;
  margin: var(--s5) 0 0;
}

/* the four tones collapse to one here; the weight and the border carry it */
@media (forced-colors: active) {
  .src {
    border-color: CanvasText;
  }

  .diff .d {
    border-left-style: dashed;
  }
}`;

export const pages = css`a {
  color: var(--accent-text);
}

/* page frame */

body > header,
body > main,
body > footer {
  box-sizing: border-box;
  width: 100%;
  max-width: 1000px;
  margin: 0 auto;
  padding-inline: var(--s4);
}

body > header {
  position: relative;
  margin-bottom: var(--s8);
  padding-block: var(--s5);
}

body > main {
  flex: 1;
}

body > footer {
  position: relative;
  margin-top: var(--s8);
  padding-block: var(--s4) var(--s8);
}

/* a border sits on its own box, so an inset rule has to be drawn */
body > header::before,
body > footer::before {
  content: "";
  position: absolute;
  left: var(--s2);
  right: var(--s2);
}

body > header::before {
  bottom: 0;
  border-top: 1px solid var(--ink);
}

body > footer::before {
  top: 0;
  border-top: 1px solid var(--rule);
}

body > header > p,
body > footer > p {
  margin: 0;
}

body > main a,
body > footer a {
  text-underline-offset: 3px;
}

main > h1 {
  margin: 0 0 var(--s2);
}

.home {
  font-variation-settings: "wdth" 110, "wght" 700;
  font-size: 16px;
  color: var(--ink);
  text-decoration: none;
  text-transform: uppercase;
}

.home:hover,
.home:focus-visible {
  text-decoration: underline;
  text-underline-offset: 3px;
}

/* repo index */

.empty p {
  max-width: var(--measure);
  margin: 0 0 var(--s4);
  overflow-wrap: anywhere;
}

.empty .src {
  max-width: var(--measure);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* repo show */

.repo-identity
{
  margin-bottom: var(--s8);
}

.repo-body,
.page-body {
  display: grid;
  gap: var(--s7);
}

/* an implicit column grows to a long source line and scrolls the page */
.page-body {
  grid-template-columns: minmax(0, 1fr);
}

.list-nav {
  margin-inline: calc(var(--s2) * -1);
}

.list-nav p {
  margin: 0;
  padding: 0 var(--s2);
}

.list-nav ul,
.list-nav ol {
  border-top: 1px solid var(--rule);
  list-style: none;
  margin: 0;
  padding: var(--s1) var(--s2) 0;
}

.list-nav li {
  font-family: var(--f-mono);
  font-size: 12px;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  color: var(--ink);
  margin-top: var(--s1);
  width: 100%;
  overflow-wrap: anywhere;
}

.page-side > * + * {
  margin-top: var(--s5);
}

.page-head > h1 {
  margin: 0;
  overflow-wrap: anywhere;
}

/* the grid's gap already sits below the head, so the about line's own
   margin would double it */
.page-head .about {
  margin: var(--s3) 0 0;
}

.page-main > .dpath:first-child,
.page-main > .files:first-child,
.page-main > .src:first-child,
.page-main > .t-note:first-child,
.page-main > .preview:first-child {
  margin-top: 0;
}

/* the padding is what lifts a 12px link past the 24px target size */
.list-nav a {
  display: inline-block;
  color: var(--accent-text);
  text-decoration: underline;
}

@media (min-width: 640px) {
  .repo-body,
  .page-body {
    grid-template-columns: minmax(0, 1fr) 168px;
  }

  .repo-body:not(:has(> .repo-readme)) > .list-nav {
    grid-row: 1;
  }

  .repo-files {
    grid-column: 1;
    grid-row: 1;
  }

  .page-head,
  .page-main {
    grid-column: 1;
  }

  .repo-body > .list-nav,
  .page-side {
    grid-column: 2;
    grid-row: 1;
    align-self: start;
  }

  .list-nav {
    margin-left: 0;
  }

  /* the sidebar spans a flexible second row, so its height lands there
     and the title's row stays exactly as tall as the title */
  .page-body:has(> .page-head) {
    grid-template-rows: auto 1fr;
  }

  .page-body:has(> .page-head) > .page-side {
    grid-row: 1 / span 2;
  }

  .repo-readme {
    grid-column: 1;
    grid-row: 2;
  }
}

.about {
  margin-bottom: var(--s7);
}

.about .t-label {
  margin-top: 0;
  margin-bottom: 0;
}

/* a submodule is pinned here, not browsable, so its name takes no wash: a
   wash with no click target under it is a false affordance */
.tree .is-sub .name:hover,
.tree .is-sub .name:hover > *,
.tree .is-sub .name:focus-within,
.tree .is-sub .name:focus-within > * {
  background: none;
  color: var(--ink);
}

.tree .pin > * {
  color: var(--ink-mid);
}

.showall {
  margin: var(--s3) 0 0;
  text-transform: uppercase;
}

/* one commit */

.sha {
  color: var(--ink-faint);
  margin: var(--s2) 0 0;
}

.commit-body {
  font-family: inherit;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-width: var(--measure);
  margin: var(--s4) 0 0;
}

.files {
  margin-top: var(--s6);
}

/* a name and a fixed count, with no subject or age to hold a third
   column, so the name takes the remainder rather than the shared split */
.files .name {
  width: auto;
  overflow-wrap: anywhere;
}

.files .counts {
  width: 116px;
}

.files .counts > * {
  padding-right: 0;
  font-family: var(--f-mono);
  font-size: 10px;
  color: var(--ink-faint);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-align: right;
}

.dpath {
  color: var(--ink-soft);
  margin: var(--s6) 0 0;
  overflow-wrap: anywhere;
}

/* the tone is a second signal, separating added from removed too */
.diff {
  color: var(--ink-mid);
  margin: var(--s3) 0 0;
}

.diff .a,
.diff .d {
  border-left: 2px solid;
  padding-left: var(--s2);
}

.diff .a {
  color: var(--diff-add);
}

.diff .d {
  color: var(--diff-del);
}

.diff .h {
  color: var(--ink-soft);
  font-weight: 500;
}

/* rendered READMEs */

.readme-caption {
  scroll-margin-top: var(--s5);
  margin-inline: calc(var(--s2) * -1);
  padding-inline: var(--s2);
  border-bottom: 1px solid var(--rule);
}

.readme-caption .t-label {
  margin-top: 0;
  margin-bottom: 0;
}

.readme {
  padding-top: var(--s3);
}

.readme > :first-child {
  margin-top: 0;
}

.readme p,
.readme li,
.readme blockquote,
.readme pre,
.readme table,
.readme img {
  max-width: var(--measure);
  text-wrap: pretty;
}

/* a bullet needs a fraction of the default 40px, a two-digit number more */
.readme ul {
  padding-left: 1.15em;
}

.readme ol {
  padding-left: 1.8em;
}

.readme li::marker {
  color: var(--ink-faint);
}

.readme h1,
.readme h2,
.readme h3,
.readme h4,
.readme h5,
.readme h6 {
  font-variation-settings: "wdth" 110, "wght" 700;
  letter-spacing: -0.01em;
  line-height: 1.2;
  margin: var(--s6) 0 var(--s3);
}

.readme h1 {
  font-size: 1.32rem;
}

.readme h2 {
  font-size: 1.14rem;
}

.readme h3,
.readme h4,
.readme h5,
.readme h6 {
  font-size: 1rem;
}

.readme code {
  font-family: var(--f-mono);
  font-size: 0.86em;
}

.readme pre {
  background: var(--sunk);
  border: 1px solid var(--rule);
  padding: var(--s3) var(--s4);
  overflow-x: auto;
}

.readme pre code {
  font-size: 12.5px;
  color: var(--ink);
}

.readme blockquote {
  margin: var(--s4) 0;
  padding-left: var(--s4);
  border-left: 2px solid var(--rule);
  color: var(--ink-soft);
}

.readme img {
  max-width: 100%;
  height: auto;
}

.readme hr {
  border: 0;
  border-top: 1px solid var(--rule);
  margin: var(--s6) 0;
}

.readme table {
  border-collapse: collapse;
  margin: var(--s4) 0;
}

.readme th,
.readme td {
  text-align: left;
  padding: var(--s2) var(--s4) var(--s2) 0;
  border-bottom: 1px solid var(--rule);
  font-size: 14.5px;
}

.readme th {
  font-family: var(--f-mono);
  font-size: 10.5px;
  font-weight: 500;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  color: var(--ink-faint);
  border-bottom-color: var(--ink);
}

.readme td {
  font-variant-numeric: tabular-nums;
}`;

export const stylesheet = `${faces}\n\n${tokens}\n\n${components}\n\n${identity}\n\n${source}\n\n${pages}\n`;
export const servedStylesheet = minifyCss(stylesheet);

// hashes the served bytes, not the source
export const styleHref = `/carn.${createHash("sha256")
  .update(servedStylesheet)
  .digest("hex")
  .slice(0, 16)}.css`;
