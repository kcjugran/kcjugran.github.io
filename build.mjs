#!/usr/bin/env node
/**
 * build.mjs — assembles dist/ from the vendored sites + the new brand hub.
 *
 * Preserve-as-is architecture: each site under sites/ keeps its exact HTML/
 * CSS/JS. The only edits made here are (a) rewriting relative asset/link
 * paths so pages resolve correctly once flattened into a shared dist/ tree,
 * and (b) injecting the shared umbrella nav at the top of <body>.
 *
 * Run: node build.mjs
 */

import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const DIST = path.join(ROOT, "dist");
const BUILD_V = Date.now().toString(36);

// ---------------------------------------------------------------------------
// small fs helpers
// ---------------------------------------------------------------------------

function rmrf(p) {
  try {
    fs.rmSync(p, { recursive: true, force: true });
  } catch (err) {
    // Windows can hold a directory handle open (e.g. a `python -m http.server
    // --directory dist` left running from a previous preview) even after its
    // contents are deletable. Fall back to clearing everything *inside* the
    // directory and leaving the (now-empty) directory itself in place —
    // mkdirp() right after this is a no-op on an existing dir either way.
    if (fs.existsSync(p)) {
      for (const entry of fs.readdirSync(p)) {
        fs.rmSync(path.join(p, entry), { recursive: true, force: true });
      }
    } else {
      throw err;
    }
  }
}

function mkdirp(p) {
  fs.mkdirSync(p, { recursive: true });
}

function copyFile(src, dest) {
  mkdirp(path.dirname(dest));
  fs.copyFileSync(src, dest);
}

function copyDir(srcDir, destDir) {
  mkdirp(destDir);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      copyFile(srcPath, destPath);
    }
  }
}

function writeHtml(destPath, html) {
  mkdirp(path.dirname(destPath));
  fs.writeFileSync(destPath, html, "utf8");
}

function readText(p) {
  return fs.readFileSync(p, "utf8");
}

// ---------------------------------------------------------------------------
// umbrella nav — REMOVED (rejected by KC as an ugly stacked dark header).
// Cross-section links now live natively inside each section's own nav
// instead. injectNav()/injectCourseNav() are kept as no-ops so call sites
// below don't need to be ripped out one by one.
// ---------------------------------------------------------------------------

/** No-op: previously injected the umbrella nav. Left as a pass-through. */
function injectNav(html, _currentSection) {
  return html;
}

/** Replace every literal occurrence of `from` with `to` in a string. */
function replaceAll(str, from, to) {
  return str.split(from).join(to);
}

/**
 * Course-specific nav injection. The course is a React 19 SPA (createRoot
 * mounts only into <div id="root">, per src/main.tsx) — inserting the nav as
 * a sibling *before* #root is safe, React never touches it, same technique
 * as injectNav() above.
 *
 * BUT the course's own React header (src/App.tsx `#main-header`) is itself
 * `sticky top-0`, and its mobile tab bar / sidebar are `sticky top-16`
 * hard-coded to sit exactly one header-height (4rem) below it. Reusing the
 * umbrella nav's normal `position: sticky; top: 0` here would stack two
 * sticky bars fighting for the same top-0 slot and break those top-16
 * offsets. Safest fix that keeps full app function: inject the same visual
 * nav (consistency with the rest of the site) but force it to
 * `position: static` for this page only, via a scoped inline override, so
 * it scrolls away normally and the app's own sticky header still becomes
 * the thing pinned to the real viewport top once scrolled past.
 */
function injectCourseNav(html) {
  return html;
}

/** Recursively collect every .html file under a directory. */
function collectHtmlFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectHtmlFiles(p));
    } else if (entry.name.endsWith(".html")) {
      out.push(p);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. clean dist/
// ---------------------------------------------------------------------------

console.log("[build] cleaning dist/");
rmrf(DIST);
mkdirp(DIST);

// ---------------------------------------------------------------------------
// 2. brand hub -> dist/ root
// ---------------------------------------------------------------------------

console.log("[build] brand hub -> /");
{
  const hubDir = path.join(ROOT, "src", "brand-hub");
  let html = readText(path.join(hubDir, "index.html"));
  html = injectNav(html, null); // no single "current" section on the hub
  html = html.replace(/<\/head>/i, '  <meta name="referrer" content="strict-origin-when-cross-origin">\n</head>');
  // Same rule as /book/: only this page's own scripts may run, and it loads nothing from outside.
  html = html.replace(/\r\n/g, "\n");
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);
  if (!hashes.length || !html.includes('<meta charset="UTF-8">')) { throw new Error("[build] /: no script or charset tag found, so the security policy could not be added"); }
  html = html.replace('<meta charset="UTF-8">', `<meta charset="UTF-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${hashes.join(" ")}; style-src 'unsafe-inline'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">`);
  writeHtml(path.join(DIST, "index.html"), html);
  copyDir(path.join(hubDir, "home"), path.join(DIST, "home"));
  copyFile(path.join(hubDir, "styles.css"), path.join(DIST, "styles.css"));
  // Branded OG share card, served from the dist root so the same absolute
  // https://kcjugran.github.io/og-card.png URL works from every section.
  copyFile(path.join(hubDir, "og-card.png"), path.join(DIST, "og-card.png"));
  // The Living Foundations mark, at the dist root for the same reason: the
  // sign-up emails sent by the `prayer-signup` edge function load it from the
  // absolute https://kcjugran.github.io/lf-logo.png. Moving or renaming this
  // breaks the logo in every email already sitting in someone's inbox.
  copyFile(path.join(hubDir, "lf-logo.png"), path.join(DIST, "lf-logo.png"));
}

// ---------------------------------------------------------------------------
// 4. coaching (hire-me) -> /coaching/, /apply/, /seminars/
//
//    Problem: index.html / apply.html / seminar.html all reference their
//    assets as relative "assets/...", and land at three different depths
//    in dist/ (/coaching/, /apply/, /seminars/). A single relative
//    "assets/" folder can't serve all three without breaking.
//
//    Solution: vendor the assets once to an absolute top-level folder,
//    /coaching-assets/, and rewrite every assets/ reference in the copied
//    HTML to the absolute path. Also rewrite the pages' own cross-links
//    (index.html <-> apply.html <-> seminar.html) to the new absolute
//    routes so navigation between them keeps working post-move.
// ---------------------------------------------------------------------------

console.log("[build] coaching -> /coaching/, /apply/, /seminars/, /coaching-assets/");
{
  const coachingDir = path.join(ROOT, "sites", "coaching");
  copyDir(path.join(coachingDir, "assets"), path.join(DIST, "coaching-assets"));

  // SEO base fixes (Phase 4): the vendored pages still carry canonical/OG/
  // JSON-LD URLs pointing at the old standalone-repo path (/hire-me/...).
  // canonicalUrl is this page's real served URL under the mega-site.
  function transformCoachingHtml(html, canonicalUrl, srcFile) {
    let out = html;
    // Referrer-Policy (the one useful security header settable via <meta> on
    // GitHub Pages; X-Frame-Options / nosniff / frame-ancestors are HTTP-header
    // only and can't be set on Pages without a CDN in front).
    out = out.replace(/<\/head>/i, '  <meta name="referrer" content="strict-origin-when-cross-origin">\n</head>');
    // No umbrella nav anymore — coaching's own cream site-nav header
    // (index.html) and the apply/seminar wordmark stay intact as-is.
    // assets/css/..., assets/js/..., assets/img/... -> /coaching-assets/...
    out = replaceAll(out, 'href="assets/', 'href="/coaching-assets/');
    out = replaceAll(out, 'src="assets/', 'src="/coaching-assets/');
    // og:image / twitter:image use content="assets/..." (not href=/src=), so
    // the rewrite above doesn't touch them — fix separately, to an absolute URL.
    out = replaceAll(out, 'content="assets/', 'content="/coaching-assets/');
    // cross-page links between the three coaching pages
    out = replaceAll(out, 'href="index.html"', 'href="/coaching/"');
    out = replaceAll(out, 'href="apply.html"', 'href="/apply/"');
    out = replaceAll(out, 'href="seminar.html"', 'href="/seminars/"');
    // stale "domain not finalized" note — domain is finalized now.
    out = out.replace(
      /\s*<!-- Domain not finalized yet \(PLAN\.md open item #1\)[^>]*-->\n?/,
      "\n"
    );
    // canonical / og:url -> this page's real URL
    out = out.replace(
      /(<link rel="canonical" href=")https:\/\/kcjugran\.github\.io\/hire-me\/[^"]*(")/,
      `$1${canonicalUrl}$2`
    );
    out = out.replace(
      /(<meta property="og:url" content=")https:\/\/kcjugran\.github\.io\/hire-me\/[^"]*(")/,
      `$1${canonicalUrl}$2`
    );
    // JSON-LD Person/Service urls -> new mega-site paths
    out = replaceAll(
      out,
      '"url": "https://kcjugran.github.io/hire-me/"',
      '"url": "https://kcjugran.github.io/coaching/"'
    );
    out = replaceAll(
      out,
      '"url": "https://kcjugran.github.io/hire-me/apply.html"',
      '"url": "https://kcjugran.github.io/apply/"'
    );
    out = replaceAll(
      out,
      '"url": "https://kcjugran.github.io/hire-me/seminar.html"',
      '"url": "https://kcjugran.github.io/seminars/"'
    );
    // resource cards ("Not ready to work together?") still point at "#"
    out = replaceAll(
      out,
      '<a class="resource-card" href="#" style="--stagger:0">',
      '<a class="resource-card" href="/clarity/" style="--stagger:0">'
    );
    out = replaceAll(
      out,
      '<a class="resource-card" href="#" style="--stagger:1">',
      '<a class="resource-card" href="/course/" style="--stagger:1">'
    );
    out = replaceAll(
      out,
      '<a class="resource-card" href="#" style="--stagger:2">',
      '<a class="resource-card" href="/articles/" style="--stagger:2">'
    );
    // cache-busting for coaching stylesheets + scripts (bitten twice by stale
    // cached CSS/JS)
    out = replaceAll(
      out,
      'href="/coaching-assets/css/styles.css"',
      `href="/coaching-assets/css/styles.css?v=${BUILD_V}"`
    );
    out = replaceAll(
      out,
      'href="/coaching-assets/css/application.css"',
      `href="/coaching-assets/css/application.css?v=${BUILD_V}"`
    );
    out = replaceAll(
      out,
      'src="/coaching-assets/js/application.js"',
      `src="/coaching-assets/js/application.js?v=${BUILD_V}"`
    );
    out = replaceAll(
      out,
      'src="/coaching-assets/js/main.js"',
      `src="/coaching-assets/js/main.js?v=${BUILD_V}"`
    );
    return out;
  }

  const pages = [
    { src: "index.html", dest: "coaching/index.html", section: "coaching", canonicalUrl: "https://kcjugran.github.io/coaching/" },
    { src: "apply.html", dest: "apply/index.html", section: "coaching", canonicalUrl: "https://kcjugran.github.io/apply/" },
    { src: "seminar.html", dest: "seminars/index.html", section: "coaching", canonicalUrl: "https://kcjugran.github.io/seminars/" },
    { src: "privacy.html", dest: "coaching/privacy/index.html", section: "coaching", canonicalUrl: "https://kcjugran.github.io/coaching/privacy/" },
  ];

  for (const p of pages) {
    let html = readText(path.join(coachingDir, p.src));
    html = transformCoachingHtml(html, p.canonicalUrl, p.src);
    html = injectNav(html, p.section);
    writeHtml(path.join(DIST, p.dest), html);
  }
}

// ---------------------------------------------------------------------------
// 5. clarity -> /clarity/, /clarity/<slug>/
//
//    Problem: clarity's sub-pages (goals.html, ikigai.html, ...) reference
//    article.css / logo.jpg and each other via same-directory relative
//    paths. Once each becomes its own dist/clarity/<slug>/index.html
//    (one directory deeper than the source), those relative refs need a
//    "../" prefix, and cross-links need to become the new pretty-URL
//    slugs.
//
//    Solution: keep article.css + logo.jpg once at dist/clarity/ (the
//    parent of every slug folder) and rewrite each sub-page's refs to
//    "../article.css", "../logo.jpg", "../<slug>/", and "../" for the
//    clarity home link. The clarity home page itself (index.html) stays
//    at dist/clarity/index.html, so its own same-dir refs are untouched
//    except its nav links to the sub-pages, which become "<slug>/".
// ---------------------------------------------------------------------------

console.log("[build] clarity -> /clarity/, /clarity/<slug>/");
{
  const clarityDir = path.join(ROOT, "sites", "clarity");
  const slugs = ["goals", "ikigai", "how-to-journal", "shadow-work", "values"];

  copyFile(path.join(clarityDir, "article.css"), path.join(DIST, "clarity", "article.css"));
  copyFile(path.join(clarityDir, "logo.jpg"), path.join(DIST, "clarity", "logo.jpg"));

  // Stale schema reference shared by every clarity page's Person "sameAs" ->
  // the course now lives at /course/, not the old standalone-repo path.
  function fixClaritySchema(html) {
    return replaceAll(
      html,
      "https://kcjugran.github.io/personal-training-foundations/",
      "https://kcjugran.github.io/course/"
    );
  }

  // Coaching cross-reference (task: point every content section back at the
  // 1:1 offer). Sub-pages already have a `.cta`/`.btn` pattern (see the
  // "Build your goal breakdown" block) — reuse it so the added block matches
  // existing style exactly, just before the closing </footer>.
  function injectClaritySubpageCta(html) {
    return html.replace(
      /\s*<\/footer>/,
      `\n  <div class="cta">
    <h2>Want 1:1 guidance instead of going it alone?</h2>
    <p>Work with KC directly — private coaching for the same clarity and goal work, tailored to you.</p>
    <a class="btn" href="/coaching/">Work with KC 1:1 &rarr;</a>
  </div>
\n</footer>`
    );
  }

  // Small on-brand cross-section links near the logo/header — NOT the
  // internal Clarity content tabs (those stay untouched). Subpages: added
  // into the .topbar, right after the brand link, reusing the topbar nav's
  // own link color/size (see article.css ".topbar nav a").
  function injectClaritySubpageHeaderLinks(html) {
    return html.replace(
      /(<a class="brand" href="\.\.\/">[\s\S]*?<\/a>)(\s*<nav>)/,
      `$1
    <div style="margin-left:1.25rem;display:flex;align-items:center;gap:0.9rem;font-family:system-ui,sans-serif;font-size:12px;flex-shrink:0">
      <a href="/coaching/" style="color:rgba(247,243,236,0.62);text-decoration:none;white-space:nowrap">Personal Coaching &rarr;</a>
    </div>$2`
    );
  }

  // index.html sidebar app: small link group under the "Living Foundations"
  // tagline, above the internal content-tab nav (<nav class="nav">, left
  // untouched).
  function injectClarityIndexHeaderLinks(html) {
    return html.replace(
      /(<p>Living Foundations<\/p>\s*<\/div>)(\s*<nav class="nav">)/,
      `$1
    <div style="display:flex;flex-direction:column;gap:0.35rem;margin:0.75rem 0 0;padding:0 0 0.75rem;border-bottom:1px solid rgba(255,255,255,0.08)">
      <a href="/coaching/" style="font-size:12px;color:#7A9E7E;text-decoration:none">Personal Coaching &rarr;</a>
      <a href="/course/" style="font-size:12px;color:rgba(247,243,236,0.55);text-decoration:none">Course</a>
      <a href="/articles/" style="font-size:12px;color:rgba(247,243,236,0.55);text-decoration:none">Articles</a>
    </div>$2`
    );
  }

  // index.html has no <footer> (it's a single-page sidebar app) — add a
  // small matching link at the bottom of the sidebar's bonus nav instead.
  function injectClaritySidebarCta(html) {
    return html.replace(
      /(<div class="nav-bonus">[\s\S]*?<\/div>)(\s*<\/aside>)/,
      `$1\n    <div class="nav-bonus" style="margin-top:0.5rem;border-top:1px solid rgba(122,158,126,0.25);padding-top:0.75rem">
      <a href="/coaching/" style="display:flex;align-items:center;gap:8px;padding:0.6rem 0.9rem;font-size:0.85rem;color:#F7F3EC;text-decoration:none">Work with KC 1:1 &rarr;</a>
    </div>$2`
    );
  }

  // Clarity home page: same directory as article.css/logo.jpg, only the
  // nav links to sub-pages need to become pretty-URL folders.
  {
    let html = readText(path.join(clarityDir, "index.html"));
    for (const slug of slugs) {
      html = replaceAll(html, `href="${slug}.html"`, `href="${slug}/"`);
    }
    html = fixClaritySchema(html);
    html = injectClarityIndexHeaderLinks(html);
    html = injectClaritySidebarCta(html);
    html = injectNav(html, "clarity");
    writeHtml(path.join(DIST, "clarity", "index.html"), html);
  }

  // Sub-pages: one directory deeper, so same-dir refs need "../".
  for (const slug of slugs) {
    let html = readText(path.join(clarityDir, `${slug}.html`));
    html = replaceAll(html, 'href="article.css"', 'href="../article.css"');
    html = replaceAll(html, 'src="logo.jpg"', 'src="../logo.jpg"');
    html = replaceAll(html, 'href="logo.jpg"', 'href="../logo.jpg"');
    html = replaceAll(html, 'href="index.html"', 'href="../"');
    for (const other of slugs) {
      if (other === slug) continue;
      html = replaceAll(html, `href="${other}.html"`, `href="../${other}/"`);
    }
    // canonical/og:url/mainEntityOfPage/breadcrumb still use the flat
    // "<slug>.html" filename; the real served URL is the pretty "<slug>/".
    html = replaceAll(
      html,
      `https://kcjugran.github.io/clarity/${slug}.html`,
      `https://kcjugran.github.io/clarity/${slug}/`
    );
    html = fixClaritySchema(html);
    html = injectClaritySubpageHeaderLinks(html);
    html = injectClaritySubpageCta(html);
    html = injectNav(html, "clarity");
    writeHtml(path.join(DIST, "clarity", slug, "index.html"), html);
  }
}

// ---------------------------------------------------------------------------
// 6. course (React 19 + Vite + TS, vendored copy of Personal Training
//    Foundations) -> /course/*
//
//    The vendored copy in sites/course/ has its Vite `base` wired to
//    `/course/` whenever MEGASITE=1 is set (see sites/course/vite.config.ts),
//    which also drives its runtime withBase()/chapterUrl() helpers and the
//    generate-seo.ts canonical URLs — one env var relocates the whole app.
//
//    Build strategy: if sites/course/dist/ already exists, trust it and just
//    copy (fast path — lets you `npm run build:megasite` once in
//    sites/course/ and re-run `node build.mjs` freely without rebuilding
//    every time). If it's missing, build.mjs shells out and builds it here
//    so a clean checkout + `node build.mjs` still works standalone (and so
//    CI can do the same, see deploy.yml).
// ---------------------------------------------------------------------------

console.log("[build] course -> /course/");
{
  const courseDir = path.join(ROOT, "sites", "course");
  const courseDist = path.join(courseDir, "dist");

  if (!fs.existsSync(courseDist)) {
    console.log("[build]   sites/course/dist missing — building course now (npm install + build:megasite)");
    if (!fs.existsSync(path.join(courseDir, "node_modules"))) {
      execSync("npm install", { cwd: courseDir, stdio: "inherit" });
    }
    execSync("npm run build:megasite", {
      cwd: courseDir,
      stdio: "inherit",
      env: { ...process.env, MEGASITE: "1" },
    });
  } else {
    console.log("[build]   using existing sites/course/dist (delete it to force a rebuild)");
  }

  const courseOut = path.join(DIST, "course");
  copyDir(courseDist, courseOut);

  // Inject the umbrella nav into every prerendered HTML page (front matter +
  // one per chapter from generate-seo.ts). See injectCourseNav() above for
  // why this uses a static (non-sticky) variant instead of the standard one.
  for (const htmlFile of collectHtmlFiles(courseOut)) {
    let html = readText(htmlFile);
    html = injectCourseNav(html);
    fs.writeFileSync(htmlFile, html, "utf8");
  }
}

// ---------------------------------------------------------------------------
// 7. articles (11ty, vendored copy of Living Foundations) -> /articles/*
//
//    The vendored copy in sites/articles/ has `pathPrefix: "/articles/"` set
//    in its eleventy.config.js, so every internal link/asset/canonical is
//    already baked with the /articles/ prefix at 11ty build time. Permalinks
//    are kept as the source's `/videos/<slug>/`, so the served path once
//    copied under dist/articles/ is /articles/videos/<slug>/.
//
//    The umbrella nav is ALSO already baked in at 11ty build time (injected
//    into sites/articles/src/_includes/base.njk), so — unlike coaching/
//    clarity/course — we do NOT call injectNav() here; just copy the tree.
//
//    Build strategy mirrors the course: if sites/articles/_site exists, copy
//    it (fast path); if missing, shell out and build it so a clean checkout +
//    `node build.mjs` works standalone (and CI, see deploy.yml).
// ---------------------------------------------------------------------------

console.log("[build] articles -> /articles/");
{
  const articlesDir = path.join(ROOT, "sites", "articles");
  const articlesOut = path.join(articlesDir, "_site");

  if (!fs.existsSync(articlesOut)) {
    console.log("[build]   sites/articles/_site missing — building articles now (npm install + eleventy)");
    if (!fs.existsSync(path.join(articlesDir, "node_modules"))) {
      execSync("npm install", { cwd: articlesDir, stdio: "inherit" });
    }
    execSync("npx @11ty/eleventy", { cwd: articlesDir, stdio: "inherit" });
  } else {
    console.log("[build]   using existing sites/articles/_site (delete it to force a rebuild)");
  }

  // Copy as-is — pathPrefix + nav are already baked into the 11ty output.
  copyDir(articlesOut, path.join(DIST, "articles"));
}

// ---------------------------------------------------------------------------
// 7b. book -> /book/ (standalone booking page for the 40+ classes, copied as-is; Karan 2026-12-21)
// ---------------------------------------------------------------------------
console.log("[build] book -> /book/");
copyDir(path.join(ROOT, "sites", "book"), path.join(DIST, "book"));
// Only this page's own script may run, and it may talk only to the form service. Injected code is refused by the browser.
{
  const file = path.join(DIST, "book", "index.html");
  const page = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const hashes = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);
  const csp = `default-src 'none'; script-src ${hashes.join(" ")}; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src https://api.web3forms.com; base-uri 'none'; form-action 'none'`;
  if (!hashes.length || !page.includes('<meta charset="utf-8">')) { throw new Error("[build] /book/: no script or charset tag found, so the security policy could not be added"); }
  fs.writeFileSync(file, page.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${csp}">\n<meta name="referrer" content="strict-origin-when-cross-origin">`));
}

// ---------------------------------------------------------------------------
// 8. root-level discovery files: robots.txt, sitemap.xml (index),
//    sitemap-pages.xml (static pages), llms.txt (master AI index).
//
//    Sub-site sitemaps already exist in their own build output
//    (course/sitemap.xml, articles/sitemap.xml) and are just referenced here,
//    not regenerated. sitemap-pages.xml covers the static pages assembled
//    directly by this script (brand hub, coaching, clarity).
// ---------------------------------------------------------------------------

console.log("[build] root discovery files -> /robots.txt, /sitemap.xml, /sitemap-pages.xml, /llms.txt");
{
  const BASE = "https://kcjugran.github.io";

  // -- robots.txt --------------------------------------------------------
  const robotsTxt = `User-agent: *
Allow: /

# AI crawlers / answer-engine bots — explicitly welcomed, not blocked.
User-agent: GPTBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: Claude-Web
Allow: /

User-agent: anthropic-ai
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Perplexity-User
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: GoogleOther
Allow: /

User-agent: CCBot
Allow: /

User-agent: Applebot
Allow: /

User-agent: Applebot-Extended
Allow: /

User-agent: Bytespider
Allow: /

User-agent: Amazonbot
Allow: /

User-agent: meta-externalagent
Allow: /

User-agent: cohere-ai
Allow: /

User-agent: DuckAssistBot
Allow: /

Sitemap: ${BASE}/sitemap.xml
`;
  writeHtml(path.join(DIST, "robots.txt"), robotsTxt);

  // -- sitemap-pages.xml (static pages assembled by this script) ---------
  const claritySlugs = ["goals", "ikigai", "how-to-journal", "shadow-work", "values"];
  const staticPageUrls = [
    `${BASE}/`,
    `${BASE}/coaching/`,
    `${BASE}/apply/`,
    `${BASE}/seminars/`,
    `${BASE}/clarity/`,
    ...claritySlugs.map((slug) => `${BASE}/clarity/${slug}/`),
  ];
  const sitemapPagesXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${staticPageUrls
    .map((loc) => `  <url>\n    <loc>${loc}</loc>\n  </url>`)
    .join("\n")}\n</urlset>\n`;
  writeHtml(path.join(DIST, "sitemap-pages.xml"), sitemapPagesXml);

  // -- sitemap.xml (index, references sub-site sitemaps + sitemap-pages.xml) --
  // Only reference a sub-sitemap if it actually landed in dist/ (defensive —
  // if a sub-site's build output is ever missing/renamed, don't 404 from the index).
  const candidateSitemaps = [
    `${BASE}/sitemap-pages.xml`,
    fs.existsSync(path.join(DIST, "course", "sitemap.xml")) ? `${BASE}/course/sitemap.xml` : null,
    fs.existsSync(path.join(DIST, "articles", "sitemap.xml")) ? `${BASE}/articles/sitemap.xml` : null,
  ].filter(Boolean);
  const sitemapIndexXml = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${candidateSitemaps
    .map((loc) => `  <sitemap>\n    <loc>${loc}</loc>\n  </sitemap>`)
    .join("\n")}\n</sitemapindex>\n`;
  writeHtml(path.join(DIST, "sitemap.xml"), sitemapIndexXml);

  // -- llms.txt (master AI-readable index) --------------------------------
  const llmsTxt = `# KC Jugran

> Premium holistic coach — body, breath, and mind. Sessions in Hindi or English. Private 1:1 coaching, seminars, a free practical-training course, companion articles, and a free life-clarity guide — all under one roof.

## Coaching

- [Coaching](${BASE}/coaching/): Private 1:1 holistic coaching — body, breath, and mind, one system built for the long term. Sessions in Hindi or English. By application only.
- [Apply](${BASE}/apply/): Application for the private coaching roster.
- [Seminars](${BASE}/seminars/): Live seminars and workshops for gyms, teams, and events.

## Course

- [Personal Training Foundations](${BASE}/course/): A free, practical coaching manual — technique, programming, nutrition, injury management. Also has its own AI index at ${BASE}/course/llms.txt (full text: ${BASE}/course/llms-full.txt).

## Articles

- [Living Foundations Articles](${BASE}/articles/): Practical, no-jargon video companion articles on training, recovery, and mindset. Also has its own AI index at ${BASE}/articles/llms.txt.

## Clarity

- [Clarity](${BASE}/clarity/): A free guide to cutting through the noise — Ikigai, values, goal-setting, shadow work, and journaling.
`;
  writeHtml(path.join(DIST, "llms.txt"), llmsTxt);
}

// ---------------------------------------------------------------------------
// 9. branded 404 page -> dist/404.html
//
//    GitHub Pages auto-serves /404.html for any unknown path on a user site.
//    Self-contained: reuses the brand hub's own tokens/styles (/styles.css)
//    plus the umbrella nav, so no new design system is introduced.
// ---------------------------------------------------------------------------

console.log("[build] 404 page -> /404.html");
{
  let html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Page not found — KC Jugran</title>
<meta name="robots" content="noindex, follow">
<link rel="icon" href="/coaching-assets/img/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&amp;family=Playfair+Display:wght@600;700&amp;display=swap" rel="stylesheet">
<link rel="stylesheet" href="/styles.css">
<style>
  .not-found-hero {
    max-width: 720px;
    margin: 0 auto;
    padding: 6rem 1.5rem 3rem;
    text-align: center;
  }
  .not-found-hero .eyebrow { justify-content: center; }
  .not-found-hero h1 { font-size: clamp(2rem, 3.5vw + 1rem, 3rem); }
  .not-found-hero p.lede {
    color: var(--sand-dark);
    font-size: 1.05rem;
    max-width: 44ch;
    margin: 0 auto 2.5rem;
  }
</style>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>

<main id="main">
  <section class="not-found-hero">
    <p class="eyebrow">404</p>
    <h1>This page moved, or doesn't exist.</h1>
    <p class="lede">Whatever you were looking for isn't here anymore — but everything else on the site still is. Pick a section below.</p>
  </section>

  <section class="route-grid">
    <a class="route-card route-primary" href="/coaching/" style="--stagger:0">
      <span class="video-card-tag">Most Popular</span>
      <h2>Coaching</h2>
      <p>Private 1:1 holistic coaching. By application.</p>
      <span class="route-cta">Explore coaching</span>
    </a>
    <a class="route-card" href="/course/" style="--stagger:1">
      <span class="video-card-tag">Free</span>
      <h2>Course</h2>
      <p>Personal Training Foundations — the practical manual.</p>
      <span class="route-cta">Start the course</span>
    </a>
    <a class="route-card" href="/articles/" style="--stagger:2">
      <span class="video-card-tag">Free</span>
      <h2>Articles</h2>
      <p>Practical writing on training, recovery, and mind.</p>
      <span class="route-cta">Read articles</span>
    </a>
    <a class="route-card" href="/clarity/" style="--stagger:3">
      <span class="video-card-tag">Free</span>
      <h2>Clarity</h2>
      <p>A free guide to cutting through the noise.</p>
      <span class="route-cta">Open Clarity</span>
    </a>
  </section>

  <p style="text-align:center;padding-bottom:4rem">
    <a href="/" style="color:var(--sage);font-weight:600;text-decoration:none">&larr; Back to the home hub</a>
  </p>
</main>
</body>
</html>
`;
  writeHtml(path.join(DIST, "404.html"), html);
}

// ---------------------------------------------------------------------------
// 9. UPI lock: the only UPI ID allowed anywhere on the site is Karan's. Any other one stops the deploy.
//    (publisher/site_guard.py on his PC checks the live page too, in case this file itself is changed.)
// ---------------------------------------------------------------------------
{
  const UPI = "kcjugran@ybl", bad = [];
  let seen = 0;
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { return walk(f); }
    if (!/\.(html|js|json|svg)$/.test(e.name)) { return; }
    const t = fs.readFileSync(f, "utf8");
    const ids = [...t.matchAll(/data-upi="([^"]*)"/g), ...t.matchAll(/[?&]pa=([\w.%-]+(?:@|%40)[\w.-]+)/gi),
      ...t.matchAll(/\b([\w.-]{2,}@(?:ybl|ibl|axl|ok(?:axis|hdfcbank|icici|sbi)|paytm|pt(?:axis|hdfc|sbi|yes)|upi|apl|yapl|waaxis|wahdfcbank|waicici|wasbi))(?![\w.-])/gi)];
    ids.forEach((m) => { const id = decodeURIComponent(m[1]); if (id === UPI) { seen++; } else { bad.push(`${id} in ${path.relative(DIST, f)}`); } });
  });
  walk(DIST);
  if (bad.length || !seen) { throw new Error("[build] UPI lock: " + (bad.length ? "unknown UPI ID: " + bad.join(", ") : "Karan's UPI ID is missing")); }
  console.log("[build] UPI lock ok");
}

// ---------------------------------------------------------------------------
// 10. Content policy on every page: the browser runs only the scripts that were in the page at build time, and pages may
//     talk only to the services listed here. New embed, form service or CDN -> add its address below or it will be blocked.
// ---------------------------------------------------------------------------
{
  const CONNECT = {
    articles: ["https://rvkgmugkhkmtbrwetphm.supabase.co"],
    apply: ["https://script.google.com", "https://script.googleusercontent.com"],
    clarity: ["https://api.groq.com"],
  };
  const sha = (t) => `'sha256-${createHash("sha256").update(t).digest("base64")}'`;
  const decode = (t) => t.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  let done = 0;
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { return walk(f); }
    if (!e.name.endsWith(".html")) { return; }
    const page = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
    if (page.includes('http-equiv="Content-Security-Policy"')) { done++; return; }
    if (!/<head[^>]*>/i.test(page)) { throw new Error("[build] content policy: no <head> in " + path.relative(DIST, f)); }
    const inline = [...page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) => !/\bsrc=|application\/(ld\+)?json/i.test(m[1])).map((m) => sha(m[2]));
    const handlers = [...page.replace(/<script\b[\s\S]*?<\/script>/gi, "").matchAll(/\son[a-z]+="([^"]*)"/gi)].map((m) => sha(decode(m[1])));
    const scripts = ["'self'", ...new Set(inline), ...(handlers.length ? ["'unsafe-hashes'", ...new Set(handlers)] : [])];
    const section = path.relative(DIST, f).split(path.sep)[0];
    const csp = [
      "default-src 'self'", `script-src ${scripts.join(" ")}`, "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com", "img-src 'self' data: blob: https://i.ytimg.com",
      "frame-src https://www.youtube.com https://www.youtube-nocookie.com", `connect-src ${["'self'", ...(CONNECT[section] || [])].join(" ")}`,
      "object-src 'none'", "base-uri 'self'", "form-action 'self'", "upgrade-insecure-requests",
    ].join("; ");
    const tag = `<meta http-equiv="Content-Security-Policy" content="${csp}">` + (/name="referrer"/i.test(page) ? "" : '\n<meta name="referrer" content="strict-origin-when-cross-origin">');
    const at = /<meta charset=[^>]*>/i.test(page) ? /<meta charset=[^>]*>/i : /<head[^>]*>/i;
    fs.writeFileSync(f, page.replace(at, (m) => `${m}\n${tag}`), "utf8");
    done++;
  });
  walk(DIST);
  console.log(`[build] content policy on ${done} pages`);
}

// ---------------------------------------------------------------------------
// 11. Bodyguard: the last look before anything goes online. Any finding stops the deploy and the old site stays up.
//     (Karan 2026-12-25. Posts have the same guard in Living Foundations/publisher/bodyguard.py.)
// ---------------------------------------------------------------------------
// The form scripts run inside Google, so visitors never need them.
for (const f of ["apps-script.gs", "prospects-apps-script.gs"]) { fs.rmSync(path.join(DIST, "coaching-assets", "js", f), { force: true }); }
{
  const SECRET = /sb_secret_\w{8,}|\b[sr]k_live_\w{8,}|\bsk-(?:or-|ant-|proj-)[\w-]{16,}|\bgsk_\w{30,}|\bxkeysib-\w{16,}|\bgh[pousr]_\w{30,}|\bgithub_pat_\w{20,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY/;
  const PRIVATE = /zoom\.us\/(?:j|my|s|w)\/|[A-Z]:\\(?:Users|Softwarew|Temp)\\/;
  const OUTSIDE = /<(?:script|iframe|object|embed)\b[^>]*?\b(?:src|data)=["'](?:https?:)?\/\/(?!(?:www\.)?(?:youtube|youtube-nocookie)\.com\/)([^/"']+)/gi;
  const found = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const f = path.join(dir, e.name), rel = path.relative(DIST, f);
    if (/^\.(?!nojekyll|well-known)/.test(e.name) || /\.(env|pem|key|sql|bak|map|gs|log|sqlite|db)$/i.test(e.name)) { found.push(`${rel}: a file that should not be public`); return; }
    if (e.isDirectory()) { return walk(f); }
    if (!/\.(html|js|mjs|css|json|svg|txt|xml|webmanifest)$/i.test(e.name)) { return; }
    const t = fs.readFileSync(f, "utf8");
    if (SECRET.test(t)) { found.push(`${rel}: a secret key`); }
    if (PRIVATE.test(t)) { found.push(`${rel}: a private meeting link or a path from the PC`); }
    if (e.name.endsWith(".html")) {
      if (!t.includes('http-equiv="Content-Security-Policy"')) { found.push(`${rel}: no content policy`); }
      for (const m of t.matchAll(OUTSIDE)) { found.push(`${rel}: runs outside code from ${m[1]}`); }
    }
  });
  walk(DIST);
  if (found.length) { throw new Error("[build] bodyguard stopped this deploy:\n  " + found.slice(0, 20).join("\n  ")); }
  console.log("[build] bodyguard ok");
}

console.log("[build] done -> dist/");
