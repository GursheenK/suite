"""Catch the person up on a Writer document: what others changed since their last visit, saving nothing.

Drive keeps the visit before this one. The version the person last saw, the one just before that visit or
their own latest, made into Markdown, is compared with the document as it stands, and Flow writes up to
five lines from the changed parts. A person with no earlier visit, or one over 90 days ago, gets a short
summary of it as it is now.
"""

import base64
import contextlib
import difflib
import gzip
import json
import re
from datetime import timedelta
from typing import Literal

from frappe import _
from frappe.core.utils import html2text
from frappe.utils import get_datetime, now_datetime

from suite import drive
from suite.content.logged import record_prefix
from suite.writer import ask
from suite.writer.content import converter
from suite.writer.drive import _read_bounded, _version_payload

SHOWN = 5
STALE = timedelta(days=90)
CHANGES_MAX = 30_000
MARKS = re.compile(r"[\\*_`~#>|\[\]()!-]+")
NOTHING_NEW = "Nothing to list: nobody else changed the words since the last visit."
WHOLE = "There is no last visit to compare with. Sum up the document as it is now:\n\n"


def catch_up(node: str) -> ask.AskState:
    """Start Flow catching the person up on `node`, which they must be able to read the past of."""
    ask.readable(node)
    drive.check_history_reader(node)
    flow = ask.runtime(ask.CATCH_UP)
    return ask.state(flow.start(ask.CATCH_UP, node, _("Catch me up")))


def changes(session: str) -> str:
    """Answer what others changed in a session's document since its owner's last visit, for Flow to read."""
    node = ask.owned(session, (ask.CATCH_UP,))
    seen = last_visit(node)
    if seen["mode"] != "changes":
        return WHOLE + ask.markdown(node)

    if not seen["editors"]:
        return NOTHING_NEW

    return changed(version_markdown(node, seen["before"]), ask.markdown(node))


def show(session: str, lines: list[str]) -> dict:
    """Keep a session's catch-up for its page: up to five lines, each linked to its heading when it names one."""
    node = ask.owned(session, (ask.CATCH_UP,))
    seen = last_visit(node)
    headings = ask.headings(ask.markdown(node))
    shown: list[ask.CaughtUpLine] = []
    for written in [line.strip() for line in lines if line.strip()][:SHOWN]:
        place, _colon, rest = written.partition(":")
        heading = headings.get(place.strip().casefold())
        if heading and rest.strip():
            shown.append({"place": heading, "line": rest.strip()})
        else:
            shown.append({"place": None, "line": written})

    caught_up: ask.CaughtUp = {
        "since": seen["since"],
        "mode": seen["mode"],
        "editors": seen["editors"],
        "comments": seen["comments"],
        "lines": shown,
    }
    ask.keep(session, {"answer": None, "catch_up": caught_up})
    return {"shown": True, "lines": len(shown)}


def last_visit(node: str) -> dict:
    """Answer the person's last visit to `node`, what others did since, and whether it can be compared."""
    seen = drive.since_last_visit(node)
    since = seen["since"] and get_datetime(seen["since"])
    mode: Literal["changes", "first", "unrecorded", "stale"] = "changes"
    if seen["first"]:
        mode = "first"
    elif not since:
        mode = "unrecorded"
    elif seen["before"] is None or now_datetime() - since > STALE:
        mode = "stale"

    return {**seen, "since": since and since.isoformat(timespec="seconds"), "mode": mode}


def version_markdown(node: str, seq: int) -> str:
    """Answer one version of a Writer document as Markdown, refusing one too large to hold."""
    with contextlib.closing(drive.read_version(node, seq)) as stream:
        raw = _read_bounded(stream)

    if raw.startswith(record_prefix("writer")):
        state = gzip.decompress(base64.b64decode(json.loads(raw)["state"]))
        return converter.markdown_of(state, [])

    return html2text(_version_payload(raw)["html"])


def changed(before: str, after: str) -> str:
    """Answer the blocks that differ between two Markdown texts, each under the heading it sits in."""
    old = blocks(before)
    new = blocks(after)
    matcher = difflib.SequenceMatcher(None, list(map(key, old)), list(map(key, new)), autojunk=False)
    parts: list[str] = []
    for tag, start, end, new_start, new_end in matcher.get_opcodes():
        if tag == "equal":
            continue

        heading = under(new, min(new_start + 1, new_end))
        parts.append(f"Under {heading}:")
        parts.extend(f"- Removed: {block}" for block in old[start:end])
        parts.extend(f"+ Added: {block}" for block in new[new_start:new_end])

    text = "\n".join(parts) or NOTHING_NEW
    if len(text) > CHANGES_MAX:
        return text[:CHANGES_MAX] + "\n(More changed than this.)"

    return text


def blocks(markdown: str) -> list[str]:
    """Answer a Markdown text's paragraphs, headings and list items, one block each."""
    return [block.strip() for block in re.split(r"\n\s*\n|\n(?=#|[-*+] |\d+\. )", markdown) if block.strip()]


def key(block: str) -> str:
    """Answer a block's words without Markdown marks, so a change in formatting alone matches."""
    return " ".join(MARKS.sub(" ", block).split()).casefold()


def under(found: list[str], end: int) -> str:
    """Name the heading the block before `end` sits under, as Flow should write it."""
    headings = [match[2] for match in map(ask.HEADING.match, found[:end]) if match]
    if not headings:
        return "the top, before any heading"

    return f'"{headings[-1]}"'
