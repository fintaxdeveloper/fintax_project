#!/bin/bash
# FinTax server <-> Google Drive, two-way, deletes included (rclone bisync).
#
#   Drive "_INBOX/01_Clients"  <->  $LOCAL (Drive copy on the server)  ->  $VAULT (what FinTax shows)
#
# - New / changed files go both ways.
# - A file or folder deleted on Drive is deleted on the server too. Nothing is destroyed:
#   it is MOVED to $TRASH/<date>/ (GoBD – originals are kept and can be restored).
# - A client folder moved to the Drive bin (trash): the folder goes to $TRASH, and the client is
#   listed in gdrive-missing.txt -> the backend deletes the client (only with GDRIVE_DELETE_SYNC=on).
# - A client folder that just disappears from 01_Clients (moved into an archive folder, e.g. 00_Archiv):
#   the Drive copy is removed, but the FinTax files ($VAULT) and the client are kept.
# - Safety: if more than GDRIVE_MAX_DELETE % (default 50) would be deleted in one run, bisync stops
#   and nothing is deleted (check Drive, then run once by hand with --force).
#   The sync does NOT stop then: new client folders made by FinTax still go to Drive and new files from
#   Drive still come in (copy only, no deletes). Only the deletions wait for an OK:
#     /www/fintax-scripts/gdrive-sync.sh --dry-run   (see what would be deleted)
#     /www/fintax-scripts/gdrive-sync.sh --force     (apply the deletions once; files go to the trash)
#
# First run (once):  gdrive-sync.sh --resync          (test before: gdrive-sync.sh --resync --dry-run)
# Cron (every minute): gdrive-sync.sh
# Extra arguments are passed to rclone bisync.

LOCAL="/www/fintax-gdrive/Shared with me/_INBOX/01_Clients"
VAULT="/www/fintax-uploads/vault/Shared with me/_INBOX/01_Clients"
REMOTE="fintax_drive:_INBOX/01_Clients"
DIR=/www/fintax-scripts
TRASH=/www/fintax-trash
RCLONE="${RCLONE:-/usr/bin/rclone}"
FILTERS="$DIR/gdrive-bisync-filters.txt"   # folders that are never synced (archives, projects)
WORKDIR="$DIR/bisync-state"                # bisync's own memory of the last run
REMOTE_DIRS="$DIR/gdrive-remote-dirs.txt"  # client folders on Drive now (read by the backend)
MISSING="$DIR/gdrive-missing.txt"          # client folders put in the Drive bin (read by the backend)
DELETED="$DIR/gdrive-deleted-clients.txt"  # every client folder ever found in the Drive bin
PENDING="$DIR/gdrive-pending-deletes.txt"  # written while deletions on Drive wait for an OK
VAULT_MAX_MOVES="${VAULT_MAX_MOVES:-500}"  # more deletions than this in one run: FinTax files untouched

log() { echo "$(date '+%F %T') $*"; }

exec 9>/tmp/fintax-gdrive-sync.lock
flock -n 9 || exit 0
mkdir -p "$DIR" "$WORKDIR" "$TRASH"
touch "$DELETED"
[ -f "$FILTERS" ] || { log "ERROR: $FILTERS missing - nothing synced"; exit 1; }

RESYNC=0
for a in "$@"; do [ "$a" = "--resync" ] && RESYNC=1; done
DRYRUN=0
for a in "$@"; do [ "$a" = "--dry-run" ] && DRYRUN=1; done
if [ $RESYNC -eq 0 ] && [ ! -f "$WORKDIR/.initialized" ]; then
  log "not set up yet - run once by hand: $0 --resync"
  exit 0
fi

# ---------- 1. Which client folders are on Drive now, which ones are in the Drive bin ----------
NOW="$(mktemp)"
if ! "$RCLONE" lsf "$REMOTE" --dirs-only > "$NOW" 2>/dev/null || [ ! -s "$NOW" ]; then
  log "WARN: could not list Drive folders - nothing synced this round"
  rm -f "$NOW"; exit 0
fi
sed -i 's#/$##' "$NOW"; sort -u "$NOW" -o "$NOW"

BIN="$(mktemp)"
"$RCLONE" lsf "$REMOTE" --dirs-only --drive-trashed-only 2>/dev/null | sed 's#/$##' | sort -u > "$BIN"

if [ -f "$REMOTE_DIRS" ]; then
  while IFS= read -r name; do
    [ -z "$name" ] && continue
    if grep -Fxq -- "$name" "$BIN"; then
      log "client folder \"$name\" was put in the Drive bin"
      echo "$name" >> "$DELETED"
    else
      log "client folder \"$name\" left 01_Clients (moved or archived) - FinTax files and client kept"
    fi
  done < <(comm -23 "$REMOTE_DIRS" "$NOW")
fi
sort -u "$DELETED" -o "$DELETED"
[ $DRYRUN -eq 0 ] && cp "$NOW" "$REMOTE_DIRS"
# still in the bin and not back on Drive -> the backend may delete that client
comm -23 "$DELETED" "$NOW" > "$MISSING.tmp"; mv "$MISSING.tmp" "$MISSING"

# ---------- 4. (function) New files from the Drive copy -> FinTax (never deletes) ----------
copy_to_vault() {
  local extra=()
  [ -f "$DIR/gdrive-exclude-vault.txt" ] && extra=(--exclude-from "$DIR/gdrive-exclude-vault.txt")
  mkdir -p "$VAULT"
  "$RCLONE" copy "$LOCAL" "$VAULT" --create-empty-src-dirs --update \
    --filter-from "$FILTERS" "${extra[@]}"
}

# ---------- 2. Two-way sync Drive <-> Drive copy ----------
RUN="$(date +%F)/$(date +%H%M%S)"
BEFORE_F="$(mktemp)"; BEFORE_D="$(mktemp)"; AFTER_F="$(mktemp)"; AFTER_D="$(mktemp)"; BLOG="$(mktemp)"; LTOP="$(mktemp)"
mkdir -p "$LOCAL"
(cd "$LOCAL" && find . -mindepth 1 -type f | sort) > "$BEFORE_F"
(cd "$LOCAL" && find . -mindepth 1 -type d | sort) > "$BEFORE_D"

"$RCLONE" bisync "$LOCAL" "$REMOTE" \
  --workdir "$WORKDIR" \
  --filters-file "$FILTERS" \
  --create-empty-src-dirs --drive-skip-gdocs \
  --backup-dir1 "$TRASH/$RUN/gdrive-copy" \
  --max-delete "${GDRIVE_MAX_DELETE:-50}" \
  --conflict-resolve newer --conflict-loser num \
  --resilient --recover --max-lock 5m \
  "$@" 2>&1 | tee "$BLOG"
rc=${PIPESTATUS[0]}

# Too many deletions on Drive: keep syncing without deleting anything, ask for an OK
if [ $rc -ne 0 ] && [ $DRYRUN -eq 0 ] && grep -q "too many deletes" "$BLOG"; then
  waiting="$(grep -o 'too many deletes[^"]*' "$BLOG" | head -1)"
  log "WARN: Drive shows many deletions ($waiting) - they WAIT for an OK (run: $0 --dry-run, then $0 --force)."
  log "      Meanwhile new client folders and new files are still synced (copy only, nothing deleted)."
  echo "$(date '+%F %T') $waiting" > "$PENDING"
  # a) client folders FinTax created SINCE the last good sync -> Drive.
  #    A folder bisync already knew (in its last listing) and that is gone from Drive was deleted there:
  #    it is NOT sent back. Never one from the Drive bin.
  KNOWN="$(ls -1 "$WORKDIR"/*path1.lst 2>/dev/null | grep -v -- '-new' | head -1)"
  (cd "$LOCAL" && find . -mindepth 1 -maxdepth 1 -type d | sed 's#^\./##' | sort) > "$LTOP"
  comm -23 "$LTOP" "$NOW" | while IFS= read -r name; do
    [ -z "$name" ] && continue
    [ -n "$KNOWN" ] && grep -Fq -- "\"$name/" "$KNOWN" && continue
    grep -Fxq -- "$name" "$DELETED" && continue
    grep -Fq -- "/$name/" "$FILTERS" && continue
    if "$RCLONE" copy "$LOCAL/$name" "$REMOTE/$name" --create-empty-src-dirs; then
      log "new client folder sent to Drive: $name"
    else
      log "WARN: could not send \"$name\" to Drive"
    fi
  done
  # b) new / changed files on Drive -> Drive copy (no deletes)
  "$RCLONE" copy "$REMOTE" "$LOCAL" --filter-from "$FILTERS" --drive-skip-gdocs --update --create-empty-src-dirs
  copy_to_vault
  rm -f "$NOW" "$BIN" "$BEFORE_F" "$BEFORE_D" "$AFTER_F" "$AFTER_D" "$BLOG" "$LTOP"
  exit 0
fi
if [ $rc -ne 0 ]; then
  log "ERROR: bisync exit $rc - FinTax files not changed this round (see the lines above)"
  rm -f "$NOW" "$BIN" "$BEFORE_F" "$BEFORE_D" "$AFTER_F" "$AFTER_D" "$BLOG" "$LTOP"
  exit $rc
fi
[ $RESYNC -eq 1 ] && [ $DRYRUN -eq 0 ] && touch "$WORKDIR/.initialized"
[ $DRYRUN -eq 0 ] && rm -f "$PENDING"   # a normal run went through: nothing is waiting any more
if [ $DRYRUN -eq 1 ]; then
  log "dry run - nothing changed"
  rm -f "$NOW" "$BIN" "$BEFORE_F" "$BEFORE_D" "$AFTER_F" "$AFTER_D" "$BLOG" "$LTOP"
  exit 0
fi

# ---------- 3. Deleted on Drive -> moved out of FinTax ($VAULT -> $TRASH) ----------
(cd "$LOCAL" && find . -mindepth 1 -type f | sort) > "$AFTER_F"
(cd "$LOCAL" && find . -mindepth 1 -type d | sort) > "$AFTER_D"
GONE_F="$(mktemp)"; GONE_D="$(mktemp)"
comm -23 "$BEFORE_F" "$AFTER_F" > "$GONE_F"
comm -23 "$BEFORE_D" "$AFTER_D" | sort -r > "$GONE_D"   # deepest folders first

# only inside a client folder that is still on Drive (= deleted there) or that is in the bin
allowed() {
  local top="${1#./}"; top="${top%%/*}"
  grep -Fxq -- "$top" "$NOW" || grep -Fxq -- "$top" "$BIN"
}

n=$(( $(wc -l < "$GONE_F") + $(wc -l < "$GONE_D") ))
if [ "$n" -gt "$VAULT_MAX_MOVES" ]; then
  log "WARN: $n deletions in one run (limit $VAULT_MAX_MOVES) - FinTax files NOT changed. Check Drive."
elif [ "$n" -gt 0 ]; then
  while IFS= read -r rel; do
    [ -z "$rel" ] && continue
    allowed "$rel" || continue
    src="$VAULT/${rel#./}"
    if [ -f "$src" ]; then
      dst="$TRASH/$RUN/fintax/${rel#./}"
      mkdir -p "$(dirname "$dst")" && mv -- "$src" "$dst" && log "deleted on Drive -> FinTax file moved to trash: ${rel#./}"
    fi
  done < "$GONE_F"
  while IFS= read -r rel; do
    [ -z "$rel" ] && continue
    allowed "$rel" || continue
    src="$VAULT/${rel#./}"
    [ -d "$src" ] || continue
    if [ -z "$(find "$src" -mindepth 1 -print -quit)" ]; then
      rmdir -- "$src" && log "deleted on Drive -> empty FinTax folder removed: ${rel#./}"
    else
      # merge into the trash folder (files of this folder may already be there)
      dst="$TRASH/$RUN/fintax/${rel#./}"
      mkdir -p "$dst" && find "$src" -mindepth 1 -maxdepth 1 -exec mv -t "$dst" -- {} + && rmdir -- "$src" \
        && log "deleted on Drive -> FinTax folder moved to trash: ${rel#./}"
    fi
  done < "$GONE_D"
fi

# ---------- 4. New files from the Drive copy -> FinTax (never deletes) ----------
copy_to_vault

rm -f "$NOW" "$BIN" "$BEFORE_F" "$BEFORE_D" "$AFTER_F" "$AFTER_D" "$GONE_F" "$GONE_D" "$BLOG" "$LTOP"
