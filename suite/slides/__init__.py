"""What other Suite modules may ask of Slides."""

from frappe import _

TITLE_LAYOUT = 3
POINTS_LAYOUT = 6


def create_deck(parent: str, title: str, slides: list[list[dict]]) -> str:
    """Create a deck in the Drive folder `parent` with `slides`, and return its node.

    Each slide is its list of elements, as the editor stores them. The session
    user must be able to add to `parent`. The deck starts from `slides` in
    this transaction, so they must be starter text elements
    (`suite.slides.content.starter`).
    """
    from suite import content, drive
    from suite.content import checkpoints
    from suite.slides.content import APP, SCHEMA, starter
    from suite.slides.drive import DOCTYPE, docname_for_node

    node = drive.create_document(parent, title, content_doctype=DOCTYPE)
    docname = docname_for_node(node)
    if not docname:
        raise drive.DriveNotFound(_("That presentation was not found"))

    found = content.find(APP, node)
    if found is None:
        raise RuntimeError(f"Slides collaboration must be on to start {node!r}")

    checkpoints.replace_start(APP, found.id, starter.deck_state(slides), SCHEMA.version)
    return node


def create_outline(parent: str, name: str, title: str, sections: list[tuple[str, list[str]]]) -> str:
    """Create presentation `name` in `parent` on the default template: a title slide, then one of points a section."""
    from suite.slides.content import agent

    slides = [{"layout": TITLE_LAYOUT, "texts": [title]}]
    slides.extend({"layout": POINTS_LAYOUT, "texts": [heading, points]} for heading, points in sections)
    node, _rev = agent.create(parent, name[: agent.TITLE_MAX], slides, deduplicate_title=True)
    return node
