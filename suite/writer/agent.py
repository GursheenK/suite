"""Writer for an agent: find, read and write documents as Markdown, and answer a comment that asks @flow.

Nothing here imports Flow. Each call acts as the signed-in user, with that user's Drive roles, so an agent
can do no more than its user can. `suite.writer.flow` wraps these calls as Flow tools.
"""

import importlib
import importlib.util
import re

import frappe
from frappe import _
from frappe.model.document import Document

from suite import drive
from suite.writer.content import EDITOR, markdown
from suite.writer.drive import markdown_export

ASKS_FLOW = re.compile(r"(?<![\w.@])@flow\b", re.IGNORECASE)
THREAD = "Drive Comment Thread"
AGENT = drive.Agent("Flow", "suite/Writer")
RUNS_AN_HOUR = 20
HOUR = 60 * 60
FOUND = 20
SEARCHED = 200
FAILED = {
    "Denied": "Flow stopped before it finished.",
    "Failed": "Flow could not finish this. Try again later.",
}


def flow_installed() -> bool:
    """Answer whether this site's Frappe ships Flow."""
    return importlib.util.find_spec("frappe.flow") is not None


def find(title: str) -> list[dict]:
    """Answer up to 20 Writer documents the user can read whose title holds `title`, latest change first."""
    found: list[dict] = []
    for row in drive.search(title, types=("document",), limit=SEARCHED):
        if row["content_doctype"] == EDITOR.doctype:
            found.append({"node": row["name"], "title": row["title"], "url": drive.node_url(row["name"])})

    return found[:FOUND]


def read(node: str) -> str:
    """Answer one Writer document the user can read, as Markdown."""
    signed_in()
    row = drive.get_node(node)
    if row["content_doctype"] != EDITOR.doctype:
        raise drive.DriveNotFound(_("That document was not found"))

    if row["state"] != "Active":
        raise drive.DriveForbidden(_("That document is in the trash"))

    stream, _mime = markdown_export(row["content_docname"])
    return stream.getvalue().decode("utf-8")


def create(folder: str, title: str, body: str) -> dict:
    """Create a Writer document in `folder` with `body` as its Markdown."""
    signed_in()
    node, rev = markdown.create(folder, title, body)
    return written(node, rev)


def append(node: str, body: str) -> dict:
    """Add `body` as Markdown to the end of a Writer document."""
    signed_in()
    return written(node, markdown.write(node, body, "append"))


def replace(node: str, body: str) -> dict:
    """Replace a Writer document's body with `body` as Markdown, keeping a version of it first."""
    signed_in()
    return written(node, markdown.write(node, body, "replace"))


def on_comment(doc: Document, method: str | None = None) -> None:
    """Start Flow, as the commenter and in the background, when a comment on a Writer document asks @flow."""
    if doc.agent_via or not ASKS_FLOW.search(doc.content or ""):
        return

    if frappe.session.user in {"Guest", None} or doc.author != frappe.session.user:
        return

    try:
        if drive.check(doc.node, drive.COMMENT) != EDITOR.doctype:
            return
    except drive.DriveError:
        return

    if not flow_installed():
        return

    frappe.enqueue(
        "suite.writer.agent.start",
        thread=doc.thread,
        node=doc.node,
        ask=doc.content,
        enqueue_after_commit=True,
    )


def start(thread: str, node: str, ask: str) -> None:
    """Run Flow on one comment, or say in its thread why Flow can't."""
    flow = importlib.import_module("suite.writer.flow")
    refused = flow.refusal() or used_up()
    if refused:
        reply(thread, refused)
        return

    flow.run(thread, node, ask)


def on_run_end(run: Document) -> None:
    """Answer a comment's run in its thread, as the agent's."""
    if run.reference_doctype != THREAD:
        return

    text = FAILED.get(run.status, FAILED["Failed"])
    if run.status == "Completed" and run.output:
        text = run.output

    reply(run.reference_name, text)


def used_up() -> str | None:
    """Take one of the user's comment runs this hour, before Flow starts, or say they have had them all."""
    key = frappe.cache.make_key(runs_key(frappe.session.user))
    taken = frappe.cache.incr(key)
    if frappe.cache.ttl(key) < 0:
        frappe.cache.expire(key, HOUR)

    if taken <= RUNS_AN_HOUR:
        return None

    return f"You asked Flow {RUNS_AN_HOUR} times this hour. Ask again later."


def runs_key(user: str) -> str:
    """Name the cache key that counts a user's comment runs this hour."""
    return f"suite:writer:flow-runs:{user}"


def reply(thread: str, text: str) -> None:
    """Reply in a comment's thread as the user working through Flow."""
    drive.agent_reply(thread, text, AGENT)


def signed_in() -> None:
    """Refuse a guest."""
    if frappe.session.user == "Guest":
        raise drive.DriveForbidden(_("Sign in to use Writer documents"))


def written(node: str, rev: int) -> dict:
    """Answer a written document as its node, title and revision."""
    return {"node": node, "title": drive.node_title(node), "rev": rev}
