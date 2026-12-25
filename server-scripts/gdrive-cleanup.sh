#!/bin/bash
# One-time clean-up before the first two-way sync.
# Lists every client folder on the server that is NOT in Google Drive "_INBOX/01_Clients"
# (in the Drive copy and in FinTax), with its number of files.
#
#   gdrive-cleanup.sh                          -> only shows the list (changes nothing)
#   gdrive-cleanup.sh --apply                  -> moves the EMPTY ones (0 files) to the trash
#   gdrive-cleanup.sh --apply --with-files "Name"   -> also moves this folder although it has files
#                                                  (--with-files can be given several times)
# Nothing is destroyed: folders are moved to /www/fintax-trash/cleanup_<date-time>/.
# Folders listed in gdrive-bisync-filters.txt (archives, projects) count as "not on Drive".

LOCAL="/www/fintax-gdrive/Shared with me/_INBOX/01_Clients"
VAULT="/www/fintax-uploads/vault/Shared with me/_INBOX/01_Clients"
REMOTE="fintax_drive:_INBOX/01_Clients"
DIR=/www/fintax-scripts
TRASH=/www/fintax-trash
RCLONE="${RCLONE:-/usr/bin/rclone}"
FILTERS="$DIR/gdrive-bisync-filters.txt"

APPLY=0
WITH_FILES=()
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) APPLY=1 ;;
    --with-files) shift; WITH_FILES+=("$1") ;;
    *) echo "unknown option: $1"; exit 1 ;;
  esac
  shift
done

ON_DRIVE="$(mktemp)"
if ! "$RCLONE" lsf "$REMOTE" --dirs-only > "$ON_DRIVE" 2>/dev/null || [ ! -s "$ON_DRIVE" ]; then
  echo "ERROR: could not list the Drive folders - stopped, nothing changed"
  rm -f "$ON_DRIVE"; exit 1
fi
sed -i 's#/$##' "$ON_DRIVE"

# folders that are never synced count as "not on Drive"
IGNORED="$(mktemp)"
[ -f "$FILTERS" ] && sed -n 's#^- /\([^/]*\)/\*\*$#\1#p' "$FILTERS" > "$IGNORED"

forced() {
  local n
  for n in "${WITH_FILES[@]}"; do [ "$n" = "$1" ] && return 0; done
  return 1
}

DEST="$TRASH/cleanup_$(date +%F_%H%M%S)"
moved=0; kept=0
for pair in "Drive copy|$LOCAL|gdrive-copy" "FinTax|$VAULT|fintax"; do
  label="${pair%%|*}"; rest="${pair#*|}"; root="${rest%%|*}"; sub="${rest#*|}"
  [ -d "$root" ] || continue
  echo
  echo "=== $label: $root"
  while IFS= read -r -d '' d; do
    name="$(basename "$d")"
    if grep -Fxq -- "$name" "$ON_DRIVE" && ! grep -Fxq -- "$name" "$IGNORED"; then
      continue
    fi
    files=$(find "$d" -type f | wc -l)
    if [ "$files" -eq 0 ] || forced "$name"; then
      action="MOVE to trash"
    else
      action="KEEP (has files)"
    fi
    printf '  %-16s %5s files  %s\n' "$action" "$files" "$name"
    if [ "$APPLY" -eq 1 ] && [ "$action" = "MOVE to trash" ]; then
      mkdir -p "$DEST/$sub" && mv -- "$d" "$DEST/$sub/$name" && moved=$((moved + 1))
    elif [ "$action" != "MOVE to trash" ]; then
      kept=$((kept + 1))
    fi
  done < <(find "$root" -mindepth 1 -maxdepth 1 -type d -print0 | sort -z)
done

echo
if [ "$APPLY" -eq 1 ]; then
  echo "Done: $moved folder(s) moved to $DEST, $kept kept."
else
  echo "Nothing changed (list only). To move the empty folders: $0 --apply"
fi
rm -f "$ON_DRIVE" "$IGNORED"
