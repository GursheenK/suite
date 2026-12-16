"""Ask Flow about the open Writer document, as the person asking, and answer the state the page polls."""

import importlib
import importlib.util
import re
from types import ModuleType
from typing import Literal, TypedDict

import frappe
from frappe import _
from frappe.permissions import add_permission

from suite import drive
from suite.writer.content import EDITOR
from suite.writer.drive import markdown_export

AGENT = "suite/Ask this doc"
NODE = "Drive Node"
DAY = 24 * 60 * 60
QUESTION_MAX = 2000
HEADING = re.compile(r"^(#{1,6})[ \t]+(.+?)[ \t#]*$", re.MULTILINE)
STATUS: dict[str, Literal["working", "answered"]] = {"Running": "working", "Completed": "answered"}
ROLE = "Suite User"
FLOW_READS = ("Flow Agent", "Flow Model")


class FlowNotReady(frappe.ValidationError):
    """Flow isn't set up on this site, or its server is down."""

    http_status_code = 503


class FlowFailed(Exception):
    """Flow failed an ask in a way the person can't act on, so the page says so without Flow's words."""

    http_status_code = 500


class AskState(TypedDict):
    session: str
    status: Literal["working", "answered", "failed", "capped"]
    question: str
    answer: str | None
    places: list[str]


def allow_asks() -> None:
    """Let Suite User read Flow's agents and models to ask as themselves, once Frappe ships Flow, leaving a read an admin took away."""
    if not frappe.db.exists("DocType", "Flow Agent"):
        return

    for doctype in FLOW_READS:
        if not frappe.db.exists(
            "Custom DocPerm", {"parent": doctype, "role": ROLE, "permlevel": 0, "if_owner": 0}
        ):
            add_permission(doctype, ROLE)


def ready() -> bool:
    """Answer whether the person can ask here: Frappe ships Flow, Flow has a model, and the agent and its model are on for them."""
    if importlib.util.find_spec("frappe.flow") is None:
        return False

    from frappe.flow import is_enabled

    agent = frappe.db.get_value("Flow Agent", AGENT, ["enabled", "model"], as_dict=True)
    return (
        is_enabled()
        and bool(agent and agent.enabled and frappe.db.get_value("Flow Model", agent.model, "enabled"))
        and frappe.has_permission("Flow Agent", "read", AGENT)
    )


def ask(node: str, question: str) -> AskState:
    """Start Flow on `question` about the document `node`, which the person must be able to read."""
    question = asked(question)
    readable(node)
    flow = runtime()
    return state(flow.start(AGENT, node, question))


def follow_up(session: str, question: str) -> AskState:
    """Ask `question` in the person's own session, about the same document."""
    question = asked(question)
    node = owned(session)
    flow = runtime()
    frappe.cache.delete_value(answer_key(session))
    flow.follow(session, node, question)
    return state(session)


def stop(session: str) -> AskState:
    """Stop Flow answering in the person's own session, and answer where it stands."""
    owned(session)
    flow_side().stop(session)
    return state(session)


def state(session: str) -> AskState:
    """Answer the latest question in the person's own session, and its answer once the run ends."""
    owned(session)
    run = latest_run(session)
    shown = frappe.cache.get_value(answer_key(session)) or {}
    answer = shown.get("answer")
    if "answer" not in shown and run.status == "answered":
        answer = run.output

    return {
        "session": session,
        "status": run.status,
        "question": run.input,
        "answer": answer,
        "places": shown.get("places", []),
    }


def latest_run(session: str) -> frappe._dict:
    """Answer the latest run of a session, its status as the card reads it."""
    from frappe.flow.lib.session import ERRORS

    (run,) = frappe.get_all(
        "Flow Run",
        filters={"session": session},
        fields=["status", "input", "output", "error"],
        order_by="creation desc",
        limit=1,
    )
    run.status = STATUS.get(run.status, "failed")
    if run.status == "failed" and run.error == ERRORS["max_turns"]:
        run.status = "capped"

    return run


def read(session: str) -> str:
    """Answer the document a session asks about, as Markdown, as its owner reads it."""
    return markdown(owned(session))


def show(session: str, answer: str, places: list[str]) -> dict:
    """Keep a session's answer for its page, with only the places that are headings of its document."""
    found = headings(read(session))
    wanted = (place.strip().casefold() for place in places)
    kept = list(dict.fromkeys(found[key] for key in wanted if key in found))
    frappe.cache.set_value(answer_key(session), {"answer": answer, "places": kept}, expires_in_sec=DAY)
    return {"shown": True, "places": kept}


def headings(text: str) -> dict[str, str]:
    """Answer a Markdown text's headings, keyed the way a written one is matched."""
    return {found.casefold(): found for _marks, found in HEADING.findall(text)}


def asked(question: str) -> str:
    """Answer the question trimmed, refusing an empty or overlong one."""
    question = question.strip()
    if not question or len(question) > QUESTION_MAX:
        raise frappe.ValidationError(_("Ask a question of up to {0} characters").format(QUESTION_MAX))

    return question


def readable(node: str) -> None:
    """Refuse a node that isn't a Writer document the person can read."""
    if drive.check(node, drive.READ) != EDITOR.doctype:
        raise drive.DriveNotFound(_("That document was not found"))


def owned(session: str) -> str:
    """Answer the document the person's own ask session is about; anyone else's is not found."""
    found = importlib.util.find_spec("frappe.flow") and frappe.db.get_value(
        "Flow Session", session, ["owner", "agent"], as_dict=True
    )
    node = found and frappe.db.get_value(
        "Flow Run", {"session": session, "reference_doctype": NODE}, "reference_name"
    )
    if not node or found.owner != frappe.session.user or found.agent != AGENT:
        raise drive.DriveNotFound(_("That question was not found"))

    readable(node)
    return node


def markdown(node: str) -> str:
    """Answer one Writer document the person can read, as Markdown."""
    stream, _mime = markdown_export(drive.get_node(node)["content_docname"])
    return stream.getvalue().decode("utf-8")


def runtime() -> ModuleType:
    """Answer the Flow side of Suite's asks, refusing when asking isn't ready."""
    if not ready():
        raise FlowNotReady(_("Flow is not set up on this site"))

    return flow_side()


def flow_side() -> ModuleType:
    """Answer the Flow side of Suite's asks, for a call that needs only Flow installed."""
    return importlib.import_module("suite.writer.flow")


def answer_key(session: str) -> str:
    """Name the cache key that keeps a session's latest answer."""
    return f"suite:writer:ask-answer:{session}"
