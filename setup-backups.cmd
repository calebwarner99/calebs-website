@echo off
rem Creates the keys for encrypted backups, once. See "Backups" in README.md.
node "%~dp0scripts\backups\setup-backups.mjs" %*
