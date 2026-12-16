"""Ask Flow about the open Writer document, as the person asking, and answer the state the page polls."""

import frappe
from frappe.permissions import add_permission

ROLE = "Suite User"
FLOW_READS = ("Flow Agent", "Flow Model")


def allow_asks() -> None:
    """Let Suite User read Flow's agents and models to ask as themselves, once Frappe ships Flow, leaving a read an admin took away."""
    if not frappe.db.exists("DocType", "Flow Agent"):
        return

    for doctype in FLOW_READS:
        if not frappe.db.exists(
            "Custom DocPerm", {"parent": doctype, "role": ROLE, "permlevel": 0, "if_owner": 0}
        ):
            add_permission(doctype, ROLE)
