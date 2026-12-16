"""Ask Flow about the open Writer document, as the person asking, and answer the state the page polls.

Each Suite agent on Flow, Ask, Sum up the comments, Catch me up and Make a presentation, starts, stops and
answers its state here.

People stay Website Users. Suite User reads Flow's agents and models and their own sessions and runs,
but can't start a session through Flow: Suite checks the document and starts it as them, and Flow runs
the tools as the session's owner. Its state is answered here, to its owner only. Someone else's session,
or one on a document the person can no longer read, is not found.
"""

import importlib
import importlib.util
import re
from types import ModuleType
from typing import Literal, TypedDict

import frappe
from frappe import _
from frappe.permissions import add_permission, update_permission_property

from suite import drive
from suite.writer.content import EDITOR
from suite.writer.drive import markdown_export

AGENT = "suite/Ask this doc"
SUM_UP = "suite/Sum up the comments"
CATCH_UP = "suite/Catch me up"
PRESENT = "suite/Make a presentation"
AGENTS = (AGENT, SUM_UP, CATCH_UP, PRESENT)
KINDS = {AGENT: "ask", SUM_UP: "summary", CATCH_UP: "catch_up", PRESENT: "presentation"}
MADE = "Writer Presentation"
NODE = "Drive Node"
DAY = 24 * 60 * 60
WATCHED = 5
QUESTION_MAX = 2000
HEADING = re.compile(r"^(#{1,6})[ \t]+(.+?)[ \t#]*$", re.MULTILINE)
STATUS: dict[str, Literal["working", "answered"]] = {"Running": "working", "Completed": "answered"}
ROLE = "Suite User"
FLOW_RIGHTS = {
    "Flow Agent": (),
    "Flow Model": (),
    "Flow Session": ("write", "if_owner"),
    "Flow Run": ("if_owner",),
}


class FlowNotReady(frappe.ValidationError):
    """Flow isn't set up on this site, or its server is down."""

    http_status_code = 503


class SummedThread(TypedDict):
    thread: str
    line: str
    waiting: bool


class CaughtUpLine(TypedDict):
    place: str | None
    line: str


class CaughtUp(TypedDict):
    since: str | None
    mode: Literal["changes", "first", "unrecorded", "stale"]
    editors: list[str]
    comments: int
    lines: list[CaughtUpLine]


class Presenting(TypedDict):
    step: Literal["writing", "making", "ready"]
    node: str | None


class AskState(TypedDict):
    session: str
    kind: Literal["ask", "summary", "catch_up", "presentation"]
    status: Literal["working", "answered", "failed", "capped"]
    question: str
    answer: str | None
    places: list[str]
    threads: list[SummedThread]
    more: int
    catch_up: CaughtUp | None
    presentation: Presenting | None


def allow_asks() -> None:
    """Give Suite User the Flow rows to ask as themselves, once Frappe ships Flow."""
    if not frappe.db.exists("DocType", "Flow Session"):
        return

    for doctype, rights in FLOW_RIGHTS.items():
        if not frappe.db.exists("Custom DocPerm", {"parent": doctype, "role": ROLE, "permlevel": 0}):
            add_permission(doctype, ROLE)

        for right in rights:
            update_permission_property(doctype, ROLE, 0, right, 1)


def ready(agent: str = AGENT) -> bool:
    """Answer whether `agent` can run here: Frappe ships Flow, Flow has a model, and the agent is on."""
    if importlib.util.find_spec("frappe.flow") is None:
        return False

    from frappe.flow import is_enabled

    return is_enabled() and bool(frappe.db.get_value("Flow Agent", agent, "enabled"))


def ask(node: str, question: str) -> AskState:
    """Start Flow on `question` about the document `node`, which the person must be able to read."""
    question = asked(question)
    readable(node)
    flow = runtime()
    return state(flow.start(AGENT, node, question))


def follow_up(session: str, question: str) -> AskState:
    """Ask `question` in the person's own session, about the same document."""
    question = asked(question)
    node = owned(session, (AGENT,))
    flow = runtime()
    frappe.cache.delete_value(answer_key(session))
    flow.start(AGENT, node, question, session)
    return state(session)


def stop(session: str) -> AskState:
    """Stop Flow answering in the person's own session, and answer where it stands."""
    owned(session)
    runtime().stop(session)
    return state(session)


def state(session: str) -> AskState:
    """Answer the latest question in the person's own session, and its answer once the run ends."""
    agent = owned_session(session).agent
    frappe.cache.set_value(watched_key(session), True, expires_in_sec=WATCHED)
    run = latest_run(session)
    shown = frappe.cache.get_value(answer_key(session)) or {}
    answer = shown.get("answer")
    if "answer" not in shown and run.status == "answered":
        answer = run.output

    presentation = shown.get("presentation")
    made = agent == PRESENT and frappe.db.get_value(MADE, {"session": session}, "presentation")
    if made:
        presentation = {"step": "ready", "node": made}

    return {
        "session": session,
        "kind": KINDS[agent],
        "status": run.status,
        "question": run.input,
        "answer": answer,
        "places": shown.get("places", []),
        "threads": shown.get("threads", []),
        "more": shown.get("more", 0),
        "catch_up": shown.get("catch_up"),
        "presentation": presentation,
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
    return markdown(owned(session, (AGENT,)))


def watched(session: str) -> bool:
    """Answer whether the person's page asked where the session stands in the last few seconds."""
    return bool(frappe.cache.get_value(watched_key(session)))


def show(session: str, answer: str, places: list[str]) -> dict:
    """Keep a session's answer for its page, with only the places that are headings of its document."""
    found = headings(read(session))
    wanted = (place.strip().casefold() for place in places)
    kept = list(dict.fromkeys(found[key] for key in wanted if key in found))
    keep(session, {"answer": answer, "places": kept})
    return {"shown": True, "places": kept}


def headings(text: str) -> dict[str, str]:
    """Answer a Markdown text's headings, keyed the way a written one is matched."""
    return {found.casefold(): found for _marks, found in HEADING.findall(text)}


def keep(session: str, shown: dict) -> None:
    """Keep what a session shows its page for a day, in place of what it showed before."""
    frappe.cache.set_value(answer_key(session), shown, expires_in_sec=DAY)


def remember(session: str, names: list[str]) -> None:
    """Keep the names a session's agent was given numbered, in order, for a day."""
    frappe.cache.set_value(read_key(session), names, expires_in_sec=DAY)


def remembered(session: str) -> list[str]:
    """Answer the names a session's agent was given numbered, in order."""
    return frappe.cache.get_value(read_key(session)) or []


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


def owned(session: str, agents: tuple[str, ...] = AGENTS) -> str:
    """Answer the document the person's own session with one of `agents` is about; anyone else's is not found."""
    return owned_session(session, agents).node


def owned_session(session: str, agents: tuple[str, ...] = AGENTS) -> frappe._dict:
    """Answer the person's own session with one of `agents`, its document and agent; anyone else's is not found."""
    found = importlib.util.find_spec("frappe.flow") and frappe.db.get_value(
        "Flow Session", session, ["owner", "agent"], as_dict=True
    )
    node = found and frappe.db.get_value(
        "Flow Run", {"session": session, "reference_doctype": NODE}, "reference_name"
    )
    if not node or found.owner != frappe.session.user or found.agent not in agents:
        raise drive.DriveNotFound(_("That question was not found"))

    readable(node)
    return frappe._dict(node=node, agent=found.agent)


def markdown(node: str) -> str:
    """Answer one Writer document the person can read, as Markdown."""
    stream, _mime = markdown_export(drive.get_node(node)["content_docname"])
    return stream.getvalue().decode("utf-8")


def runtime(agent: str = AGENT) -> ModuleType:
    """Answer the Flow side of Suite's agents, refusing when `agent` isn't ready."""
    if not ready(agent):
        raise FlowNotReady(_("Flow is not set up on this site"))

    return importlib.import_module("suite.writer.flow")


def answer_key(session: str) -> str:
    """Name the cache key that keeps a session's latest answer."""
    return f"suite:writer:ask-answer:{session}"


def read_key(session: str) -> str:
    """Name the cache key that keeps what a session's agent was given numbered."""
    return f"suite:writer:ask-read:{session}"


def watched_key(session: str) -> str:
    """Name the cache key that marks a session's page as still asking where it stands."""
    return f"suite:writer:ask-watched:{session}"
