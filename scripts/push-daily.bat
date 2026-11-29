@echo off
cd /d D:\code\code\Stock
"C:\Users\Administrator\AppData\Local\nodejs\node-v20.15.1-win-x64\node.exe" --env-file=.env.local scripts\push-daily.mjs >> .data\push.log 2>&1
