// @vitest-environment node

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Ratchets from the #2522 review. The scope ratchet (member-scope.ratchet.test.ts) checks that a page
 * reads the shell's scope; these check what it does with it.
 *
 * 1. One wrapper (r4563613115, r4563613315). A page read in the shell's selected event renders inside
 *    `ShellScopeMatch`, which reloads a page read for another event than the shell shows. A view
 *    returned beside it (a dues gate, an unavailable notice, an empty state) skips that check. So
 *    every return of the page's default export is the reload notice, the wrapper, or the legacy
 *    backend's page (a `legacy*` function, which has no event scope).
 * 2. Portal link-outs (r4563613192). A link or redirect from this host to the PlayaOS portal opens it
 *    in the scope the member shell renders, through `redirectToPortalInSelectedScope` or
 *    `portalPathForScope` with the loader's scope, or is listed below with the reason it does not.
 */
const SRC = fileURLToPath(new URL("../..", import.meta.url));
const MEMBER_DIR = join(SRC, "app/(portal)/member");

function sources(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((file) => file.split("\\").join("/"))
    .filter((file) => pattern.test(file) && !/\.test\.tsx?$/.test(file))
    .sort();
}

/** A page whose read goes through the selection loader. */
const SELECTION_SCOPED = /\bloadInSelectedScope\(/;

const WRAPPER_EXCEPTIONS: Record<string, string> = {
  "bike-interest/page.tsx":
    "an email link can name its own year or event; the wrapper applies only when the shell's scope is used",
};

function unwrap(node: ts.Expression): ts.Expression {
  let current = node;
  while (ts.isParenthesizedExpression(current) || ts.isAwaitExpression(current)) current = current.expression;
  return current;
}

function tagName(node: ts.Expression): string | null {
  if (ts.isJsxElement(node)) return node.openingElement.tagName.getText();
  if (ts.isJsxSelfClosingElement(node)) return node.tagName.getText();
  return null;
}

/** Whether a returned expression is the reload notice, the wrapper, or the legacy page. */
function isWrappedReturn(expression: ts.Expression | undefined): boolean {
  if (!expression) return false;
  const node = unwrap(expression);
  const tag = tagName(node);
  if (tag !== null) return tag === "ScopeReloadNotice" || tag === "ShellScopeMatch" || /^Legacy[A-Z]/.test(tag);
  return ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /^legacy[A-Z]/.test(node.expression.text);
}

/** The returns of a function body, skipping the functions nested in it. */
function returnsOf(body: ts.Node): ts.ReturnStatement[] {
  const found: ts.ReturnStatement[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isReturnStatement(node)) found.push(node);
    if (ts.isFunctionLike(node)) return;
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(body, visit);
  return found;
}

function defaultExport(file: ts.SourceFile): ts.FunctionDeclaration | null {
  for (const statement of file.statements) {
    if (!ts.isFunctionDeclaration(statement) || !statement.body) continue;
    const flags = ts.getCombinedModifierFlags(statement);
    if (flags & ts.ModifierFlags.Export && flags & ts.ModifierFlags.Default) return statement;
  }
  return null;
}

/** Each unwrapped return of the source's default export, as `line: text`. */
function unwrappedReturns(source: string, fileName = "page.tsx"): string[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const page = defaultExport(file);
  if (!page?.body) return ["no default-exported page function"];
  return returnsOf(page.body)
    .filter((statement) => !isWrappedReturn(statement.expression))
    .map((statement) => {
      const { line } = file.getLineAndCharacterOfPosition(statement.getStart());
      return `${line + 1}: ${statement.getText().split("\n")[0]}`;
    });
}

function selectionScopedPages(): string[] {
  return sources(MEMBER_DIR, /(^|\/)page\.tsx$/).filter((file) =>
    SELECTION_SCOPED.test(readFileSync(join(MEMBER_DIR, file), "utf8")),
  );
}

describe("a selection-scoped page returns through one wrapper", () => {
  it("flags a view returned beside the wrapper", () => {
    const page = `export default async function Page() {
      const loaded = await load();
      if (loaded.kind === "pick") return <ScopeReloadNotice />;
      if (!loaded.value.allowed) return <div>Pay first</div>;
      const rows = items.map((item) => { return item.id; });
      return <ShellScopeMatch scope={loaded.scope}>{rows}</ShellScopeMatch>;
    }`;
    expect(unwrappedReturns(page)).toEqual(["4: return <div>Pay first</div>;"]);
  });

  it("accepts the legacy backend's page and returns inside nested functions", () => {
    const page = `export default async function Page() {
      if (backend() === "playaos") {
        const loaded = await load(() => { return 1; });
        if (loaded.kind === "pick") return <ScopeReloadNotice />;
        return (<ShellScopeMatch scope={loaded.scope}><List /></ShellScopeMatch>);
      }
      return legacyPage();
    }`;
    expect(unwrappedReturns(page)).toEqual([]);
  });

  it("finds the selection-scoped pages", () => {
    expect(selectionScopedPages()).toEqual(expect.arrayContaining(["directory/page.tsx", "shifts/page.tsx"]));
  });

  it("every selection-scoped page returns only the notice, the wrapper or the legacy page", () => {
    const offenders = Object.fromEntries(
      selectionScopedPages()
        .filter((file) => !(file in WRAPPER_EXCEPTIONS))
        .map((file) => [file, unwrappedReturns(readFileSync(join(MEMBER_DIR, file), "utf8"), file)])
        .filter(([, returns]) => returns.length > 0),
    );
    expect(offenders).toEqual({});
  });

  it("keeps no stale wrapper exception", () => {
    const pages = new Set(selectionScopedPages());
    expect(Object.keys(WRAPPER_EXCEPTIONS).filter((file) => !pages.has(file))).toEqual([]);
  });
});

/** Builds a portal URL or redirects to the portal outside the scoped helpers. */
const UNSCOPED_PORTAL_LINK = /\b(redirectToPlayaosPortal|getPlayaosPortalUrl|playaosPortalOrigin)\(/;

const ADMIN_REASON =
  "admin surface: the wafflecamp admin shell has no event selection; the portal admin resolves its own";
const PUBLIC_REASON = "public page outside the member shell, which has no event selection";

const PORTAL_LINK_EXCEPTIONS: Record<string, string> = {
  // The helpers themselves.
  "lib/playaos/env.ts": "defines getPlayaosPortalUrl",
  "lib/playaos/dispositions.ts": "defines redirectToPlayaosPortal and playaosPortalOrigin",
  "lib/playaos/nav.ts": "documentation only: names playaosPortalOrigin() in a comment",
  "components/member/selected-scope-portal-redirect.tsx":
    "redirectToPortalInSelectedScope: builds the URL from the loader's scope with portalPathForScope",
  // Member pages whose portal page is not event-scoped.
  "app/(portal)/member/account/page.tsx": "/member/settings/account is the member's account, not an event's",
  "app/(portal)/member/layout.tsx":
    "account settings link (the member's account, camp-wide) and the nav's portal origin; member nav has no link-outs",
  // Admin link-outs.
  "app/(portal)/admin/layout.tsx": ADMIN_REASON,
  "app/(portal)/admin/applications/[id]/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/bookkeeping/archive/[year]/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/bookkeeping/archive/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/bookkeeping/exports/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/calendar/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/contacts-sync/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/contacts/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/documents/actions.ts": `${ADMIN_REASON} (a message that names the portal's Drive page)`,
  "app/(portal)/admin/headcounts/[date]/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/headcounts/arrivals/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/headcounts/build-week/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/headcounts/dietary/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/headcounts/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/headcounts/strike/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/headcounts/tshirts/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/logistics/unsure-dates/page.tsx": ADMIN_REASON,
  "app/(portal)/admin/settings/integrations/page.tsx": ADMIN_REASON,
  // Public pages.
  "app/(public)/account/delete/page.tsx": PUBLIC_REASON,
  "app/(public)/apply/page.tsx": PUBLIC_REASON,
  "app/(public)/apply/status/page.tsx": PUBLIC_REASON,
  "app/(public)/delete-account/page.tsx": PUBLIC_REASON,
};

function portalLinkers(): string[] {
  return sources(SRC, /\.(ts|tsx)$/).filter((file) => UNSCOPED_PORTAL_LINK.test(readFileSync(join(SRC, file), "utf8")));
}

describe("links to the PlayaOS portal open it in the shell's scope", () => {
  it("every unscoped portal link is listed with a reason", () => {
    expect(portalLinkers().filter((file) => !(file in PORTAL_LINK_EXCEPTIONS))).toEqual([]);
  });

  it("keeps no stale portal-link exception", () => {
    const current = new Set(portalLinkers());
    expect(Object.keys(PORTAL_LINK_EXCEPTIONS).filter((file) => !current.has(file))).toEqual([]);
  });

  it("lists no member page beside the account settings pages", () => {
    const member = Object.keys(PORTAL_LINK_EXCEPTIONS).filter((file) => file.startsWith("app/(portal)/member/"));
    expect(member).toEqual(["app/(portal)/member/account/page.tsx", "app/(portal)/member/layout.tsx"]);
  });
});
