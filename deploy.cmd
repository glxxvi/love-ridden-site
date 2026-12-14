@echo off
rem Deploys the site, then tells search engines about new and changed pages (scripts/indexnow.mjs).
rem Run build.cmd first.
call npx wrangler deploy || exit /b 1
node scripts\indexnow.mjs
