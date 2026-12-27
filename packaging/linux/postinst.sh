#!/bin/sh
# Installs the AppArmor profile only where the system has the rule it answers (Ubuntu 23.10+). Never fails the installation. Created by AarushLohit.
if [ -e /proc/sys/kernel/apparmor_restrict_unprivileged_userns ] && [ -e /etc/apparmor.d/abi/4.0 ]; then
  cp /usr/share/lohit-studio/apparmor-lohit-studio /etc/apparmor.d/lohit-studio && chmod 644 /etc/apparmor.d/lohit-studio
  if command -v apparmor_parser >/dev/null 2>&1; then apparmor_parser -r /etc/apparmor.d/lohit-studio || true; fi
fi
exit 0
