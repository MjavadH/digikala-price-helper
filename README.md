# قیمت‌یار دیجی‌کالا

اکستنشن Chrome / Edge (Manifest V3) برای بازی «قیمت‌شناس» دیجی‌کالا.


<img width="1763" height="805" alt="Screenshot_29-11-2026_175827_www digikala com" src="https://github.com/user-attachments/assets/426cb2d7-b789-44ea-8859-9fbeb19c4786" />



## نصب
1. در مرورگر برو به `chrome://extensions` (یا `edge://extensions`)
2. «Developer mode» را روشن کن
3. «Load unpacked» را بزن و همین پوشه را انتخاب کن
4. صفحه‌ی بازی را باز کن (یا Refresh): https://www.digikala.com/superapp/games/higher-lower/price-expert/

## طرز کار
- درخواست‌های API بازی (`price-expert/runs` و `.../answer`) شنود می‌شود.
- هر بار که B ظاهر شد، عنوانش در `api.digikala.com/discovery/api/v2/search` جست‌وجو می‌شود.
- ۳ نتیجه‌ی اول (بدون آگهی) با قیمت (تومان) در پنل شناور نمایش داده می‌شود.
- اگر عکس یکی از نتایج با عکس محصول بازی یکی باشد، «تطبیق دقیق» علامت می‌خورد و اولین ردیف می‌شود.
- قیمت آن با قیمت A مقایسه و «بالاتر / پایین‌تر» پیشنهاد می‌شود.
- بعد از هر پاسخ، قیمت واقعی با پیشنهاد مقایسه و آمار پنل پایین آن نشان داده می‌شود.

## تنظیم
در بالای `content.js`: `EXCLUDE_ADS` و `MAX_RESULTS`.
