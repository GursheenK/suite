import io
import os
import sys
import uuid
import zipfile
from types import SimpleNamespace
from unittest.mock import patch

import frappe
from frappe.tests import UnitTestCase
from frappe.tests.test_api import make_request
from frappe.utils import get_test_client

from suite import content, drive, hooks
from suite.content import checker, convert
from suite.tests.utils import session_for
from suite.writer import agent
from suite.writer import content as writer_content
from suite.writer.content.tests.drive_callback_case import DriveCallbackCase, share_as_writer
from suite.writer.content.tests.support import OUTSIDER, READER, WRITER

COMMENT = 20
DRIVE = "/api/suite/drive"


class TestWriterAgent(DriveCallbackCase):
    def setUp(self):
        super().setUp()
        if not checker.usable_node(convert.NODE_MIN) or not writer_content.CONVERTER_BUILD.is_file():
            reason = f"needs Node and the built bundle at {writer_content.CONVERTER_BUILD}; run bench build"
            if os.environ.get("CI"):
                self.fail(reason)

            self.skipTest(reason)

        root = drive.ensure_personal_root(WRITER)
        self.folder = frappe.db.get_value("Drive Root", root, "node")

    def create(self, markdown: str, title: str | None = None) -> str:
        node = agent.create(self.folder, title or f"Agent {uuid.uuid4().hex[:8]}", markdown)["node"]
        self.addCleanup(self.delete_document, node)
        self.addCleanup(self.delete_log, node)
        return node

    def comment(self, node: str, text: str, user: str = WRITER) -> str:
        opened = self.drive_request(user, "POST", f"nodes/{node}/threads", {"anchor": "anchor", "text": text})
        return opened["name"]

    def drive_request(self, user: str, method: str, path: str, body: dict) -> dict:
        frappe.db.commit()
        sid = session_for(user)
        sent = {"method": method, "headers": {"Cookie": f"sid={sid}"}, "json": body}
        client = get_test_client(use_cookies=False)
        response = make_request(target=client.open, args=(f"{DRIVE}/{path}",), kwargs=sent)
        frappe.db.rollback()
        self.assertLess(response.status_code, 300, response.get_data(as_text=True))
        return response.get_json()["data"]

    def test_a_create_puts_a_document_in_the_folder_that_reads_back(self):
        title = f"Plan {uuid.uuid4().hex[:8]}"
        node = self.create("# Plan\n\nShip **today**.", title)

        row = drive.get_node(node)
        self.assertEqual(
            (row["parent_node"], row["title"], row["content_doctype"]),
            (self.folder, title, "Writer Document"),
        )
        self.assertEqual(agent.read(node), "# Plan\n\nShip **today**.")

    def test_a_replace_keeps_the_document_as_it_stood_first(self):
        node = self.create("First.")

        agent.replace(node, "Second.")

        kept = [row for row in drive.list_versions(node)["rows"] if row["kind"] == "milestone"]
        self.assertEqual([row["label"] for row in kept], ["Before a replace from Markdown"])
        self.assertEqual(agent.read(node), "Second.")

    def test_a_write_through_the_agent_is_stored_as_the_agents(self):
        node = self.create("First.")
        frappe.session.data.agent = frappe._dict(via="Flow", name="suite/Writer")
        self.addCleanup(frappe.session.data.pop, "agent", None)

        agent.append(node, "Second.")

        doc_id = content.find(writer_content.APP, node).id
        marks = frappe.db.sql(
            "SELECT `user`, `agent_via`, `agent_name` FROM `__writer_content_session` WHERE `doc_id` = %s",
            doc_id,
            as_dict=True,
        )
        self.assertIn({"user": WRITER, "agent_via": "Flow", "agent_name": "suite/Writer"}, marks)

    def test_each_call_refuses_what_its_user_may_not_do(self):
        node = self.create("First.")
        share_as_writer(node, READER, 10)
        trashed = self.create("Gone.")
        self.drive_request(WRITER, "PATCH", f"nodes/{trashed}", {"state": "Trashed"})
        calls = {
            "read": lambda target: agent.read(target),
            "append": lambda target: agent.append(target, "More."),
            "replace": lambda target: agent.replace(target, "Other."),
            "create": lambda target: agent.create(target, f"New {uuid.uuid4().hex[:8]}", "New."),
        }
        refused = [
            ("Guest", "read", node),
            ("Guest", "append", node),
            ("Guest", "create", self.folder),
            (OUTSIDER, "read", node),
            (OUTSIDER, "append", node),
            (OUTSIDER, "create", self.folder),
            (READER, "append", node),
            (READER, "replace", node),
            (WRITER, "read", trashed),
            (WRITER, "append", trashed),
        ]
        for user, call, target in refused:
            frappe.set_user(user)
            with (
                self.subTest(user=user, call=call, target=target),
                self.assertRaises((drive.DriveError, frappe.PermissionError)),
            ):
                calls[call](target)

        frappe.set_user(WRITER)
        self.assertEqual(agent.read(node), "First.")

    def test_find_answers_only_the_documents_its_user_can_read(self):
        title = f"Findable {uuid.uuid4().hex[:8]}"
        node = self.create("Here.", title)

        self.assertEqual([row["node"] for row in agent.find(title)], [node])
        frappe.set_user(OUTSIDER)
        self.assertEqual(agent.find(title), [])

    def test_find_reaches_a_document_behind_newer_files_that_match(self):
        title = f"Crowded {uuid.uuid4().hex[:8]}"
        node = self.create("Here.", title)
        for number in range(20):
            uploaded = drive.store_file(self.folder, f"{title} {number}.docx", word_file())
            self.addCleanup(self.delete_document, uploaded)

        self.assertEqual([row["node"] for row in agent.find(title)], [node])

    def test_a_comment_starts_a_run_only_when_it_asks_flow(self):
        node = self.create("First.")
        with (
            patch.object(agent, "flow_installed", return_value=True),
            patch.object(frappe, "enqueue") as enqueue,
        ):
            self.comment(node, "Looks good. Mail ops@flow.example about it")
            self.assertEqual(enqueue.call_count, 0)

            thread = self.comment(node, "@flow sum this up")

        enqueue.assert_called_once()
        self.assertEqual(enqueue.call_args.args, ("suite.writer.agent.start",))
        self.assertEqual(
            {key: enqueue.call_args.kwargs[key] for key in ("thread", "node", "ask")},
            {"thread": thread, "node": node, "ask": "@flow sum this up"},
        )

    def test_a_run_starts_as_the_one_who_commented(self):
        node = self.create("First.")
        share_as_writer(node, READER, COMMENT)
        started: list[tuple] = []
        flow = SimpleNamespace(
            refusal=lambda: None, run=lambda *args: started.append((frappe.session.user, args))
        )

        def run_now(method, **kwargs):
            kwargs.pop("enqueue_after_commit")
            frappe.get_attr(method)(**kwargs)

        with (
            patch.object(agent, "flow_installed", return_value=True),
            patch.object(frappe, "enqueue", side_effect=run_now),
            patch.dict(sys.modules, {"suite.writer.flow": flow}),
        ):
            thread = self.comment(node, "@Flow what is this about?", user=READER)

        self.assertEqual(started, [(READER, (thread, node, "@Flow what is this about?"))])

    def test_a_user_starts_at_most_twenty_comment_runs_an_hour(self):
        node = self.create("First.")
        thread = self.comment(node, "@flow sum this up")
        self.addCleanup(frappe.cache.delete_value, agent.runs_key(WRITER))
        started: list[str] = []
        flow = SimpleNamespace(refusal=lambda: None, run=lambda *args: started.append(args[0]))

        with patch.dict(sys.modules, {"suite.writer.flow": flow}):
            for _ask in range(21):
                agent.start(thread, node, "@flow sum this up")

        self.assertEqual(len(started), 20)
        self.assertEqual(
            self.replies(thread), [(WRITER, "Flow", "You asked Flow 20 times this hour. Ask again later.")]
        )

    def test_with_no_flow_a_flow_comment_is_only_a_comment(self):
        node = self.create("First.")
        with patch.object(frappe, "enqueue") as enqueue:
            self.comment(node, "@flow sum this up")

        self.assertEqual(enqueue.call_count, 0)
        [opened] = drive.comment_threads(node)
        self.assertEqual(len(opened["comments"]), 1)

    def test_flow_that_cant_run_says_so_once_in_the_thread(self):
        node = self.create("First.")
        thread = self.comment(node, "@flow sum this up")
        flow = SimpleNamespace(refusal=lambda: "Flow is not set up on this site.", run=None)

        with patch.dict(sys.modules, {"suite.writer.flow": flow}):
            agent.start(thread, node, "@flow sum this up")

        self.assertEqual(self.replies(thread), [(WRITER, "Flow", "Flow is not set up on this site.")])

    def test_the_runs_answer_lands_in_its_thread_as_the_agents_and_starts_nothing(self):
        node = self.create("First.")
        thread = self.comment(node, "@flow sum this up")
        run = frappe._dict(
            reference_doctype="Drive Comment Thread",
            reference_name=thread,
            status="Completed",
            output="Ask @flow.",
        )

        with (
            patch.object(agent, "flow_installed", return_value=True),
            patch.object(frappe, "enqueue") as enqueue,
        ):
            agent.on_run_end(run)

        self.assertEqual(self.replies(thread), [(WRITER, "Flow", "Ask @flow.")])
        self.assertEqual(enqueue.call_count, 0)

    def replies(self, thread: str) -> list[tuple]:
        rows = frappe.get_all(
            "Drive Comment",
            filters={"thread": thread},
            fields=["author", "agent_via", "content"],
            order_by="creation",
        )
        return [(row.author, row.agent_via, row.content) for row in rows[1:]]


def word_file() -> io.BytesIO:
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", "<w:document/>")

    stream.seek(0)
    return stream


class TestWithoutFlow(UnitTestCase):
    def test_every_document_hook_loads_when_frappe_has_no_flow(self):
        methods: list[str] = []
        for events in hooks.doc_events.values():
            for found in events.values():
                methods.extend(found)

        for method in methods:
            with patch.dict(sys.modules, {"frappe.flow": None}), self.subTest(method=method):
                sys.modules.pop("suite.writer.agent", None)
                self.assertTrue(callable(frappe.get_attr(method)))
