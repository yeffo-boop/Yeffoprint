# Current handoff

**Dashboard times 8h early (plugin 0.9.43) · claude/project-thread-7pjifm from Prod e29d2407**

Goal (owner 2026-12-16): a new-order push arrives, but the order page says it was paid hours ago. Cause: admin REST used WC_DateTime->date( 'c' ), which is local (Pacific) time with a +00:00 label, so the browser placed every order/note/queue time 8 hours (7 in summer) early. The push itself fires right at payment (YP-1165: paid 19:31:18 UTC, alerts 19:31:21). Fix: ->format( 'c' ) in all 12 places; site-check now fails on ->date( 'c' ).
Checks: php -l, site-check --require-php. Not tested in a browser against the live API.
Next step: after merge, check /wp-json/yeffoprint-core/v1/version shows the merge commit, then open a recent order in the dashboard and confirm the age matches.
