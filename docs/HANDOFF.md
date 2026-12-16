# Current handoff

**Release 0.9.28 · claude/project-thread-8lalzz from 09a012e9**

- Fix (security/privacy): customer accounts became post authors because setup code (init seeding of pages/sizes/materials, lazily created anchor products such as Custom Order Labels) calls wp_insert_post()/$product->save() without post_author, so the signed-in visitor on that request became the author. WordPress emails the post author on every approved comment, so the customer who owned product 133 (Custom Order Labels, which carries reviews) got "New comment on your post" emails with reviewers' names, emails and IPs whenever a review was approved in Sales > Reviews.
- New includes/security/class-post-author-guard.php: (1) wp_insert_post_data gives the site owner authorship whenever a non-staff account would author a post type that is not customer-owned by design (list in CUSTOMER_OWNED; filter yeffoprint_customer_owned_post_types); (2) notify_post_author / comment_notification_recipients / comment_moderation_recipients never mail non-staff accounts; (3) one-time repair on init reassigns existing records, log in option yeffoprint_post_author_repair_log.
- Live data before fix: product 133 (author was user 53) and page 1125 (user 140) were already reassigned by hand on 2026-12-16; yp_size 1122-1124 (user 140) and any customer-authored revisions are left for the repair.
- Checks: php -l, git diff --check, stubbed PHP test of the guard, `node tools/site-check.cjs --require-php` passed. Skipped: no WordPress test site.
- Next action: after deploy, confirm /wp-json/yeffoprint-core/v1/version shows 0.9.28 and yp_size 1122-1124 show author 1.
