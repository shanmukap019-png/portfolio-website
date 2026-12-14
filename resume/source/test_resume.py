"""Small regression tests for the maintainable resume source and HTML builder."""
from copy import deepcopy
from html import escape
import json
import unittest

from build_resume import ROOT, document, link, normalize


class ResumeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((ROOT / "resume-content.json").read_text(encoding="utf-8"))

    def test_link_and_html_escaping(self):
        self.assertEqual(link({"text": "A & B"}), "A &amp; B")
        self.assertEqual(link({"text": "Profile", "url": "https://example.org/?a=1&b=2"}),
                         '<a href="https://example.org/?a=1&amp;b=2">Profile</a>')
        modified = deepcopy(self.data)
        modified["name"] = '<script>alert("x")</script>'
        self.assertNotIn('<h1><script>', document(modified, "ATS"))

    def test_both_editions_have_all_bullets(self):
        for edition in ("ATS", "Dark"):
            html = document(self.data, edition)
            for entry in self.data["experience"] + self.data["projects"]:
                for bullet in entry["bullets"]:
                    self.assertIn(escape(bullet), html)
            expected_links = sum(1 for c in self.data["contacts"] if c.get("url")) + \
                sum(1 for p in self.data["projects"] if p.get("link"))
            self.assertEqual(html.count('<a href='), expected_links)
            for item in self.data.get("achievements", []):
                self.assertIn(escape(item), html)

    def test_section_order(self):
        html = document(self.data, "ATS")
        positions = [html.index(f'id="{heading}"') for heading in
                     ["summary", "skills", "experience", "projects", "achievements", "education"]]
        self.assertEqual(positions, sorted(positions))

    def test_private_projects_have_no_link(self):
        html = document(self.data, "ATS")
        for project in self.data["projects"]:
            if "private" in project["label"].lower():
                self.assertNotIn("link", project)

    def test_no_ended_roles_or_unverified_counts(self):
        text = json.dumps(self.data, ensure_ascii=False)
        for banned in ("co-founder Akhil", "Akhil Chiluvari, co-founder", "500+"):
            self.assertNotIn(banned, text)

    def test_extraction_normalization(self):
        self.assertEqual(normalize("An AI-\npowered product"), "An AI-powered product")
        self.assertEqual(normalize("  Some\n text  "), "Some text")


if __name__ == "__main__":
    unittest.main()
