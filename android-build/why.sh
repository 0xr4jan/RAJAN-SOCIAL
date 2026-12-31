adb logcat -d -b crash
echo "== exit reasons"; adb shell dumpsys activity exit-info com.rajan.social.test | head -40
echo "== memory"; adb shell cat /proc/meminfo | head -8; adb shell dumpsys meminfo com.rajan.social.test | grep -E "TOTAL|Views|WebViews"
echo "== events"; adb logcat -d -b events | grep -E "am_kill|am_proc_died|killinfo|am_low_memory|am_crash" | tail -40
echo "== log"; adb logcat -d | grep -iE "SocialAds|lowmemorykiller|installPackage|PackageManager|Force stop|Zygote.*(exited|signal)|libc *:|DEBUG *:|oom" | tail -60 | cut -c1-260
