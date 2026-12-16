from pathlib import Path
import tempfile
import unittest

from build import publish, summarize, read_rows


class MetricsTest(unittest.TestCase):
    def test_separate_years_and_missing(self):
        d = summarize([
            ('浙江', 2025, '甲', 'A', 10, 0),
            ('浙江', 2026, '甲', 'A', 5, 8),
            ('浙江', 2026, '甲', 'B', None, 0),
            ('江苏', 2026, '甲', 'A', 1, None)
        ])
        self.assertEqual(d['浙江']['years'], [0,0,0,1])
        self.assertEqual(d['浙江']['universities'], [['甲',2,5,1]])
        self.assertEqual(d['浙江']['unknown'], 1)
        self.assertEqual(d['江苏']['missing'], 1)

    def test_threshold_and_safe_html(self):
        d = summarize([('甲', 2026, '</script><img>', 'B', 1, n) for n in range(5)])
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(publish(d, Path(folder)), 1)
            self.assertNotIn('</script><img>', (Path(folder)/'index.html').read_text('utf-8'))

    def test_invalid_archive(self):
        with self.assertRaises(ValueError):
            list(read_rows(Path(__file__)))


if __name__ == '__main__':
    unittest.main()
