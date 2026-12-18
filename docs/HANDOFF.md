# Current handoff

**Create Order rework (A + paste box) · claude/project-thread-sl4xbb from Prod 27bdcf2a · in progress**

Goal (owner 2026-12-17): Create Order (admin #/manual-order, views/manual-order.js) is clunky. Jeff picked mockup A (one page: customer, items as cards with "+ add" chips, sticky summary on the right with ship-to, shipping, proof / waive design fee / email switches, total, Create) plus C's paste box (paste a customer's message, Claude fills the rows via the Email Orders reader). Mockups: project files mockups/create-order/.
Must keep: customer's own designs, template labels (several batches), custom designs incl. "Waive the design fee", stickers (several, uploads), web design packages, add-to-order mode, email/Telegram drafts, address verify, billing differs, shipping method.
Plan: restyle render() into two columns, keep panel internals and every field id (saveDraft/submit read them); size/material chips drive the hidden template selects; new POST admin/manual-orders/read-text runs YeffoPrint_Email_Order_Reader::read on pasted text; applyEmailOrder puts extra template designs/sizes into batches.
Next step: edit manual-order.js render().
