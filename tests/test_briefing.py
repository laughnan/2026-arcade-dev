import unittest

from arcade_focus_brief.briefing import NewsItem, build_brief, normalize_news_results


class BriefingTests(unittest.TestCase):
    def test_normalize_news_results_ignores_invalid_items(self):
        raw = [
            {"title": "A useful signal", "source": "Arcade", "link": "https://example.com"},
            {"source": "No title"},
            "bad item",
        ]

        results = normalize_news_results(raw)

        self.assertEqual(len(results), 1)
        self.assertEqual(results[0].title, "A useful signal")
        self.assertEqual(results[0].source, "Arcade")

    def test_build_brief_contains_context_and_actions(self):
        brief = build_brief(
            "agent tooling",
            "I need a takehome demo.",
            [NewsItem(title="SDK example shipped", source="Docs", link="https://example.com")],
        )

        self.assertIn("# Focus Brief: agent tooling", brief)
        self.assertIn("I need a takehome demo.", brief)
        self.assertIn("SDK example shipped", brief)
        self.assertIn("Recommended Next Actions", brief)


if __name__ == "__main__":
    unittest.main()

