@echo off
rem Builds everything: game edits from Admin -> History, stories from Admin -> Editor, school data, the main site, then PINES (pines.loveridden.com)
rem If the database can't be reached, the game-edit and story steps skip themselves and the build carries on.
node scripts\sync-edits.mjs || exit /b 1
node scripts\sync-articles.mjs || exit /b 1
node scripts\pines-data.mjs || exit /b 1
hugo || exit /b 1
hugo -s pines --cleanDestinationDir || exit /b 1
echo.
echo Built loveridden.com and PINES. Now commit, push and deploy.
