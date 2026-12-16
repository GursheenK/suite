from itertools import product
from types import SimpleNamespace
from unittest.mock import patch

import frappe
from frappe.permissions import update_permission_property

from suite import drive
from suite.writer import ask
from suite.writer.content.tests.drive_callback_case import share_as_writer
from suite.writer.content.tests.support import OUTSIDER, READER, WRITER, CheckpointCase, call_route
from suite.writer.http import routes

DOC = "# Launch plan\n\n## Price\n\nThe org plan costs $50 a month.\n\n## Who pays\n\nThe org.\n"
FLOW = ("Flow Agent", "Flow Model", "Flow Session", "Flow Run")


class TestAsk(CheckpointCase):
    def setUp(self):
        super().setUp()
        if not frappe.db.table_exists("Flow Session"):
            self.skipTest("needs a Frappe that ships Flow")

        self.node = self.new_document()
        self.started: list[str] = []
        self.sent: list[str] = []
        self.stopped: list[str] = []
        flow = SimpleNamespace(start=self.start, follow=self.follow, stop=self.stopped.append)
        for patched in (
            patch.object(ask, "runtime", return_value=flow),
            patch.object(ask, "flow_side", return_value=flow),
            patch.object(ask, "markdown", return_value=DOC),
        ):
            patched.start()
            self.addCleanup(patched.stop)

    def follow(self, session: str, node: str, question: str) -> None:
        self.sent.append(question)

    def start(self, agent: str, node: str, question: str) -> str:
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

        share_as_writer(self.node, READER, drive.READ)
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


class TestAskAsThePerson(CheckpointCase):
    def setUp(self):
        super().setUp()
        if not frappe.db.table_exists("Flow Session"):
            self.skipTest("needs a Frappe that ships Flow")

        from suite.writer import flow

        self.node = self.new_document()
        for doctype in FLOW:
            self.addCleanup(frappe.clear_cache, doctype=doctype)

        self.addCleanup(frappe.db.rollback)
        self.daemon = self.fake_flow_server()
        frappe.set_user("Administrator")
        model = {"title": "Ask as the person", "model_id": "openai/gpt-4o-mini", "enabled": 1}
        self.model = frappe.get_doc({"doctype": "Flow Model", **model}).insert().name
        for agent in flow.agents():
            agent.sync()

        ask.allow_asks()
        frappe.set_user(WRITER)

    def fake_flow_server(self):
        from frappe.flow.daemon.client import DaemonClient
        from frappe.flow.tests.test_fake_daemon import FakeDaemon

        daemon = FakeDaemon()
        self.enterContext(patch.dict(frappe.local.conf, {"flow_server_secret": "site-token"}))
        self.enterContext(patch("frappe.flow.lib.model.resolve_provider_credentials", return_value={}))
        self.enterContext(patch("frappe.flow.is_enabled", return_value=True))
        self.enterContext(patch.object(DaemonClient, "for_site", return_value=daemon))
        return daemon

    def test_a_website_user_asks_follows_up_and_stops_through_suite_while_flow_refuses_them_their_chat(self):
        from frappe.api import v1
        from frappe.flow import api

        session = ask.ask(self.node, "What does it cost?")["session"]
        followed = ask.follow_up(session, "And who pays?")
        self.assertEqual((followed["status"], followed["question"]), ("working", "And who pays?"))
        ask.stop(session)
        self.assertIn(("abort", session), self.daemon.calls)
        runs = frappe.get_all("Flow Run", {"session": session}, pluck="owner")
        self.assertEqual(runs, [WRITER, WRITER])
        self.assertEqual(frappe.db.get_value("Flow Session", session, "owner"), WRITER)
        self.assertEqual(frappe.db.get_value("User", WRITER, "user_type"), "Website User")
        run = frappe.db.get_value("Flow Run", {"session": session})
        calls = {
            "create_session": ("Flow Session", lambda: api.create_session(ask.AGENT)),
            "run": ("Flow Session", lambda: api.run(session, "Anything else?")),
            "set_model": ("Flow Session", lambda: api.set_model(session, self.model)),
            "compact": ("Flow Session", lambda: api.compact(session)),
            "entries": ("Flow Session", lambda: api.entries(session)),
            "list sessions": ("Flow Session", lambda: v1.document_list("Flow Session")),
            "read session": ("Flow Session", lambda: v1.read_doc("Flow Session", session)),
            "list runs": ("Flow Run", lambda: v1.document_list("Flow Run")),
            "read run": ("Flow Run", lambda: v1.read_doc("Flow Run", run)),
        }
        refused: dict[str, str] = {}
        for name, (doctype, call) in calls.items():
            frappe.flags.error_message = None
            try:
                call()
            except frappe.PermissionError as error:
                said = f"{error} {frappe.flags.error_message}"
                refused[name] = doctype if doctype in said else said

        self.assertEqual(refused, {name: doctype for name, (doctype, _call) in calls.items()})

    def test_the_setup_adds_two_reads_beside_flow_s_own_rows_keeps_one_switched_off_and_without_them_asks_are_not_ready(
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

        frappe.set_user(WRITER)
        session = ask.ask(self.node, "What does it cost?")["session"]
        frappe.set_user("Administrator")
        frappe.db.delete("Custom DocPerm", {"role": "Suite User", "parent": "Flow Model"})
        frappe.clear_cache(doctype="Flow Model")
        frappe.set_user(WRITER)
        self.assertTrue(ask.ready())
        for refused in (
            lambda: ask.follow_up(session, "And who pays?"),
            lambda: ask.ask(self.node, "Who pays?"),
        ):
            with self.assertRaises(ask.FlowNotReady):
                refused()

        frappe.set_user("Administrator")
        update_permission_property("Flow Agent", "Suite User", 0, "read", 0)
        ask.allow_asks()
        frappe.clear_cache(doctype="Flow Agent")
        frappe.set_user(WRITER)
        self.assertFalse(ask.ready())
        sessions = frappe.db.count("Flow Session")
        with self.assertRaises(ask.FlowNotReady):
            ask.ask(self.node, "Who pays?")

        self.assertEqual(frappe.db.count("Flow Session"), sessions)

    def test_a_switched_off_model_refuses_new_asks_as_not_ready_yet_a_running_one_stops(self):
        session = ask.ask(self.node, "What does it cost?")["session"]
        frappe.set_user("Administrator")
        frappe.db.set_value("Flow Model", frappe.db.get_value("Flow Agent", ask.AGENT, "model"), "enabled", 0)
        frappe.set_user(WRITER)
        self.assertFalse(ask.ready())
        with self.assertRaises(ask.FlowNotReady):
            ask.ask(self.node, "Who pays?")

        ask.stop(session)
        self.assertIn(("abort", session), self.daemon.calls)

    def test_a_failing_flow_server_fails_the_ask_with_no_words_from_flow_in_the_answer(self):
        from frappe.flow.daemon.client import DaemonError

        self.enterContext(
            patch.object(self.daemon, "create_session", side_effect=DaemonError(500, "provider key missing"))
        )
        frappe.local.message_log.clear()
        frappe.msgprint("Suite's own note")
        with self.assertRaises(ask.FlowFailed):
            call_route(lambda node: routes.ask_start(node, "Who pays?"), self.node)

        self.assertEqual([said["message"] for said in frappe.local.message_log], ["Suite's own note"])

    def test_an_agent_given_a_role_the_person_lacks_is_hidden_from_them(self):
        from frappe.api import v1

        frappe.set_user("Administrator")
        made = {"title": "Not Suite's", "model": self.model, "instructions": "Help."}
        agent = frappe.get_doc({"doctype": "Flow Agent", **made})
        agent.append("roles", {"role": "Flow User"})
        agent.insert()
        frappe.set_user(WRITER)
        with self.assertRaises(frappe.PermissionError):
            v1.read_doc("Flow Agent", agent.name)

        agents = frappe.get_list("Flow Agent", pluck="name")
        self.assertIn(ask.AGENT, agents)
        self.assertNotIn(agent.name, agents)
