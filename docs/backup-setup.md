# Backups (Google Cloud VM + Backblaze B2)

Two layers, both automatic:

1. **Google disk snapshots, daily, keep 7 days.** A full copy of the VM's
   disk. Fastest way back after a bad update or a broken server: make a
   new disk from last night's snapshot. Lives inside Google, so it does
   not protect you if the Google account or project itself is lost.
2. **Nightly off-site copy to Backblaze B2, keep 30 days.**
   `deploy/backup-offsite.sh` sends the database and `wp-content/uploads`
   to a private B2 bucket. Survives losing the VM, the disk *and* the
   Google account. Costs roughly $1 a month at this site's size
   ($6/TB/month).

The theme and plugin code don't need backing up: they're in GitHub.

## Part 1: Google snapshot schedule (5 minutes, in the browser)

1. Google Cloud console → **Compute Engine → Snapshots → Snapshot schedules → Create snapshot schedule**.
2. Name `daily-7`, Region = the VM's region, Schedule **Daily**, start
   time 10:00 UTC (2 AM Pacific), **Delete snapshots older than 7 days**. Create.
3. **Compute Engine → Disks**, click the VM's disk → **Edit** → Snapshot
   schedule: `daily-7` → Save.

Tomorrow, check **Snapshots** shows one.

## Part 2: Backblaze B2

### 2a. Backblaze account (browser)

1. Sign up at backblaze.com (B2 Cloud Storage). Turn on 2-step sign-in.
2. **Buckets → Create a Bucket**: name e.g. `yeffodesign-backups-<something random>`
   (names are global), **Private**, Default Encryption **Enable**,
   Object Lock off.
3. **Application Keys → Add a New Application Key**: name `yeffodesign-vm`,
   access only to that bucket, **Read and Write**. Copy the **keyID**
   and **applicationKey** (shown once).

### 2b. On the VM (SSH in from the Google console)

```bash
# rclone (the uploader). Install ONLY rclone: the dump tool (mysqldump)
# already comes with the database server.
# WARNING: never install mariadb-client on a MySQL server (or
# mysql-client on a MariaDB one). They conflict and apt REMOVES the
# database server to make room (this took the site down 2026-12-11).
sudo apt-get update && sudo apt-get install -y rclone
command -v mysqldump || command -v mariadb-dump   # should print a path

# Connect rclone to B2. Name the remote "b2" and paste the keyID /
# applicationKey when asked; accept the defaults for everything else.
sudo rclone config
#   n) New remote → name: b2 → Storage: b2 → account: <keyID> → key: <applicationKey>
sudo rclone lsd b2:      # should list your bucket
```

Settings file (fix the two paths):

```bash
sudo tee /etc/yeffoprint-backup.conf >/dev/null <<'EOF'
WP_PATH=/var/www/html                          # folder that has wp-config.php
REMOTE=b2:yeffodesign-backups-xxxx/yeffodesign # bucket name + a folder
KEEP_DAYS=30
PING_URL=                                       # optional, see "Alerts" below
EOF
sudo chmod 600 /etc/yeffoprint-backup.conf
```

Run it once by hand (the first run uploads all the photos, so it can take a while):

```bash
sudo /path/to/yeffoprint-deploy/deploy/backup-offsite.sh
```

It should end with `backup ok`. In Backblaze → Browse Files you'll see
`database/db-<date>.sql.gz` and `uploads/current/...`.

Then schedule it nightly at 2:30 AM Pacific (10:30 UTC; the VM clock is usually UTC):

```bash
sudo crontab -e
```

```cron
30 10 * * * /path/to/yeffoprint-deploy/deploy/backup-offsite.sh >> /var/log/yeffoprint-backup.log 2>&1
```

Root's crontab, because it reads wp-config.php and the rclone keys in
root's home. The script ships with the normal git-pull deploy, so later
fixes to it arrive on their own.

## Alerts (recommended, free)

A backup that quietly stopped working is the usual way people lose data.
Make a free check at healthchecks.io: period **1 day**, grace **2 hours**,
email to you. Paste its ping URL into `PING_URL=` in
`/etc/yeffoprint-backup.conf`. You get an email if a night fails or
doesn't run at all.

## Keep these two things somewhere else (password manager)

They are deliberately **not** in the B2 backup:

- **`wp-config.php`** (database password, security keys). Copy it once,
  and again whenever it changes.
- **The YeffoHealth tracker master key** (`yeffoprint-tracker.key` in the
  folder above WordPress, or `YEFFOPRINT_TRACKER_KEY` in wp-config.php).
  Without it, every customer's tracker data in any backup is unreadable.
  See docs/dose-tracker.md.

## Restoring

- **Whole server broken:** Compute Engine → Snapshots → pick one →
  Create disk, then make a VM from that disk (or swap it onto the old VM).
- **Only the database, or Google is gone:** on a working WordPress server,
  download a `db-*.sql.gz` from Backblaze, then
  `gunzip -c db-....sql.gz | mysql -u USER -p DBNAME`, and copy
  `uploads/current/` back with `rclone copy b2:<bucket>/yeffodesign/uploads/current /var/www/html/wp-content/uploads`.
  A file that was changed or deleted is in `uploads/changed/<date>/`.
- Test a restore once (e.g. onto a throwaway VM) so you know it works.
