import frappe
from frappe.model.document import Document


class WriterPresentation(Document):
    """A presentation one person made from one Writer document."""


def on_doctype_update() -> None:
    """Index a person's presentations by the document they came from."""
    frappe.db.add_index("Writer Presentation", ["owner", "document", "creation"], "made_from_document")
