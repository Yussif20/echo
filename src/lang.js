// Echo's texts. English is the key; every on-screen text goes through T('...').
// HTML elements use data-t (text) and data-tt (tooltip) with the same keys.
window.EchoLang = (() => {
  const ar = {
    'Drop a video or song anywhere': 'اسحب أي فيديو أو أغنية وسيبها هنا',
    'Open file': 'افتح ملف',
    'Recent': 'اتشغّل مؤخراً',
    'Nothing played yet': 'لسه مفيش حاجة اتشغّلت',
    'Remove': 'شيل من القائمة',
    'Drop to play': 'سيبها عشان تشتغل',
    'Previous': 'السابق',
    'Next': 'التالي',
    'Play / pause': 'تشغيل / إيقاف مؤقت',
    'Mute': 'كتم الصوت',
    'Audio': 'الصوت',
    'Audio track': 'مسار الصوت',
    'Subtitles': 'الترجمة',
    'Speed': 'السرعة',
    'Normal': 'عادي',
    'Settings': 'الإعدادات',
    'Full screen': 'ملء الشاشة',
    'Off': 'مقفولة',
    'Load subtitle file…': 'حمّل ملف ترجمة…',
    'Delay': 'التأخير',
    'Size': 'الحجم',
    'Language': 'اللغة',
    'Repeat': 'التكرار',
    'Repeat off': 'من غير تكرار',
    'Repeat one': 'كرر الملف ده',
    'Repeat all': 'كرر القائمة كلها',
    'Engine info': 'معلومات التشغيل',
    'Check for updates': 'دوّر على تحديث',
    'Update log': 'سجل التحديثات',
    'Open log': 'افتح السجل',
    'Hide': 'إخفاء',
    'Download': 'نزّل',
    'Downloading': 'بينزّل',
    'of': 'من',
    'sec left': 'ثانية فاضلين',
    'min left': 'دقيقة فاضلين',
    'You can keep watching meanwhile.': 'تقدر تكمّل تفرج عادي.',
    'Connecting…': 'بيتصل…',
    'Ready to install': 'جاهز للتسطيب',
    'Echo will close for a few seconds and reopen where you were.': 'إيكو هيقفل ثواني ويفتح تاني من مكانك.',
    'Restart and install': 'اقفل وسطّب',
    'Installing': 'بيسطّب',
    'Update failed': 'التحديث فشل',
    'Try again': 'جرّب تاني',
    'Nothing downloaded yet': 'لسه مفيش حاجة متنزّلة',
    'Checking for updates…': 'بيدوّر على تحديث…',
    'New version': 'في نسخة جديدة',
    'You have the latest version': 'انت على آخر نسخة',
    'You already have the latest version': 'انت على آخر نسخة خلاص',
    'Could not reach the update server. Check your internet connection': 'مقدرتش أوصل لسيرفر التحديثات، اتأكد من النت',
    'This update is not signed with Echo\'s key, so it will not be installed': 'التحديث ده مش متوقّع بمفتاح إيكو، فمش هيتسطّب',
    'No version has been published yet': 'مفيش نسخة منشورة لسه',
    'Volume': 'الصوت',
    'Muted': 'الصوت مكتوم',
    'Resumed at': 'كمّلنا من',
    'Start over': 'من الأول',
    'Subtitle delay': 'تأخير الترجمة',
    'Unknown artist': 'فنان غير معروف',
    'Track': 'مقطع',
    'of': 'من',
    'external': 'خارجي',
    'Subtitle added': 'الترجمة اتضافت',
    'Could not play this file': 'مقدرناش نشغّل الملف ده',
  };
  // Saved choice, else Arabic when Windows is in Arabic.
  let lang = localStorage.getItem('echo.lang') || ((navigator.language || '').startsWith('ar') ? 'ar' : 'en');
  const t = (s) => (lang === 'ar' && ar[s]) || s;
  return {
    t,
    get lang() { return lang; },
    set(l) { lang = l; localStorage.setItem('echo.lang', l); },
    apply(root = document) {
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
      root.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
      root.querySelectorAll('[data-tt]').forEach((el) => { el.title = t(el.dataset.tt); });
    },
  };
})();
