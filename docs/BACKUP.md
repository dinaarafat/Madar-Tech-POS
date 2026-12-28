# النسخ الاحتياطي والاسترجاع

النسخة الكاملة **شيئان**، ولا يكفي أحدهما:

1. **قاعدة البيانات** `madar_pos`: ملف SQL واحد.
2. **صور المنتجات المرفوعة**: المجلد `assets/images/Products/uploads` داخل مجلد المشروع.

> ملف النسخة فيه أسماء العملاء وأرقام جوالاتهم وبيانات دخول بطاقات الإنترنت. احفظه في مكان لا يصل إليه غيرك، ولا ترفعه إلى GitHub.

## 1. أخذ نسخة من Workbench

1. افتح MySQL Workbench وادخل بالمستخدم `root`.
2. من القائمة: **Server** ثم **Data Export**.
3. في قائمة القواعد فعّل المربع بجانب `madar_pos`، وتأكد أن كل الجداول (27) عليها علامة.
4. في القائمة المنسدلة اختر **Dump Structure and Data**.
5. تحت **Objects to Export** فعّل:
   - **Dump Stored Procedures and Functions**
   - **Dump Triggers**

   هذان المربعان ضروريان. من دون الـ triggers تبدو النسخة سليمة، لكن المخزون لا يُخصم عند البيع، ويصبح حذف الفواتير ممكناً.
6. اختر **Export to Self-Contained File**، واكتب اسماً فيه التاريخ، مثل `madar_pos-2027-01-05.sql`.
7. فعّل **Create Dump in a Single Transaction**.
8. اترك **Include Create Schema** بلا علامة. بهذا تختار أنت عند الاسترجاع إلى أي قاعدة يذهب الملف، فلا يكتب فوق القاعدة الفعلية بالخطأ.
9. اضغط **Start Export**، وانتظر `Export Completed` بلا أخطاء.
10. انسخ المجلد `assets/images/Products/uploads` بجانب الملف، ثم انسخ الاثنين إلى مكان خارج هذا الجهاز.

**ملاحظة عن الإيموجي:** يصدّر Workbench بترميز لا يدعم الرموز التعبيرية، فالرمز مثل 📦 داخل اسم أو ملاحظة يصبح `?` في النسخة. العربية والأرقام سليمة. إن كنت تكتب الرموز في الملاحظات فاستعمل الطريقة التالية.

## 2. أخذ نسخة بأمر واحد

تحفظ كل شيء، والرموز التعبيرية أيضاً. من موجّه الأوامر (cmd)، بعد إنشاء المجلد `D:\madar-backup` وتعديل التاريخ:

```bat
"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqldump.exe" -u root -p --default-character-set=utf8mb4 --single-transaction --routines --triggers --result-file="D:\madar-backup\madar_pos-2027-01-05.sql" madar_pos
```

يطلب الأمر كلمة مرور `root` عند التشغيل. لا تكتبها داخل الأمر ولا في ملف. الملف الناتج يُسترجع بنفس خطوات Workbench أدناه.

## 3. تجربة النسخة (مرة كل شهر)

النسخة التي لم تُجرَّب لا يُعتمد عليها. التجربة تتم في قاعدة منفصلة ولا تمس بياناتك:

1. **Server** ثم **Data Import**.
2. اختر **Import from Self-Contained File**، وحدّد ملف النسخة.
3. بجانب **Default Target Schema** اضغط **New...** واكتب `madar_restore_test`، وتأكد أنها المختارة في القائمة.
4. اضغط **Start Import**، وانتظر `Import Completed` بلا أخطاء.
5. شغّل الفحص:

   ```sql
   SELECT
     (SELECT COUNT(*) FROM information_schema.tables   WHERE table_schema   = 'madar_restore_test') AS tables_27,
     (SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema = 'madar_restore_test') AS triggers_49,
     (SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema = 'madar_restore_test') AS functions_1,
     (SELECT COUNT(*) FROM madar_restore_test.invoices)  AS invoices,
     (SELECT COUNT(*) FROM madar_restore_test.customers) AS customers,
     (SELECT MAX(created_at) FROM madar_restore_test.invoices) AS last_invoice;
   ```

   المطلوب: 27 و49 و1، وعدد الفواتير والعملاء كما في النظام وقت أخذ النسخة.
6. احذف قاعدة التجربة فقط. **اقرأ الاسم قبل التنفيذ:**

   ```sql
   DROP DATABASE madar_restore_test;
   ```

> إذا كان الملف مصدَّراً مع **Include Create Schema** فإن Workbench يتجاهل القاعدة التي تختارها ويكتب فوق `madar_pos` نفسها. للتأكد افتح الملف في محرر نصوص: يجب ألا يوجد في أوله سطر يبدأ بـ `CREATE DATABASE` أو `USE`.

## 4. الاسترجاع الفعلي

الاسترجاع **يستبدل** كل البيانات الحالية ببيانات النسخة. ما سُجِّل بعد أخذ النسخة يضيع.

1. أوقف Apache من لوحة XAMPP حتى لا يسجل أحد شيئاً.
2. خذ نسخة من الوضع الحالي باسم مختلف، حتى لو كان فيه خلل.
3. **Server** ثم **Data Import** ثم **Import from Self-Contained File**، وحدّد الملف.
4. في **Default Target Schema** اختر `madar_pos`. إن لم تكن موجودة اضغط **New...** واكتب `madar_pos`.
5. اضغط **Start Import**، وانتظر `Import Completed` بلا أخطاء.
6. شغّل فحص الخطوة السابقة بعد استبدال `madar_restore_test` بـ `madar_pos`.
7. أرجع محتوى مجلد الصور إلى `assets/images/Products/uploads`، مع إبقاء ملف `.htaccess` الموجود فيه.
8. شغّل Apache وسجّل الدخول. الحسابات وكلمات المرور هي التي كانت وقت أخذ النسخة.

**على جهاز جديد:** جهّز الجهاز حسب [README](../README.md)، لكن استرجع النسخة بدل استيراد `schema.sql` و`seed.sql`. مستخدم القاعدة `madar_app` ليس داخل النسخة، فأنشئه بخطوة README نفسها.

## متى

| متى | ماذا |
|---|---|
| كل يوم عمل، بعد الإغلاق | قاعدة البيانات |
| كل أسبوع | القاعدة والصور إلى مكان خارج الجهاز |
| كل شهر | تجربة النسخة (القسم 3) |
| قبل أي ملف SQL أو تحديث للنظام | القاعدة والصور |

احتفظ بآخر 7 نسخ يومية، وبنسخة من كل شهر.

## ما الذي اختُبر

في 2026-12-28، على نسخة MySQL 8.0.46 مؤقتة وبعد دورة عمل كاملة، بالأوامر التي ينفّذها Workbench نفسه (لم تُختبر نوافذ البرنامج). قورن الأصل بالمسترجع: الجداول 27 وأعمدتها وبياناتها، والـ triggers 49، والدالة `fn_normalize_phone`، والفهارس، و52 مفتاحاً أجنبياً، و38 قيد CHECK، وعدّادات الأرقام.

| الحالة | النتيجة |
|---|---|
| نسخة بالأمر (القسم 2) إلى قاعدة فارغة | مطابقة تماماً |
| نسخة Workbench (القسم 1) إلى قاعدة فارغة | مطابقة، ما عدا الرموز التعبيرية |
| استرجاع فوق قاعدة تالفة (جدول محذوف وtrigger ناقص) | مطابقة تماماً |
| حذف القاعدة كلها ثم استرجاعها | مطابقة، والموقع يعمل: دخول وبيع وخصم مخزون، ورقم الفاتورة يكمل من حيث توقف |
| نسخة بلا Dump Triggers وبلا الدالة | تُستورد بلا أي خطأ ظاهر، وينقصها 49 trigger والدالة |
