#!/bin/sh
# Removes the AppArmor profile with the program (not during an upgrade). Created by AarushLohit.
case "$1" in
  remove|purge)
    if [ -e /etc/apparmor.d/lohit-studio ]; then
      if command -v apparmor_parser >/dev/null 2>&1; then apparmor_parser -R /etc/apparmor.d/lohit-studio || true; fi
      rm -f /etc/apparmor.d/lohit-studio
    fi ;;
esac
exit 0
