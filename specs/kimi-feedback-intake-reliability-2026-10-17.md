# Feedback intake reliability

The existing public feedback route stores ratings for the global prompt
feedback processor. Its file store previously performed overlapping
read/append/rewrite operations, allowing concurrent submissions in one
server process to overwrite each other. Read or parse failures also appeared
as an empty history, allowing a later submission to replace a damaged log.

The store now serializes append operations within the server process, replaces
JSON through a same-directory rename, and treats only a missing file as an
empty history. Other read and parse errors propagate without overwriting the
original JSON. The existing Markdown format and public function signatures
are preserved; a failed append does not prevent later attempts.

Observed verification used the actual storage module in an isolated temporary
directory: 32 concurrent submissions retained 32 unique records; malformed
JSON caused an error and remained byte-identical; after repairing the fixture,
the next append completed and retained 33 records. Focused source review found
no remaining issue in this change. No provider calls were made.

This is a process-local reliability correction, not a distributed feedback
store. Cross-replica persistence, a trusted automatic paid-synthesis trigger,
deployment, and the complete user-rating-to-future-website loop remain **Not
proven**. Public feedback acceptance and existing product requirements are
unchanged. Raw public submissions do not start paid Kimi calls.
