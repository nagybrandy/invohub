#!/bin/sh
# Builds dist/invohub-for-woocommerce.zip from the plugin directory.
# POSIX shell; needs php, rsync, zip and msgfmt (gettext). No network access.
set -eu

ROOT=$(cd "$(dirname "$0")" && pwd)
SLUG=invohub-for-woocommerce
SRC="$ROOT/$SLUG"
DIST="$ROOT/dist"
STAGE="$DIST/stage"
ZIP="$DIST/$SLUG.zip"

die() { echo "build-zip: $*" >&2; exit 1; }

# 1. Syntax-check every shippable PHP file.
for f in $(find "$SRC" -name '*.php' -not -path '*/vendor/*' -not -path '*/tests/*'); do
  php -l "$f" >/dev/null || die "syntax error in $f"
done

# 2. Versions must agree: plugin header, constant, readme Stable tag.
HEADER=$(sed -n 's/^ \* Version:[[:space:]]*//p' "$SRC/$SLUG.php" | head -n 1)
CONST=$(sed -n "s/^define( 'INVOHUB_WC_VERSION', '\\([^']*\\)' );/\\1/p" "$SRC/$SLUG.php" | head -n 1)
STABLE=$(sed -n 's/^Stable tag:[[:space:]]*//p' "$SRC/readme.txt" | head -n 1)
[ -n "$HEADER" ] || die "no Version header"
[ "$HEADER" = "$CONST" ] || die "header version $HEADER != INVOHUB_WC_VERSION $CONST"
[ "$HEADER" = "$STABLE" ] || die "header version $HEADER != readme Stable tag $STABLE"

# 3. Stage the shippable files.
rm -rf "$DIST"
mkdir -p "$STAGE/$SLUG"
rsync -a --exclude-from="$SRC/.distignore" "$SRC/" "$STAGE/$SLUG/"

# 4. Compile translations (.po -> .mo). The .po stays as the editable source.
for po in "$STAGE/$SLUG"/languages/*.po; do
  [ -f "$po" ] || continue
  msgfmt -o "${po%.po}.mo" "$po" || die "msgfmt failed for $po"
done

# 5. Safety checks on the staged tree.
if find "$STAGE/$SLUG" \( -name vendor -o -name node_modules -o -name '.*' \) | grep -q .; then
  die "staged tree contains vendor, node_modules or dotfiles"
fi
if find "$STAGE/$SLUG" \( -iname '*key*' -o -iname '*secret*' \) -not -path '*/src/*' | grep -q .; then
  die "staged tree contains a file named like a key or secret"
fi
if grep -rqE 'ih_pk_[0-9a-f]{32}:ih_sk_' "$STAGE"; then
  die "staged tree contains something that looks like an API key"
fi

# 6. Zip with a single top-level folder (WordPress requires the slug folder).
(cd "$STAGE" && zip -r -X -D -q "$ZIP" "$SLUG")
rm -rf "$STAGE"

SIZE=$(wc -c < "$ZIP" | tr -d ' ')
SUM=$(shasum -a 256 "$ZIP" | cut -d' ' -f1)
echo "$ZIP"
echo "version $HEADER, $SIZE bytes, sha256 $SUM"
