set -e
T=/tmp/an9/third; S=/tmp/an9/src; O=/tmp/an9/out; mkdir -p $O/win/bin $O/win/models $O/win/app $O/obj
MZ="$T/miniz/miniz.c $T/miniz/miniz_zip.c $T/miniz/miniz_tinfl.c $T/miniz/miniz_tdef.c"
echo '#define MINIZ_EXPORT' > $T/miniz/miniz_export.h
for t in lin win; do
 if [ $t = win ]; then P=x86_64-w64-mingw32-; else P=; fi
 for f in $MZ; do o=$O/obj/$t-$(basename $f .c).o; [ -f $o ] || ${P}gcc -O2 -c $f -o $o -I$T/miniz; done
 I="-I$S -I$T/miniz -I$T/cpp-httplib -I$T/minimp3 -I$T/pocketsphinx/include -I$T/b_$t/include -I$T/b_$t"
 if [ $t = win ]; then
  echo '1 ICON "icon.ico"' > $S/app.rc; R=; [ -f $S/icon.ico ] && { (cd $S; x86_64-w64-mingw32-windres app.rc -O coff -o $O/obj/app.res); R=$O/obj/app.res; }
  ${P}g++ -std=c++20 -O2 -s -mwindows -static -DCPPHTTPLIB_NO_MMAP $I $S/server.cpp $O/obj/win-*.o $R $T/b_win/libpocketsphinx.a -o "$O/win/Face9 Animator.exe" -lws2_32 -lcrypt32 -lshell32 -ladvapi32
 else
  g++ -std=c++20 -O2 $I $S/server.cpp $O/obj/lin-*.o $T/b_lin/libpocketsphinx.a -o $O/win/f9lin -ldl -lpthread
 fi
done
ls -la $O/win
