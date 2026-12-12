#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
root=$(pwd -P)
extensions=${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/extensions
apps=${XDG_DATA_HOME:-$HOME/.local/share}/applications
desktop=$apps/pi-tern.desktop
for cmd in /usr/bin/node tern update-desktop-database xdg-mime xdg-open; do
  command -v "$cmd" >/dev/null || { echo "Missing: $cmd" >&2; exit 1; }
done
plugins=$(tern plugin dir)
plugin=$plugins/pi-tern.path
handler=$(xdg-mime query default x-scheme-handler/pi-tern)
[[ -z $handler || $handler == pi-tern.desktop ]] || { echo "Another handler exists: $handler" >&2; exit 1; }
# xdg-open's generic desktop backend splits Exec on whitespace, without
# removing quotes. Use the stable extension symlink even for a checkout with spaces.
[[ $extensions =~ ^/[a-zA-Z0-9_./-]+$ && $root != *$'\n'* ]] || { echo 'Unsupported desktop entry path' >&2; exit 1; }
if [[ -e $extensions/pi-tern || -L $extensions/pi-tern ]]; then
  [[ $extensions/pi-tern -ef $root ]] || { echo 'Another Pi extension exists' >&2; exit 1; }
fi
if [[ -e $desktop || -L $desktop ]]; then
  [[ -f $desktop && ! -L $desktop ]] && grep -Fxq "X-Pi-Tern-Root=$root" "$desktop" || { echo 'Another desktop handler exists' >&2; exit 1; }
fi
if [[ -e $plugins/pi-tern || -L $plugin ]] || { [[ -e $plugin ]] && ! grep -Fxq "$root/tern" "$plugin"; }; then
  echo 'Another Tern plugin exists' >&2; exit 1
fi
mkdir -p "$extensions" "$apps"
[[ -e $extensions/pi-tern ]] || ln -s "$root" "$extensions/pi-tern"
printf '%s\n' '[Desktop Entry]' 'Name=Pi × Tern' 'Type=Application' 'NoDisplay=true' 'Terminal=false' \
  "Exec=/usr/bin/node $extensions/pi-tern/tern/client.mjs preview %u" 'MimeType=x-scheme-handler/pi-tern;' \
  "X-Pi-Tern-Root=$root" > "$desktop"
update-desktop-database "$apps"
if [[ $(xdg-mime query default x-scheme-handler/pi-tern) != pi-tern.desktop ]]; then
  echo 'Desktop handler not selected; check x-scheme-handler/pi-tern' >&2; exit 1
fi
if [[ -e $plugin ]]; then tern plugin reload pi-tern; else tern plugin link "$root/tern"; fi
printf 'Pi × Tern: %s\nRun /reload in Pi.\n' "$root"
