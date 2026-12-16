"""Make a presentation from a Writer document, private in the person's own Drive, and remember it for them.

Flow writes the points. Suite makes a title slide with the document's title, then one slide for each top
heading, on the default template. The person is told on the page, or in their inbox when they left it.
"""

from typing import TypedDict

import frappe
from frappe import _
from frappe.database.database import savepoint

from suite import drive, slides
from suite.writer import ask

ACTIVE = "Active"
POINTS = 5


class Earlier(TypedDict):
    node: str
    made_on: str


def earlier(node: str) -> Earlier | None:
    """Answer the latest presentation the person made from `node` that they can still open."""
    ask.readable(node)
    made = frappe.get_all(
        ask.MADE,
        filters={"owner": frappe.session.user, "document": node, "presentation": ["is", "set"]},
        fields=["presentation", "creation"],
        order_by="creation desc",
    )
    for row in made:
        try:
            state = drive.get_node(row.presentation)["state"]
        except drive.DriveError:
            continue

        if state == ACTIVE:
            return {"node": row.presentation, "made_on": row.creation.isoformat(timespec="seconds")}

    return None


def make(node: str) -> ask.AskState:
    """Start Flow making a presentation from `node`, which the person must be able to read."""
    ask.readable(node)
    flow = ask.runtime(ask.PRESENT)
    return ask.state(flow.start(ask.PRESENT, node, _("Make a presentation")))


def sections(session: str) -> str:
    """Answer a session's document for Flow to read, with its top headings numbered first."""
    text = ask.markdown(ask.owned(session, (ask.PRESENT,)))
    headings = top_headings(text)
    ask.remember(session, headings)
    numbered = [f"{number}. {heading}" for number, heading in enumerate(headings, 1)]
    if not presenting(session):
        ask.keep(session, {"answer": None, "presentation": {"step": "writing", "node": None}})

    return "\n".join(["Sections:", *numbered, "", "The document:", "", text])


def show(session: str, points: list[list[str]]) -> dict:
    """Make the session's presentation, once: a title slide, then a slide of points for each top heading."""
    node = ask.owned(session, (ask.PRESENT,))
    claim = None
    with savepoint(catch=frappe.UniqueValidationError):
        claim = frappe.get_doc({"doctype": ask.MADE, "session": session, "document": node}).insert(
            ignore_permissions=True
        )

    if not claim:
        return {"made": True}

    ask.keep(session, {"answer": None, "presentation": {"step": "making", "node": None}})
    title = drive.get_node(node)["title"]
    headings = ask.remembered(session) or [title]
    outline = [(heading, written(points, at)) for at, heading in enumerate(headings)]
    user = frappe.session.user
    presentation = slides.create_outline(drive.ensure_personal_root(user), named(title), title, outline)
    claim.db_set("presentation", presentation)
    if not ask.watched(session):
        drive.notify_user(user, _("Your presentation {0} is ready").format(title), node=presentation)

    return {"made": True, "slides": len(outline) + 1}


def named(title: str) -> str:
    """Name the presentation of a document titled `title`, cut so the name fits a Drive title."""
    words = _("{0} presentation")
    return words.format(title[: frappe.db.VARCHAR_LEN - len(words.format(""))])


def presenting(session: str) -> ask.Presenting | None:
    """Answer where the session's presentation stands, as its page last saw it."""
    return (frappe.cache.get_value(ask.answer_key(session)) or {}).get("presentation")


def top_headings(text: str) -> list[str]:
    """Answer a Markdown text's headings down to the highest level used twice, less a leading title."""
    found = [(len(marks), heading) for marks, heading in ask.HEADING.findall(text)]
    if len(found) > 1 and found[0][0] < min(level for level, _heading in found[1:]):
        found = found[1:]

    levels = [level for level, _heading in found]
    lowest = min((level for level in levels if levels.count(level) > 1), default=max(levels, default=0))
    return [heading for level, heading in found if level <= lowest]


def written(points: list[list[str]], at: int) -> list[str]:
    """Answer the points Flow wrote for the section at `at`, trimmed, at most five."""
    if at >= len(points):
        return []

    return [point.strip() for point in points[at] if point.strip()][:POINTS]
