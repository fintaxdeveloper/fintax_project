#!/bin/bash
# Server <-> Google Drive (never deletes).
# Drive -> server: only data created after the cutoff, never the old Drive-only folders.
# A client folder that was on Drive and has been deleted there is NOT uploaded again:
#   it is listed in gdrive-missing.txt; the FinTax backend then deletes that client (with backup).
LOCAL="/www/fintax-gdrive/Shared with me/_INBOX/01_Clients"
REMOTE="fintax_drive:_INBOX/01_Clients"
DIR=/www/fintax-scripts
SEEN="$DIR/gdrive-seen.txt"              # folders that have been on Drive at least once
MISSING="$DIR/gdrive-missing.txt"        # were on Drive, now deleted there, still on the server
REMOTE_DIRS="$DIR/gdrive-remote-dirs.txt" # current folders on Drive (read by the backend)
UPLOAD_EXCLUDE="$DIR/gdrive-upload-exclude.txt"
exec 9>/tmp/fintax-gdrive-sync.lock
flock -n 9 || exit 0
touch "$SEEN" "$MISSING"

/usr/bin/rclone copy "$REMOTE" "$LOCAL" --create-empty-src-dirs --drive-skip-gdocs --update \
  --max-age "$(cat $DIR/gdrive-cutoff.txt)" --exclude-from "$DIR/gdrive-exclude.txt"

# Which client folders are on Drive right now? If this fails or is empty: do NOT upload this round.
TMP_REMOTE="$(mktemp)"
if ! /usr/bin/rclone lsf "$REMOTE" --dirs-only > "$TMP_REMOTE" 2>/dev/null || [ ! -s "$TMP_REMOTE" ]; then
  echo "$(date '+%F %T') WARN: could not list Drive folders - upload skipped this round"
  rm -f "$TMP_REMOTE"
  exit 0
fi
sed -i 's#/$##' "$TMP_REMOTE"
sort -u "$TMP_REMOTE" -o "$TMP_REMOTE"
mv "$TMP_REMOTE" "$REMOTE_DIRS"

# Folders on the server that were on Drive before but are not there any more = deleted on Drive
: > "$MISSING.tmp"
if [ -d "$LOCAL" ]; then
  while IFS= read -r -d '' d; do
    name="$(basename "$d")"
    if grep -Fxq -- "$name" "$SEEN" && ! grep -Fxq -- "$name" "$REMOTE_DIRS"; then
      echo "$name" >> "$MISSING.tmp"
    fi
  done < <(find "$LOCAL" -mindepth 1 -maxdepth 1 -type d -print0)
fi
sort -u "$MISSING.tmp" -o "$MISSING.tmp"
if ! cmp -s "$MISSING.tmp" "$MISSING"; then
  echo "$(date '+%F %T') deleted on Drive (not uploaded again): $(tr '\n' ';' < "$MISSING.tmp")"
fi
mv "$MISSING.tmp" "$MISSING"

# Remember everything that is on Drive now
sort -u "$SEEN" "$REMOTE_DIRS" -o "$SEEN"

# Upload server -> Drive, but never the folders that were deleted on Drive
: > "$UPLOAD_EXCLUDE"
while IFS= read -r name; do
  [ -z "$name" ] && continue
  esc="$(printf '%s' "$name" | sed 's/[][\\*?{}]/\\&/g')"
  printf '/%s/**\n' "$esc" >> "$UPLOAD_EXCLUDE"
done < "$MISSING"
/usr/bin/rclone copy "$LOCAL" "$REMOTE" --create-empty-src-dirs --drive-skip-gdocs --update \
  --exclude-from "$UPLOAD_EXCLUDE"

# Drive copy -> app vault (what the admin panel shows): only new data, never deletes
VAULT="/www/fintax-uploads/vault/Shared with me/_INBOX/01_Clients"
/usr/bin/rclone copy "$LOCAL" "$VAULT" --create-empty-src-dirs --update \
  --max-age "$(cat $DIR/gdrive-cutoff.txt)" --exclude-from "$DIR/gdrive-exclude-vault.txt" \
  --exclude-from "$UPLOAD_EXCLUDE"
