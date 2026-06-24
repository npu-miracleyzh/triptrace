@echo off
set GIT=D:\software\Git\Program Files\Git\cmd\git.exe

cd /d D:\Projects\photogallery\app

echo ========================================
echo  TripTrace - Push to GitHub
echo ========================================
echo.
echo Step 1: Configure git user...
"%GIT%" config user.name "npu-miracleyzh"
"%GIT%" config user.email "3139783810@qq.com"

echo Step 2: Commit...
"%GIT%" commit -m "Initial commit: TripTrace travel photo map"

echo Step 3: Push to GitHub...
"%GIT%" push -u origin main

echo.
echo ========================================
echo  Done! If push failed, check your token.
echo ========================================
pause
