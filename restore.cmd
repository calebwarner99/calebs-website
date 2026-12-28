@echo off
rem Replaces the whole personal database with the backup file it is given. See "Backups" in README.md.
node "%~dp0scripts\backups\restore.mjs" %*
