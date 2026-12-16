"""Sum up the open comments on a Writer document for the person asking, one line a thread, saving nothing.

Flow writes the lines. Suite keeps one for every open thread, puts the threads that mention the person
first, and shows at most seven.
"""

import re

import frappe
from frappe import _

from suite import drive
from suite.writer import ask

SHOWN = 7
LINE = re.compile(r"^\s*(\d+)\s*[:.)-]\s*(.+?)\s*$")


def sum_up(node: str) -> ask.AskState:
    """Start Flow summing up the open comments on `node`, which the person must be able to read."""
    ask.readable(node)
    flow = ask.runtime(ask.SUM_UP)
    return ask.state(flow.start(ask.SUM_UP, node, _("Sum up the comments")))


def comments(session: str) -> str:
    """Answer the open threads a session sums up, numbered, as its owner reads them."""
    threads = drive.open_threads(ask.owned(session, (ask.SUM_UP,)))
    ask.remember(session, [thread["name"] for thread in threads])
    lines: list[str] = []
    for number, thread in enumerate(threads, 1):
        lines.append(f"\nThread {number}")
        lines.extend(f"{said['author']}: {said['text']}" for said in thread["comments"])

    return "\n".join(lines).strip()


def show(session: str, lines: list[str]) -> dict:
    """Keep a session's summary for its page: a line for every open thread, the person's mentions first."""
    threads = drive.open_threads(ask.owned(session, (ask.SUM_UP,)))
    names = ask.remembered(session)
    written = {names[number - 1]: line for number, line in written_lines(lines, len(names)).items()}
    summed: list[ask.SummedThread] = []
    for thread in threads:
        said = thread["comments"]
        summed.append(
            {
                "thread": thread["name"],
                "line": written.get(thread["name"]) or said[0]["text"],
                "waiting": any(frappe.session.user in comment["mentions"] for comment in said),
            }
        )

    summed.sort(key=lambda line: not line["waiting"])
    ask.keep(session, {"answer": None, "threads": summed[:SHOWN], "more": max(len(summed) - SHOWN, 0)})
    return {"shown": True, "threads": len(summed)}


def written_lines(lines: list[str], count: int) -> dict[int, str]:
    """Answer the first line Flow wrote for each thread number from 1 to `count`."""
    written: dict[int, str] = {}
    for found in filter(None, map(LINE.match, lines)):
        number = int(found[1])
        if 1 <= number <= count:
            written.setdefault(number, found[2])

    return written
