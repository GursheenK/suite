import io
import json
from itertools import product
from types import SimpleNamespace
from unittest.mock import patch

import frappe

from suite import drive
from suite.drive._core.access import grant
from suite.drive._core.nodes import update
from suite.drive._core.principals import Principals
from suite.writer import ask, catch_up, presentation, summary
from suite.writer import drive as writer_drive
from suite.writer.content.tests.support import OUTSIDER, READER, WRITER, CheckpointCase, call_route
from suite.writer.http import routes

DOC = "# Launch plan\n\n## Price\n\nThe org plan costs $50 a month.\n\n## Who pays\n\nThe org.\n"
FLOW = ("Flow Agent", "Flow Model", "Flow Session", "Flow Run")
SECTIONS = "## Price\n\nThe org plan costs $50 a month.\n\n### Tax\n\nNone.\n\n## Who pays\n\nThe org.\n"


class TestAsk(CheckpointCase):
    def setUp(self):
        super().setUp()
        if not frappe.db.table_exists("Flow Session"):
            self.skipTest("needs a Frappe that ships Flow")

        self.node = self.new_document()
        self.started: list[str] = []
        self.sent: list[str] = []
        self.stopped: list[str] = []
        flow = SimpleNamespace(start=self.start, stop=self.stopped.append)
        for patched in (
            patch.object(ask, "runtime", return_value=flow),
            patch.object(ask, "markdown", return_value=DOC),
        ):
            patched.start()
            self.addCleanup(patched.stop)

    def start(self, agent: str, node: str, question: str, session: str | None = None) -> str:
        if session:
            self.sent.append(question)
            return session

        session = frappe.generate_hash(length=10)
        now = frappe.utils.now()
        stamps = {"owner": frappe.session.user, "creation": now, "modified": now}
        frappe.get_doc(
            {"doctype": "Flow Session", "name": session, "agent": agent, "title": question, **stamps}
        ).db_insert()
        frappe.get_doc(
            {
                "doctype": "Flow Run",
                "name": frappe.generate_hash(length=10),
                "session": session,
                "status": "Running",
                "input": question,
                "reference_doctype": ask.NODE,
                "reference_name": node,
                **stamps,
            }
        ).db_insert()
        self.addCleanup(frappe.db.delete, "Flow Run", {"session": session})
        self.addCleanup(frappe.db.delete, "Flow Session", session)
        self.started.append(question)
        return session

    def test_only_the_owner_sees_the_answer_with_real_headings(self):
        asked = ask.ask(self.node, "  What does the org plan cost?  ")
        self.assertEqual(
            (asked["status"], asked["question"], asked["answer"]),
            ("working", "What does the org plan cost?", None),
        )

        shown = ask.show(asked["session"], "$50 a month.", ["price", "Pricing", "Price"])
        self.assertEqual(shown["places"], ["Price"])
        frappe.db.set_value("Flow Run", {"session": asked["session"]}, "status", "Completed")
        answered = ask.state(asked["session"])
        self.assertEqual(
            (answered["status"], answered["answer"], answered["places"]),
            ("answered", "$50 a month.", ["Price"]),
        )

        grant(self.node, READER, drive.READ, Principals(WRITER, (WRITER, "$GENERAL"), ("$PUBLIC",)))
        refusals = (ask.state, ask.stop, lambda session: ask.follow_up(session, "And?"))
        for person, refused in product((OUTSIDER, READER), refusals):
            frappe.set_user(person)
            with self.subTest(person=person, refused=refused), self.assertRaises(drive.DriveNotFound):
                refused(asked["session"])

        self.assertEqual((self.sent, self.stopped), ([], []))

    def test_an_unreadable_doc_starts_nothing_and_the_31st_ask_in_a_minute_waits(self):
        frappe.set_user(OUTSIDER)
        with self.assertRaises(drive.DriveNotFound):
            ask.ask(self.node, "What does it cost?")

        self.assertEqual(self.started, [])

        frappe.set_user(WRITER)
        frappe.cache.delete_keys("rl:suite.writer")
        self.addCleanup(frappe.cache.delete_keys, "rl:suite.writer")
        for count in range(30):
            call_route(lambda node, count=count: routes.ask_start(node, f"Question {count}"), self.node)

        with self.assertRaises(frappe.RateLimitExceededError):
            call_route(lambda node: routes.ask_start(node, "One more"), self.node)

        self.assertEqual(len(self.started), 30)

    def test_a_failed_run_says_when_it_used_every_loop(self):
        asked = ask.ask(self.node, "What does it cost?")
        ended: list[str] = []
        for error in ("The run failed.", "The agent hit its iteration limit."):
            run = {"status": "Failed", "error": error}
            frappe.db.set_value("Flow Run", {"session": asked["session"]}, run)
            ended.append(ask.state(asked["session"])["status"])

        self.assertEqual(ended, ["failed", "capped"])

    def test_a_summary_lines_each_thread_flow_read_by_name_the_askers_first_and_shows_seven(self):
        threads: list[dict] = []
        for number in range(1, 10):
            said = {"author": "Ana", "text": f"Point {number}", "mentions": []}
            threads.append({"name": f"t{number}", "comments": [said]})

        threads[8]["comments"].append({"author": "Ben", "text": "Over to you", "mentions": [WRITER]})
        with patch.object(drive, "open_threads", return_value=threads):
            asked = summary.sum_up(self.node)
            summary.comments(asked["session"])

        with patch.object(drive, "open_threads", return_value=threads[1:]):
            summary.show(asked["session"], ["9: Ben needs you", "2) Ana wants a date", "12: Not a thread"])

        finished = {"status": "Completed", "output": "I summed up nine threads."}
        frappe.db.set_value("Flow Run", {"session": asked["session"]}, finished)
        summed = ask.state(asked["session"])
        self.assertEqual(
            [(line["thread"], line["line"], line["waiting"]) for line in summed["threads"]],
            [
                ("t9", "Ben needs you", True),
                ("t2", "Ana wants a date", False),
                ("t3", "Point 3", False),
                ("t4", "Point 4", False),
                ("t5", "Point 5", False),
                ("t6", "Point 6", False),
                ("t7", "Point 7", False),
            ],
        )
        self.assertEqual((summed["more"], summed["answer"]), (1, None))

    def test_a_catch_up_links_lines_to_headings_shows_five_and_sums_up_a_visit_over_90_days_old(self):
        long_ago = frappe.utils.add_days(frappe.utils.now_datetime(), -91)
        seen = {"since": long_ago, "first": False, "before": 3, "editors": ["Ana"], "comments": 2}
        written = [
            "price: up to $60",
            "Nowhere: a new line",
            " ",
            "Who pays: the team",
            "Four",
            "Five",
            "Six",
        ]
        with patch.object(drive, "since_last_visit", return_value=seen):
            asked = catch_up.catch_up(self.node)
            catch_up.show(asked["session"], written)

        caught = ask.state(asked["session"])["catch_up"]
        self.assertEqual(
            caught["lines"],
            [
                {"place": "Price", "line": "up to $60"},
                {"place": None, "line": "Nowhere: a new line"},
                {"place": "Who pays", "line": "the team"},
                {"place": None, "line": "Four"},
                {"place": None, "line": "Five"},
            ],
        )
        self.assertEqual((caught["mode"], caught["editors"], caught["comments"]), ("stale", ["Ana"], 2))

    def test_a_catch_up_lists_changed_words_under_their_heading_but_not_formatting(self):
        before = "# Plan\n\nWe ship in **March**.\n\n## Price\n\nTen dollars."
        after = "# Plan\n\nWe ship in *March*.\n\n## Price\n\nTwenty dollars."
        self.assertEqual(
            catch_up.changed(before, after),
            'Under "Price":\n- Removed: Ten dollars.\n+ Added: Twenty dollars.',
        )

    def test_a_catch_up_reads_a_kept_version_in_each_format_and_refuses_one_too_large(self):
        envelope = {
            "schema": "writer-document/1",
            "content": "AAA=",
            "html": "<p>Ten dollars.</p>",
            "collab": 1,
        }
        kept = [json.dumps(envelope).encode(), b"<p>Old words.</p>", b"<p>Too long to hold.</p>"]
        with patch.object(drive, "read_version", side_effect=[io.BytesIO(raw) for raw in kept]):
            read = [catch_up.version_markdown(self.node, seq).strip() for seq in (1, 2)]
            with (
                patch.object(writer_drive, "MAX_VERSION_BYTES", 10),
                self.assertRaises(writer_drive.VersionTooLarge),
            ):
                catch_up.version_markdown(self.node, 3)

        self.assertEqual(read, ["Ten dollars.", "Old words."])

    def test_a_presentation_has_a_slide_for_each_heading_to_the_first_level_used_twice(self):
        docs = {
            "# Pricing\n\n## Price\n\n## Who pays\n\n## When": ["Price", "Who pays", "When"],
            "## Draft\n\n# Pricing\n\n## Price\n\n## Who pays": ["Draft", "Pricing", "Price", "Who pays"],
            "# Pricing\n\n## Overview\n\n### Goals\n\n### Plan": ["Overview", "Goals", "Plan"],
            "## Price\n\n## Who pays\n\n# Appendix": ["Price", "Who pays", "Appendix"],
        }
        self.assertEqual({text: presentation.top_headings(text) for text in docs}, docs)

    def test_a_presentation_is_made_once_a_session_kept_per_person_and_offered_while_it_is_still_there(self):
        made: list[tuple] = []
        notified: list[tuple] = []

        def create_outline(parent: str, name: str, title: str, sections: list) -> str:
            made.append((name, title, sections))
            return self.new_document()

        self.addCleanup(frappe.db.delete, ask.MADE, {"document": self.node})
        with (
            patch.object(ask, "markdown", return_value=SECTIONS),
            patch.object(presentation.slides, "create_outline", side_effect=create_outline),
            patch.object(
                drive, "notify_user", side_effect=lambda user, subject, node: notified.append((user, node))
            ),
        ):
            watched = presentation.make(self.node)["session"]
            self.assertIn("1. Price\n2. Who pays\n", presentation.sections(watched))
            points = [[" Fifty a month ", "", "One", "Two", "Three", "Four", "Five"], ["The org"]]
            presentation.show(watched, points)
            frappe.cache.delete_value(ask.answer_key(watched))
            presentation.show(watched, points)

            left = presentation.make(self.node)["session"]
            presentation.sections(left)
            frappe.cache.delete_value(ask.watched_key(left))
            with patch.object(ask, "markdown", return_value="## Intro\n\nHi.\n\n" + SECTIONS):
                presentation.show(left, [["Again"]])

        title = drive.get_node(self.node)["title"]
        self.assertEqual(
            made,
            [
                (
                    f"{title} presentation",
                    title,
                    [("Price", ["Fifty a month", "One", "Two", "Three", "Four"]), ("Who pays", ["The org"])],
                ),
                (f"{title} presentation", title, [("Price", ["Again"]), ("Who pays", [])]),
            ],
        )
        self.assertEqual(presentation.named("L" * 140), "L" * 127 + " presentation")
        first, second = (ask.state(session)["presentation"]["node"] for session in (watched, left))
        self.assertEqual(notified, [(WRITER, second)])
        self.assertEqual(presentation.earlier(self.node)["node"], second)

        update(Principals(WRITER, (WRITER, "$GENERAL"), ("$PUBLIC",)), second, state="Trashed")
        self.assertEqual(presentation.earlier(self.node)["node"], first)

        grant(self.node, READER, drive.READ, Principals(WRITER, (WRITER, "$GENERAL"), ("$PUBLIC",)))
        frappe.set_user(READER)
        self.assertIsNone(presentation.earlier(self.node))


class TestAskAsThePerson(CheckpointCase):
    def setUp(self):
        super().setUp()
        if not frappe.db.table_exists("Flow Session"):
            self.skipTest("needs a Frappe that ships Flow")

        from frappe.flow.daemon.client import DaemonClient
        from frappe.flow.tests.test_fake_daemon import FakeDaemon

        from suite.writer import flow

        self.node = self.new_document()
        for doctype in FLOW:
            self.addCleanup(frappe.clear_cache, doctype=doctype)

        self.addCleanup(frappe.db.rollback)
        for patched in (
            patch.dict(frappe.local.conf, {"flow_server_secret": "site-token"}),
            patch("frappe.flow.lib.model.resolve_provider_credentials", return_value={}),
            patch.object(DaemonClient, "for_site", return_value=FakeDaemon()),
            patch.object(ask, "ready", return_value=True),
        ):
            patched.start()
            self.addCleanup(patched.stop)

        frappe.set_user("Administrator")
        model = {"title": "Ask as the person", "model_id": "openai/gpt-4o-mini", "enabled": 1}
        self.model = frappe.get_doc({"doctype": "Flow Model", **model}).insert().name
        for agent in flow.agents():
            agent.sync()

        ask.allow_asks()
        frappe.set_user(WRITER)

    def test_a_website_user_asks_and_follows_up_through_suite_while_flow_refuses_them_their_chat(self):
        from frappe.flow import api

        session = ask.ask(self.node, "What does it cost?")["session"]
        followed = ask.follow_up(session, "And who pays?")
        self.assertEqual((followed["status"], followed["question"]), ("working", "And who pays?"))
        self.assertEqual(frappe.get_all("Flow Run", {"session": session}, pluck="owner"), [WRITER, WRITER])
        self.assertEqual(frappe.db.get_value("Flow Session", session, "owner"), WRITER)
        self.assertEqual(frappe.db.get_value("User", WRITER, "user_type"), "Website User")
        calls = {
            "create_session": lambda: api.create_session(ask.AGENT),
            "run": lambda: api.run(session, "Anything else?"),
            "set_model": lambda: api.set_model(session, self.model),
            "entries": lambda: api.entries(session),
        }
        refused: list[str] = []
        for name, call in calls.items():
            try:
                call()
            except frappe.PermissionError:
                refused.append(name)

        self.assertEqual(refused, list(calls))

    def test_the_setup_run_twice_adds_two_reads_beside_flow_s_own_rows_and_without_them_a_start_is_refused(
        self,
    ):
        frappe.set_user("Administrator")
        frappe.db.delete("Custom DocPerm", {"parent": ("in", FLOW)})
        for doctype in FLOW:
            frappe.clear_cache(doctype=doctype)

        ask.allow_asks()
        ask.allow_asks()
        rows = frappe.get_all(
            "Custom DocPerm",
            filters={"parent": ("in", FLOW), "permlevel": 0},
            fields=["parent", "role", "if_owner", "read", "write"],
            order_by="parent, role",
            as_list=True,
        )
        self.assertEqual(
            [tuple(row) for row in rows],
            [
                ("Flow Agent", "Flow User", 0, 1, 0),
                ("Flow Agent", "Suite User", 0, 1, 0),
                ("Flow Agent", "System Manager", 0, 1, 1),
                ("Flow Model", "Flow User", 0, 1, 0),
                ("Flow Model", "Suite User", 0, 1, 0),
                ("Flow Model", "System Manager", 0, 1, 1),
            ],
        )

        frappe.db.delete("Custom DocPerm", {"role": "Suite User", "parent": ("in", FLOW)})
        for doctype in FLOW:
            frappe.clear_cache(doctype=doctype)

        frappe.set_user(WRITER)
        with self.assertRaises(frappe.PermissionError):
            ask.ask(self.node, "What does it cost?")

        self.assertFalse(frappe.db.exists("Flow Session", {"owner": WRITER, "title": "What does it cost?"}))
