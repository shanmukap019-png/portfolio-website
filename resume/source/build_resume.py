"""Generate, render and check both resumes from one content source.

Run: python build_resume.py --check-links
Dependencies: see requirements-resume.txt. No application repositories are modified.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from html import escape, unescape
from itertools import combinations
import json
from pathlib import Path
import re
import shutil
import subprocess
import unicodedata
import urllib.error
import urllib.request

import fitz
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
VERIFY = ROOT / "verification"
STEM = "Shanmuka_Priya_Katta_Resume_"


def link(item: dict) -> str:
    text = escape(item["text"])
    return f'<a href="{escape(item["url"], quote=True)}">{text}</a>' if item.get("url") else text


def bullets(items: list[str]) -> str:
    return "<ul>" + "".join(f"<li>{escape(text)}</li>" for text in items) + "</ul>"


def document(data: dict, edition: str) -> str:
    contacts = data["contacts"]
    contact_rows = "".join(
        '<div class="contact-row">'
        + '<span class="separator"> · </span>'.join(link(item) for item in row)
        + "</div>"
        for row in (contacts[:3], contacts[3:])
    )
    skills = "".join(
        f'<p><strong>{escape(s["label"])}:</strong> {escape(s["text"])}</p>'
        for s in data["skills"]
    )
    experience = "".join(
        '<article class="entry experience">'
        f'<div class="entry-heading"><h3>{escape(e["title"])}</h3>'
        f'<p class="dates">{escape(e["dates"])}</p></div>'
        f'<p class="detail">{escape(e["detail"])}</p>'
        + bullets(e["bullets"]) + "</article>"
        for e in data["experience"]
    )
    projects = "".join(
        '<article class="entry project">'
        f'<div class="project-heading"><h3>{escape(p["name"])}</h3>'
        f'{link(p["link"]) if p.get("link") else ""}</div>'
        + (f'<p class="project-label">{escape(p["label"])}</p>' if p["label"] else "")
        + bullets(p["bullets"]) + "</article>"
        for p in data["projects"]
    )
    edu = data["education"]
    achievements = (
        '<section class="achievements" aria-labelledby="achievements">'
        f'<h2 id="achievements">{escape(data.get("achievements_title", "Achievements"))}</h2>'
        + bullets(data["achievements"]) + "</section>"
    ) if data.get("achievements") else ""
    grade = f'<p class="coursework">{escape(edu["grade"])}</p>' if edu.get("grade") else ""
    coursework = f'<p class="coursework">Coursework: {escape(edu["coursework"])}</p>' if edu.get("coursework") else ""
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{escape(data["name"])} — {edition} Resume</title>
<link rel="stylesheet" href="resume.css"></head><body>
<main class="page {edition.lower()}">
<header><h1>{escape(data["name"])}</h1>
<p class="headline">{escape(data["headline"])}</p>
<div class="contact">{contact_rows}</div></header>
<section aria-labelledby="summary"><h2 id="summary">Summary</h2><p>{escape(data["summary"])}</p></section>
<section class="skills" aria-labelledby="skills"><h2 id="skills">Technical Skills</h2>{skills}</section>
<section aria-labelledby="experience"><h2 id="experience">Experience</h2>{experience}</section>
<section aria-labelledby="projects"><h2 id="projects">Projects</h2>{projects}</section>
{achievements}
<section class="education" aria-labelledby="education"><h2 id="education">Education</h2>
<p class="degree">{escape(edu["degree"])}</p>
<div class="entry-heading institution"><p>{escape(edu["institution"])}</p><p class="dates">{escape(edu["dates"])}</p></div>
{grade}{coursework}</section>
</main></body></html>
'''


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    text = re.sub(r"(?<=\w)-\s*\n\s*(?=\w)", "-", text)
    return re.sub(r"\s+", " ", text).strip()


def check_url(url: str) -> dict:
    result = {"url": url}
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "ResumeLinkVerification/1.0"})
        with urllib.request.urlopen(req, timeout=30) as response:
            body = response.read(1_000_000).decode("utf-8", "replace")
            title = re.search(r"<title[^>]*>(.*?)</title>", body, re.I | re.S)
            result.update(status=response.status, final_url=response.url,
                          title=unescape(normalize(title.group(1))) if title else None)
    except urllib.error.HTTPError as exc:
        result.update(status=exc.code, note="HTTP response; may be access-controlled")
    except Exception as exc:
        result.update(status=None, note=f"{type(exc).__name__}: {exc}")
    return result


def verify_pdf(path: Path, expected: list[str], links: set[str]) -> dict:
    doc = fitz.open(path)
    text = "\n".join(page.get_text(sort=False) for page in doc)
    (VERIFY / f"{path.stem}.txt").write_text(text, encoding="utf-8")
    normalized = normalize(text)
    missing = [s for s in expected if normalize(s) not in normalized]
    pdf_links = {l["uri"] for page in doc for l in page.get_links() if "uri" in l}
    headings = ["Summary", "Technical Skills", "Experience", "Projects", "Education"]
    positions = [text.find(h) for h in headings]
    spans = [s for page in doc for b in page.get_text("dict")["blocks"]
             if "lines" in b for line in b["lines"] for s in line["spans"] if s["text"].strip()]
    outside = [s["text"] for s in spans if not doc[0].rect.contains(fitz.Rect(s["bbox"]))]
    overlaps = []
    for page in doc:
        for a, b in combinations(page.get_text("words"), 2):
            intersection = fitz.Rect(a[:4]) & fitz.Rect(b[:4])
            if not intersection.is_empty and intersection.width > .6 and intersection.height > 1:
                overlaps.append([a[4], b[4]])
    fonts = {f[0]: f[3] for page in doc for f in page.get_fonts()}
    fonts_embedded = all(bool(doc.extract_font(xref)[3]) for xref in fonts)
    tagged = "null" not in doc.xref_get_key(doc.pdf_catalog(), "StructTreeRoot")
    # Remove only surplus page previews produced by this generator on earlier runs.
    for old_preview in VERIFY.glob(f"{path.stem}-page-*.png"):
        number = re.fullmatch(re.escape(path.stem) + r"-page-(\d+)\.png", old_preview.name)
        if number and int(number.group(1)) > len(doc):
            old_preview.unlink()
    for i, page in enumerate(doc, 1):
        page.get_pixmap(matrix=fitz.Matrix(1.7, 1.7), alpha=False).save(
            str(VERIFY / f"{path.stem}-page-{i}.png"))
    result = {
        "pages": len(doc), "selectable_text_characters": len(text),
        "missing_source_text": missing, "missing_links": sorted(links - pdf_links),
        "clickable_link_annotations": sum(len(p.get_links()) for p in doc),
        "section_reading_order_ok": positions == sorted(positions) and min(positions) >= 0,
        "out_of_page_text": outside, "replacement_glyphs": "\ufffd" in text,
        "overlapping_words": overlaps, "all_fonts_embedded": fonts_embedded,
        "tagged_pdf": tagged,
        "minimum_text_size_pt": round(min(s["size"] for s in spans), 2),
        "image_count": sum(len(p.get_images()) for p in doc),
        "fonts": sorted({f[3] for p in doc for f in p.get_fonts()}),
        "render_scale": 1.7,
    }
    result["passed"] = (len(doc) == 1 and len(text) > 2000 and not missing
                        and not result["missing_links"] and result["section_reading_order_ok"]
                        and not outside and not overlaps and fonts_embedded and tagged
                        and not result["replacement_glyphs"])
    doc.close()
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-links", action="store_true", help="Check public HTTP destinations")
    parser.add_argument("--content", type=Path, default=ROOT / "resume-content.json",
                        help="Content JSON (default: the main resume). Use for tailored editions.")
    parser.add_argument("--out", type=Path, default=ROOT.parent,
                        help="Folder for the PDFs (default: resume/, which the site serves).")
    args = parser.parse_args()
    main_edition = args.content.resolve() == (ROOT / "resume-content.json").resolve()
    out_dir = args.out.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    data = json.loads(args.content.read_text(encoding="utf-8"))
    VERIFY.mkdir(exist_ok=True)
    results = {}
    with sync_playwright() as playwright:
        # The pinned Playwright Chromium is preferred. Installed Chrome is a fallback.
        executable = Path(playwright.chromium.executable_path)
        options = {} if executable.exists() else {"channel": "chrome"}
        browser = playwright.chromium.launch(headless=True, **options)
        page = browser.new_page(viewport={"width": 1000, "height": 1300}, device_scale_factor=1)
        page.emulate_media(media="print")
        for edition in ("ATS", "Dark"):
            html_path = ROOT / (f"{STEM}{edition}.html" if main_edition else f"_tailored_{edition}.html")
            html_path.write_text(document(data, edition), encoding="utf-8")
            page.goto(html_path.as_uri(), wait_until="networkidle")
            page.evaluate("document.fonts.ready")
            visible_text = page.locator("main").inner_text()
            expected = page.locator("h1,h2,h3,li,.skills p,.summary,.headline,.detail,.project-label,.degree,.coursework").all_text_contents()
            expected.extend([data["summary"], data["education"]["institution"]])
            expected.extend(c["text"] for c in data["contacts"])
            expected.extend(e["dates"] for e in data["experience"])
            expected.append(data["education"]["dates"])
            urls = set(page.locator("a").evaluate_all("els => els.map(el => el.href)"))
            layout = page.evaluate("""() => {
                const root = document.querySelector('main');
                const box = root.getBoundingClientRect();
                const maxHeight = 297 / 25.4 * 96;
                const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
                const overflow = [];
                const bodySizes = [];
                while (walker.nextNode()) {
                    const node = walker.currentNode;
                    if (!node.textContent.trim()) continue;
                    const range = document.createRange(); range.selectNodeContents(node);
                    for (const r of range.getClientRects()) {
                        if (r.width && (r.left < box.left || r.right > box.right + 1 ||
                            r.bottom > box.top + maxHeight + 1)) overflow.push(node.textContent);
                    }
                    if (node.parentElement.matches('li,section > p:not(.coursework)'))
                        bodySizes.push(parseFloat(getComputedStyle(node.parentElement).fontSize) * .75);
                }
                return {height_px: box.height, a4_height_px: maxHeight,
                    overflow, minimum_body_size_pt: Math.min(...bodySizes)};
            }""")
            pdf_path = out_dir / f"{STEM}{edition}.pdf"  # final PDFs live in resume/
            page.pdf(path=str(pdf_path), format="A4", print_background=True,
                     prefer_css_page_size=True, display_header_footer=False,
                     tagged=True, outline=True, scale=1)
            result = verify_pdf(pdf_path, expected, urls)
            result["browser_layout"] = layout
            result["source_visible_characters"] = len(visible_text)
            utility = shutil.which("pdftotext")
            if utility:
                output = VERIFY / f"{pdf_path.stem}.pdftotext.txt"
                subprocess.run([utility, "-enc", "UTF-8", str(pdf_path), str(output)], check=True)
                extracted = normalize(output.read_text(encoding="utf-8"))
                result["independent_pdftotext_missing"] = [s for s in expected if normalize(s) not in extracted]
                result["passed"] = result["passed"] and not result["independent_pdftotext_missing"]
            else:
                result["independent_pdftotext_missing"] = None
            result["passed"] = result["passed"] and not layout["overflow"] and layout["minimum_body_size_pt"] >= 9.99
            results[edition] = result
            print(f'{edition}: {result["pages"]} page(s), '
                  f'{result["clickable_link_annotations"]} links, checks={result["passed"]}')
        browser.close()
    if args.check_links:
        urls = {c["url"] for c in data["contacts"] if c.get("url", "").startswith("http")}
        urls.update(p["link"]["url"] for p in data["projects"] if p.get("link", {}).get("url"))
        with ThreadPoolExecutor(max_workers=6) as pool:
            links = list(pool.map(check_url, sorted(urls)))
        (VERIFY / "link-checks.json").write_text(json.dumps(links, indent=2, ensure_ascii=False), encoding="utf-8")
    (VERIFY / "checks.json").write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
    if not all(result["passed"] for result in results.values()):
        raise SystemExit("Resume checks failed; inspect verification/checks.json before delivery.")
    # The site's Resume buttons open the Dark edition under a stable name.
    dark = out_dir / f"{STEM}Dark.pdf"
    if main_edition and dark.exists():
        shutil.copyfile(dark, out_dir / "Shanmuka_Priya_Katta_Resume.pdf")
        print("synced Dark edition -> resume/Shanmuka_Priya_Katta_Resume.pdf")


if __name__ == "__main__":
    main()
