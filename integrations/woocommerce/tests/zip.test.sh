#!/bin/sh
# Builds the ZIP and asserts its file list. Usage: sh tests/zip.test.sh (from integrations/woocommerce)
set -eu
cd "$(dirname "$0")/.."

fail=0
ok() { echo "ok - $1"; }
bad() { echo "not ok - $1"; fail=1; }

sh ./build-zip.sh >/dev/null
ZIP=dist/invohub-for-woocommerce.zip
[ -f "$ZIP" ] || { echo "not ok - zip missing"; exit 1; }
LIST=$(unzip -Z1 "$ZIP")

has() { if echo "$LIST" | grep -qx "$1"; then ok "contains $1"; else bad "missing $1"; fi; }
hasnt() { if echo "$LIST" | grep -qE "$1"; then bad "must not contain $1"; else ok "no $1"; fi; }

has "invohub-for-woocommerce/invohub-for-woocommerce.php"
has "invohub-for-woocommerce/uninstall.php"
has "invohub-for-woocommerce/readme.txt"
has "invohub-for-woocommerce/LICENSE"
has "invohub-for-woocommerce/src/Plugin.php"
has "invohub-for-woocommerce/assets/checkout.js"
has "invohub-for-woocommerce/languages/invohub-for-woocommerce-hu_HU.po"
has "invohub-for-woocommerce/languages/invohub-for-woocommerce-hu_HU.mo"

# Single top-level folder, named after the slug.
TOP=$(echo "$LIST" | awk -F/ '{print $1}' | sort -u)
if [ "$TOP" = "invohub-for-woocommerce" ]; then ok "single top-level folder"; else bad "top-level folders: $TOP"; fi

hasnt '/tests/'
hasnt '/vendor/'
hasnt '/node_modules/'
hasnt '/docs/'
hasnt 'composer\.(json|lock)'
hasnt 'phpunit'
hasnt 'wp-env'
hasnt '(^|/)\.[^/]'
hasnt '\.(sh|log|zip)$'

# License is the full GPL-2.0 text, not the pointer.
if unzip -p "$ZIP" invohub-for-woocommerce/LICENSE | grep -q "GNU GENERAL PUBLIC LICENSE"; then ok "LICENSE is GPL text"; else bad "LICENSE is not GPL text"; fi
if unzip -p "$ZIP" invohub-for-woocommerce/LICENSE | grep -q "TODO"; then bad "LICENSE still has a TODO"; else ok "LICENSE has no TODO"; fi
# .mo is a real gettext binary (magic number, little or big endian).
MAGIC=$(unzip -p "$ZIP" invohub-for-woocommerce/languages/invohub-for-woocommerce-hu_HU.mo | head -c 4 | od -An -tx1 | tr -d ' \n')
if [ "$MAGIC" = "de120495" ] || [ "$MAGIC" = "950412de" ]; then ok ".mo has gettext magic"; else bad ".mo magic: $MAGIC"; fi

exit $fail
