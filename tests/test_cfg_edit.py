"""Run with: python3 -m unittest discover -s tests -v"""
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import cfg_edit


class ConfigPathTests(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name).resolve()
        self.cfgs = self.root / 'configs'
        self.cfgs.mkdir()
        self.real = self.root / 'real.json5'
        self.real.write_text('{plot: {plots: [{label: ["N"]}]}} // end\n', encoding='utf-8')

    def test_save_through_a_symlink_keeps_the_link(self):
        link = self.cfgs / 'x.json5'
        link.symlink_to('../real.json5')
        self.assertEqual(cfg_edit.cfg_path(self.cfgs, 'x.json5'), str(self.real))
        cfg_edit.update_cfg(self.cfgs, 'x.json5', [{'path': ['plot', 'plots', 0, 'label'], 'val': ['N', 'a']}])
        self.assertTrue(link.is_symlink())
        self.assertEqual(self.real.read_text(encoding='utf-8'), '{plot: {plots: [{label: ["N", "a"]}]}} // end\n')
        self.assertTrue((self.root / 'real.json5.bak').is_file())

    def test_a_name_with_a_path_is_refused(self):
        (self.cfgs / 'broken.json5').symlink_to('../missing.json5')
        for name in ('../real.json5', str(self.real), 'sub/../x.json5', 'broken.json5', '', None):
            with self.subTest(name=name), self.assertRaises(ValueError):
                cfg_edit.cfg_path(self.cfgs, name)


if __name__ == '__main__':
    unittest.main()
