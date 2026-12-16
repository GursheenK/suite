"""Ask Flow about the open Writer document, as the person asking, and answer the state the page polls.

Each Suite agent on Flow, Ask, Sum up the comments, Catch me up and Make a presentation, starts, stops and
answers its state here.

People stay Website Users with no Flow permissions. Suite checks the document, and Flow runs the tools
as the session's owner. They can't read the session themselves, so its state is answered here, to its
owner only. Someone else's session, or one on a document the person can no longer read, is not found.
Each question, a follow-up too, takes one of the person's 20 an hour before Flow starts.
"""

import importlib
import importlib.util
import re
from types import ModuleType
from typing import Literal, TypedDict

import frappe
from frappe import _

from suite import drive
from suite.writer.content import EDITOR
from suite.writer.drive import markdown_export

AGENT = "suite/Ask this doc"
SUM_UP = "suite/Sum up the comments"
CATCH_UP = "suite/Catch me up"
PRESENT = "suite/Make a presentation"
AGENTS = (AGENT, SUM_UP, CATCH_UP, PRESENT)
NODE = "Drive Node"
ASKS_AN_HOUR = 20
HOUR = 60 * 60
DAY = 24 * HOUR
WATCHED = 5
QUESTION_MAX = 2000
HEADING = re.compile(r"^#{1,6}[ \t]+(.+?)[ \t#]*$", re.MULTILINE)
STATUS: dict[str, Literal["working", "answered"]] = {"Running": "working", "Completed": "answered"}


class FlowNotReady(frappe.ValidationError):
    """Flow isn't set up on this site, or its server is down."""

    http_status_code = 503


class NotSupportedYet(frappe.ValidationError):
    """Flow can't yet run a session for a person who holds no Flow permissions."""

    http_status_code = 501


class AsksUsedUp(frappe.ValidationError):
    """The person asked as often as an hour allows; asking works again after `retry_ms`."""

    http_status_code = 429

    def __init__(self, *args: object, retry_ms: int | None = None) -> None:
        super().__init__(*args)
        self.retry_ms = retry_ms


class SummedThread(TypedDict):
    thread: str
    line: str
    waiting: bool


class CaughtUpLine(TypedDict):
    place: str | None
    line: str


class CaughtUp(TypedDict):
    since: str | None
    mode: Literal["changes", "first", "stale"]
    editors: list[str]
    comments: int
    lines: list[CaughtUpLine]


class Presenting(TypedDict):
    step: Literal["writing", "making", "ready"]
    node: str | None


class AskState(TypedDict):
    session: str
    status: Literal["working", "answered", "failed"]
    question: str
    answer: str | None
    places: list[str]
    threads: list[SummedThread]
    more: int
    catch_up: CaughtUp | None
    presentation: Presenting | None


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
    take_one()
    return state(flow.start(AGENT, node, question))


def follow_up(session: str, question: str) -> AskState:
    """Ask `question` in the person's own session, about the same document."""
    question = asked(question)
    node = owned(session, (AGENT,))
    flow = runtime()
    take_one()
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
    owned(session)
    frappe.cache.set_value(watched_key(session), True, expires_in_sec=WATCHED)
    (run,) = frappe.get_all(
        "Flow Run",
        filters={"session": session},
        fields=["status", "input", "output"],
        order_by="creation desc",
        limit=1,
    )
    status = STATUS.get(run.status, "failed")
    shown = frappe.cache.get_value(answer_key(session)) or {}
    answer = shown.get("answer")
    if "answer" not in shown and status == "answered":
        answer = run.output

    return {
        "session": session,
        "status": status,
        "question": run.input,
        "answer": answer,
        "places": shown.get("places", []),
        "threads": shown.get("threads", []),
        "more": shown.get("more", 0),
        "catch_up": shown.get("catch_up"),
        "presentation": shown.get("presentation"),
    }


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
    return {found.casefold(): found for found in HEADING.findall(text)}


def keep(session: str, shown: dict) -> None:
    """Keep what a session shows its page for a day, in place of what it showed before."""
    frappe.cache.set_value(answer_key(session), shown, expires_in_sec=DAY)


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
    found = importlib.util.find_spec("frappe.flow") and frappe.db.get_value(
        "Flow Session", session, ["owner", "agent"], as_dict=True
    )
    node = found and frappe.db.get_value(
        "Flow Run", {"session": session, "reference_doctype": NODE}, "reference_name"
    )
    if not node or found.owner != frappe.session.user or found.agent not in agents:
        raise drive.DriveNotFound(_("That question was not found"))

    readable(node)
    return node


def markdown(node: str) -> str:
    """Answer one Writer document the person can read, as Markdown."""
    stream, _mime = markdown_export(drive.get_node(node)["content_docname"])
    return stream.getvalue().decode("utf-8")


def runtime(agent: str = AGENT) -> ModuleType:
    """Answer the Flow side of Suite's agents, refusing when `agent` isn't ready."""
    if not ready(agent):
        raise FlowNotReady(_("Flow is not set up on this site"))

    return importlib.import_module("suite.writer.flow")


def take_one() -> None:
    """Take one of the person's asks this hour, before Flow starts, or refuse once they have had them all."""
    key = frappe.cache.make_key(asks_key(frappe.session.user))
    taken = frappe.cache.incr(key)
    if frappe.cache.ttl(key) < 0:
        frappe.cache.expire(key, HOUR)

    if taken > ASKS_AN_HOUR:
        raise AsksUsedUp(
            _("You asked Flow {0} times this hour. Ask again later.").format(ASKS_AN_HOUR),
            retry_ms=max(frappe.cache.ttl(key), 1) * 1000,
        )


def asks_key(user: str) -> str:
    """Name the cache key that counts a person's asks this hour."""
    return f"suite:writer:asks:{user}"


def answer_key(session: str) -> str:
    """Name the cache key that keeps a session's latest answer."""
    return f"suite:writer:ask-answer:{session}"


def watched_key(session: str) -> str:
    """Name the cache key that marks a session's page as still asking where it stands."""
    return f"suite:writer:ask-watched:{session}"
