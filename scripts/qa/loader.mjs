/**
 * Local QA loader (no extra dependencies).
 * - Maps the "@/..." TypeScript path alias to files under src/
 * - Resolves extensionless local imports to .ts / .tsx / /index.ts
 * - Stubs Next.js server/runtime modules ("server-only", "next/server",
 *   "next/headers", "next/navigation", "next/link", "next/image") with
 *   AsyncLocalStorage request-scoped cookie & redirect hooks so Server
 *   Components, DAL guards, and Route Handlers can be exercised deterministically
 *   in Node.js QA suites without a live browser or database.
 * - Compiles .tsx Server/Client Components on the fly via Next.js's built-in SWC.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import nextSwcModule from "next/dist/build/swc/index.js";

const swc = nextSwcModule.default ?? nextSwcModule;
await swc.loadBindings();

globalThis.__JV_QA_REQUEST_STORAGE__ ??= new AsyncLocalStorage();

const projectRoot = process.cwd();

function resolveLocal(specifier, parentUrl) {
  const candidates = [];
  const base =
    parentUrl && parentUrl.startsWith("file://")
      ? path.dirname(fileURLToPath(parentUrl))
      : projectRoot;
  if (specifier.startsWith("@/")) {
    candidates.push(path.join(projectRoot, "src", specifier.slice(2)));
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    candidates.push(path.resolve(base, specifier));
  } else {
    return null;
  }

  for (const candidate of candidates) {
    if (path.extname(candidate) === "") {
      for (const ext of [".ts", ".tsx", ".mts", ".js", ".mjs"]) {
        const withExt = candidate + ext;
        if (existsSync(withExt) && !statSync(withExt).isDirectory()) {
          return pathToFileURL(withExt);
        }
      }
      const indexTs = path.join(candidate, "index.ts");
      if (existsSync(indexTs)) return pathToFileURL(indexTs);
    } else if (existsSync(candidate) && !statSync(candidate).isDirectory()) {
      return pathToFileURL(candidate);
    }
  }
  return null;
}

const nextServerShim = [
  "export class NextResponse extends Response {",
  "  static json(data, init = {}) {",
  "    const headers = new Headers(init.headers ?? {});",
  "    if (!headers.has('content-type')) headers.set('content-type', 'application/json');",
  "    return new Response(JSON.stringify(data), { status: init.status ?? 200, headers });",
  "  }",
  "}",
  "// Mirrors Next.js `after()`: work runs post-response. QA suites can drain the",
  "// scheduled tasks with: await Promise.all(globalThis.__JV_QA_AFTER_TASKS__ ?? [])",
  "export function after(task) {",
  "  globalThis.__JV_QA_AFTER_TASKS__ ??= [];",
  "  const p = Promise.resolve()",
  "    .then(() => task())",
  "    .catch(() => {})",
  "    .finally(() => {",
  "      const q = globalThis.__JV_QA_AFTER_TASKS__;",
  "      const i = q.indexOf(p);",
  "      if (i !== -1) q.splice(i, 1);",
  "    });",
  "  globalThis.__JV_QA_AFTER_TASKS__.push(p);",
  "}",
].join("\n");

const nextHeadersShim = [
  "export async function cookies() {",
  "  const ctx = globalThis.__JV_QA_REQUEST_STORAGE__?.getStore();",
  "  if (ctx) {",
  "    if (typeof ctx.onCookiesCall === 'function') ctx.onCookiesCall();",
  "    return ctx.cookieStore;",
  "  }",
  "  return { get() { return undefined; } };",
  "}",
].join("\n");

const nextNavigationShim = [
  "export class QaNextRedirectError extends Error {",
  "  constructor(url) {",
  "    super('NEXT_REDIRECT');",
  "    this.name = 'QaNextRedirectError';",
  "    this.digest = `NEXT_REDIRECT;replace;${url};307;`;",
  "    this.redirectUrl = url;",
  "  }",
  "}",
  "export function redirect(url) {",
  "  const ctx = globalThis.__JV_QA_REQUEST_STORAGE__?.getStore();",
  "  if (ctx && typeof ctx.onRedirect === 'function') ctx.onRedirect(url);",
  "  throw new QaNextRedirectError(url);",
  "}",
  "export function usePathname() { return '/admin'; }",
  "export function useRouter() { return { replace() {}, refresh() {}, push() {} }; }",
].join("\n");

const nextLinkShim = [
  "export default function Link(props) {",
  "  return props?.children ?? null;",
  "}",
].join("\n");

const nextImageShim = [
  "export default function Image() {",
  "  return null;",
  "}",
].join("\n");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only" || specifier === "client-only") {
      return { url: "data:text/javascript,export%20{}", shortCircuit: true };
    }
    if (specifier === "next/server") {
      return {
        url: `data:text/javascript,${encodeURIComponent(nextServerShim)}`,
        shortCircuit: true,
      };
    }
    if (specifier === "next/headers") {
      return {
        url: `data:text/javascript,${encodeURIComponent(nextHeadersShim)}`,
        shortCircuit: true,
      };
    }
    if (specifier === "next/navigation") {
      return {
        url: `data:text/javascript,${encodeURIComponent(nextNavigationShim)}`,
        shortCircuit: true,
      };
    }
    if (specifier === "next/link") {
      return {
        url: `data:text/javascript,${encodeURIComponent(nextLinkShim)}`,
        shortCircuit: true,
      };
    }
    if (specifier === "next/image") {
      return {
        url: `data:text/javascript,${encodeURIComponent(nextImageShim)}`,
        shortCircuit: true,
      };
    }
    if (specifier === "next/cache") {
      return {
        url: "data:text/javascript,export%20function%20revalidatePath(){}%20export%20function%20revalidateTag(){}",
        shortCircuit: true,
      };
    }
    const resolved = resolveLocal(specifier, context.parentURL);
    if (resolved) {
      return { url: resolved.href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },

  load(url, context, nextLoad) {
    if (url.startsWith("file://") && url.endsWith(".tsx")) {
      const filePath = fileURLToPath(url);
      const rawSource = readFileSync(filePath, "utf8");
      const transformed = swc.transformSync(rawSource, {
        filename: filePath,
        jsc: {
          parser: { syntax: "typescript", tsx: true },
          transform: { react: { runtime: "automatic" } },
          target: "es2022",
        },
        module: { type: "es6" },
      });
      return {
        format: "module",
        source: transformed.code,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});
