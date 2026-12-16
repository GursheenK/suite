"""A migrate syncs the modules on disk, and an install carries on when Writer's asks can't be set up."""

import unittest
from unittest.mock import patch

import frappe

from suite.composition.lifecycle import after_sync, before_migrate


class TestBeforeMigrate(unittest.TestCase):
    def tearDown(self):
        frappe.cache.delete_value("app_modules")
        frappe.setup_module_map()

    def test_a_module_missing_from_the_cached_map_is_mapped_from_disk(self):
        stale = {**frappe.local.app_modules, "suite": ["drive", "writer"]}
        frappe.cache.set_value("app_modules", stale)
        frappe.setup_module_map()

        before_migrate()

        self.assertIn("content", frappe.local.app_modules["suite"])
        self.assertEqual(frappe.local.module_app["content"], "suite")


class TestAfterSync(unittest.TestCase):
    def tearDown(self):
        frappe.db.rollback()

    def test_a_failed_ask_setup_is_logged_and_the_install_carries_on(self):
        with (
            patch("suite.writer.ask.allow_asks", side_effect=frappe.ValidationError),
            patch("frappe.log_error") as logged,
        ):
            after_sync()

        logged.assert_called_once_with(title="suite.composition.lifecycle: writer.allow_asks failed")
