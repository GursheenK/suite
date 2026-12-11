---
status: accepted
---

# A Flow comment run reaches only its own document

A comment on a Writer document that says `@flow` starts a Flow run. Flow is the
agent runtime Frappe ships as `frappe.flow`. The run works as the commenter and
in the background. Its answer comes back as a reply in the same thread, marked
as the agent's.

No one watches a comment run, so no one can approve a tool call. And the model
reads text that anyone with edit access wrote: the document and the comment.
That text can try to steer the model.

Decision: a comment run gets two tools and nothing else. One reads the document
the comment is on. The other appends to that document. The run starts with
Flow's `Auto` approval, and both tools need no approval. So text in the
document can make the run do one thing at most: add to a document its
commenter can already edit. The append is marked as the agent's, and it never
removes what is there.

## What holds this up

- Every tool calls `suite.writer.agent`, which acts as the signed-in user. Flow
  runs the tools as the session's owner, who is the commenter. So a run can do
  no more than the commenter can. Someone with comment access can start a run,
  but its append is refused.
- The run's document comes from the comment, kept in the cache under the
  session's name. A tool takes no document id, so the model can't point it
  somewhere else.
- A comment starts a run only when its author is the signed-in user, and never
  when it is the agent's own reply. So a reply that says `@flow` starts nothing.
- One user starts at most 20 comment runs an hour. Each ask takes a count in
  Redis before Flow starts, so comments sent at once can't all pass it.
- Suite works with no Flow. `suite.writer.flow` is the only module that imports
  `frappe.flow`. Flow reads it through the `flow_tools` and `flow_agents` hooks,
  and a comment imports it only when Frappe has Flow. With Flow but no model,
  the agent isn't made, and a `@flow` comment gets a one-line reply that says
  so.

## The other tools

The general tools find, read, create, append to and replace any document the
user can reach. They are listed through `flow_tools`, for a chat the user
watches. Create, append and replace need the user's approval there. Find and
read don't, since they show nothing the user can't already read.

## Rejected

- **Give the comment run every tool, with approval.** A paused run never ends,
  so no reply comes back, and no one is there to approve it.
- **Give it every tool, auto-approved.** Text in one document could then make
  the run read or change any other document the commenter can reach.
- **Replace on a comment.** A replace loses styling and detaches comments. A
  comment run must not do that without a person approving it.
