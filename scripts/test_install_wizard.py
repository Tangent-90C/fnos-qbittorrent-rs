#!/usr/bin/env python3
"""Regression tests for the fnOS install wizard download-path UX."""

import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
DEFAULT_PATH = "/vol1/@appshare/qbittorrent/downloads/"


class InstallWizardTests(unittest.TestCase):
    def setUp(self):
        self.wizard = json.loads((ROOT / "wizard" / "install").read_text(encoding="utf-8"))

    def test_wizard_does_not_collect_raw_path(self):
        fields = [
            item.get("field")
            for step in self.wizard
            for item in step.get("items", [])
            if item.get("type") != "tips"
        ]
        self.assertNotIn("wizard_save_path", fields)
        self.assertFalse(any(field and "path" in field.lower() for field in fields))

    def test_default_path_remains_in_install_scripts(self):
        for name in ("cmd/install_init", "cmd/install_callback"):
            text = (ROOT / name).read_text(encoding="utf-8")
            self.assertIn(DEFAULT_PATH, text)
            self.assertIn("wizard_save_path:-", text)

    def test_runtime_uses_fnos_directory_picker(self):
        inject = (ROOT / "app" / "ui" / "gateway" / "inject.js").read_text(encoding="utf-8")
        self.assertIn("pickUserFile", inject)
        self.assertIn("directory:true", inject)
        self.assertIn("/api/set-save-path", inject)


if __name__ == "__main__":
    unittest.main()
