@echo off
rem Builds everything: game edits from Admin -> History, stories from Admin -> Editor, school data, the main site, then PINES (pines.loveridden.com)
rem If the database can't be reached, the game-edit and story steps skip themselves and the build carries on.
rem Automatic site updates (Admin -> Site updates) commit to GitHub, so get them first
git pull --rebase --autostash || (echo. & echo Couldn't get the latest from GitHub. Run git status to see why, fix it, then build again. & exit /b 1)
node scripts\sync-edits.mjs || exit /b 1
node scripts\sync-articles.mjs || exit /b 1
node scripts\pines-data.mjs || exit /b 1
hugo || exit /b 1
hugo -s pines --cleanDestinationDir || exit /b 1
echo.
echo Built loveridden.com and PINES. Now commit, push and deploy.
