# Madar Tech POS & Inventory

[العربية](#العربية) | [English](#english)

---

<div dir="rtl">

## العربية

نظام نقاط بيع ومخزون لمساحة عمل وكافيه، بواجهة عربية من اليمين إلى اليسار. البيانات في MySQL عبر API مكتوب بـ PHP.

### الشاشات

- **لوحة التحكم:** أرقام اليوم أو الأسبوع أو الشهر، حسب عمل كل دور.
- **الكاشير:** بيع المنتجات، والخصم بسبب، ووسيلة الدفع، وطباعة الإيصال. الكمية تُخصم من المخزون.
- **العملاء والاشتراكات:** بيع الاشتراك وتجديده، وبطاقات الإنترنت وطباعتها.
- **المخزون والمشتريات والموردون:** الاستلام، والاستهلاك الداخلي، والتالف، والجرد، والدفع الآجل، والاستيراد من Excel.
- **المصروفات والفواتير:** التسجيل، والإلغاء بسبب. لا شيء يُحذف.
- **التقارير:** ثمانية تقارير لأي فترة، مع Excel والطباعة.
- **الإعدادات:** بيانات المكان، والأسعار، وحسابات الدفع، والمستخدمون، وسجل العمليات.

الأدوار خمسة: مدير النظام، وكاشير الكافيه، وموظف الاشتراكات، ومسؤول المخزون، والمالية. الخادم يتحقق من الصلاحية في كل عملية.

### التشغيل على جهاز جديد

**المطلوب:** Windows، و[XAMPP](https://www.apachefriends.org/) بإصدار PHP 8.2 أو أحدث، و[MySQL Server 8.0 مع Workbench](https://dev.mysql.com/downloads/installer/) (8.0.16 أو أحدث)، واتصال بالإنترنت.

> استعمل MySQL Server 8 وليس MySQL الموجود داخل XAMPP، فهو MariaDB ولا يعمل معه المشروع. لا تشغّل MySQL من لوحة XAMPP، لأنه يستعمل المنفذ 3306 نفسه.

**1. ثبّت البرامج.** ثبّت XAMPP وMySQL Server 8.0، واحفظ كلمة مرور `root` التي تختارها أثناء التثبيت. اترك المنفذ 3306.

**2. ضع المشروع** في المجلد `C:\xampp\htdocs\madarpos`، ثم شغّل **Apache** فقط من لوحة XAMPP.

**3. أنشئ القاعدة.** في Workbench ادخل بالمستخدم `root`، ثم من **File > Open SQL Script** افتح الملفين بالترتيب، وشغّل كل ملف كاملاً:

1. `database/schema.sql`: الجداول والـ triggers والدالة.
2. `database/seed.sql`: الأدوار والمنتجات والأسعار والحسابات الأولى.

> **تحذير:** `schema.sql` يبدأ بحذف القاعدة `madar_pos` إن وُجدت. لا تشغّله على جهاز فيه بيانات. ولنقل بيانات من جهاز آخر، استرجع النسخة الاحتياطية بدل هذه الخطوة ([docs/BACKUP.md](docs/BACKUP.md)). الملفات في `database/updates` للقواعد القديمة فقط.

**4. أنشئ مستخدم الموقع `madar_app`.** له صلاحيات البيانات فقط، فلا يستطيع حذف جدول أو تعديله. ضع كلمة مرور قوية من اختيارك مكان `CHOOSE_A_PASSWORD`:

</div>

```sql
CREATE USER 'madar_app'@'localhost' IDENTIFIED BY 'CHOOSE_A_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE ON madar_pos.* TO 'madar_app'@'localhost';
```

<div dir="rtl">

**5. اكتب كلمة المرور في إعداد الموقع.** انسخ `api/config.example.php` إلى `api/config.local.php`، واكتب كلمة مرور `madar_app` في السطر `'password' => ''`. الملف خارج GitHub، فلا تضفه إليه.

**6. ضع كلمة مرور مؤقتة للمدير `admin`.** إن كنت تعرف الكلمة المؤقتة الموجودة في `seed.sql` فتجاوز هذه الخطوة. وإلا نفّذ في موجّه الأوامر، بكلمة مؤقتة من 8 أحرف أو أكثر:

</div>

```bat
C:\xampp\php\php.exe -r "echo password_hash('TEMPORARY_PASSWORD', PASSWORD_DEFAULT);"
```

<div dir="rtl">

ثم في Workbench، والصق الناتج مكان `PASTE_THE_RESULT`:

</div>

```sql
UPDATE madar_pos.users
SET password_hash = 'PASTE_THE_RESULT', must_change_password = TRUE
WHERE username = 'admin';
```

<div dir="rtl">

**7. ادخل إلى النظام** من `http://localhost/madarpos` باسم المستخدم `admin`. سيطلب النظام كلمة جديدة، ثم الدخول بها.

**8. تأكد من الحماية:** يجب أن يكون `http://localhost/madarpos/database/schema.sql` مرفوضاً.

قبل العمل الفعلي نفّذ [docs/GO_LIVE.md](docs/GO_LIVE.md)، وفيه إيقاف الحسابات التجريبية.

### إذا لم يعمل

| المشكلة | الحل |
|---|---|
| رسالة تعذّر الاتصال بالخادم أو بقاعدة البيانات | تأكد أن Apache والخدمة MySQL80 يعملان، وأن كلمة المرور في `config.local.php` هي كلمة `madar_app`. التفاصيل التقنية في `api/storage/logs`. |
| MySQL لا يبدأ، أو المنفذ 3306 مشغول | أوقف MySQL من لوحة XAMPP. |
| خطأ أثناء استيراد `schema.sql` | تأكد أن الاتصال بـ MySQL Server 8.0.16 أو أحدث، بالمستخدم `root`: `SELECT VERSION();` |
| صفحة بلا أيقونات أو خطوط | تأكد من الإنترنت. |
| الصفحة لا تتغير بعد تعديل CSS أو JS | غيّر رقم الإصدار في الروابط ([BACKEND_PROGRESS.md](BACKEND_PROGRESS.md)). |

### الوثائق

- [docs/DATABASE.md](docs/DATABASE.md): الجداول والقواعد والقرارات.
- [docs/BACKUP.md](docs/BACKUP.md): النسخ الاحتياطي والاسترجاع.
- [docs/GO_LIVE.md](docs/GO_LIVE.md): قائمة ما قبل الاستخدام الفعلي.
- [BACKEND_PROGRESS.md](BACKEND_PROGRESS.md): المراحل وتفاصيل الخادم.

</div>

---

## English

A point-of-sale and inventory system for a workspace and café, with an Arabic right-to-left interface. The data is in MySQL, behind an API written in PHP.

### Screens

- **Dashboard:** figures for the day, week, or month, chosen by the work of each role.
- **Cashier:** product sales, discounts with a reason, payment method, and receipt printing. Sales leave the stock.
- **Customers and subscriptions:** selling and renewing plans, and printing internet cards.
- **Inventory, purchases, and suppliers:** receiving, internal consumption, damage, stock counts, credit purchases, and Excel import.
- **Expenses and invoices:** recorded, and cancelled with a reason. Nothing is deleted.
- **Reports:** eight reports for any period, with Excel export and printing.
- **Settings:** business details, prices, payment accounts, users, and the operations log.

There are five roles: admin, café cashier, subscriptions clerk, stock, and finance. The server checks the permission on every request.

### Install on a new computer

**You need:** Windows, [XAMPP](https://www.apachefriends.org/) with PHP 8.2 or later, [MySQL Server 8.0 with Workbench](https://dev.mysql.com/downloads/installer/) (8.0.16 or later), and an internet connection.

> Use MySQL Server 8, not the MySQL inside XAMPP: that one is MariaDB and does not work with this project. Never start MySQL from the XAMPP panel, because it uses the same port, 3306.

**1. Install the programs.** Install XAMPP and MySQL Server 8.0, and keep the `root` password you choose during setup. Leave the port at 3306.

**2. Copy the project** to `C:\xampp\htdocs\madarpos`, then start **Apache** only from the XAMPP panel.

**3. Create the database.** In Workbench, connect as `root`. With **File > Open SQL Script**, open these two files in order and run each one whole:

1. `database/schema.sql`: the tables, triggers, and function.
2. `database/seed.sql`: the roles, products, prices, and first accounts.

> **Warning:** `schema.sql` starts by dropping the `madar_pos` database if it exists. Never run it on a computer that holds data. To move data from another computer, restore a backup instead of this step ([docs/BACKUP.md](docs/BACKUP.md), in Arabic). The files in `database/updates` are only for older databases.

**4. Create the site's database user, `madar_app`.** It can only work with the data; it cannot drop or alter a table. Put a strong password of your own in place of `CHOOSE_A_PASSWORD`:

```sql
CREATE USER 'madar_app'@'localhost' IDENTIFIED BY 'CHOOSE_A_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE ON madar_pos.* TO 'madar_app'@'localhost';
```

**5. Give the site that password.** Copy `api/config.example.php` to `api/config.local.php`, and write the `madar_app` password in the line `'password' => ''`. Git ignores this file; do not add it.

**6. Set a temporary password for `admin`.** Skip this step if you know the temporary password stored in `seed.sql`. Otherwise run this in Command Prompt, with a temporary password of 8 characters or more:

```bat
C:\xampp\php\php.exe -r "echo password_hash('TEMPORARY_PASSWORD', PASSWORD_DEFAULT);"
```

Then run this in Workbench, with the result in place of `PASTE_THE_RESULT`:

```sql
UPDATE madar_pos.users
SET password_hash = 'PASTE_THE_RESULT', must_change_password = TRUE
WHERE username = 'admin';
```

**7. Sign in** at `http://localhost/madarpos` as `admin`. The system asks for a new password, then for signing in with it.

**8. Check the protection:** `http://localhost/madarpos/database/schema.sql` must be refused.

Before real use, follow [docs/GO_LIVE.md](docs/GO_LIVE.md) (in Arabic), which includes deactivating the demo accounts.

### If it does not work

| Problem | Fix |
|---|---|
| A message that the server or the database cannot be reached | Check that Apache and the MySQL80 service are running, and that the password in `config.local.php` is the one of `madar_app`. Technical details are in `api/storage/logs`. |
| MySQL does not start, or port 3306 is in use | Stop MySQL in the XAMPP panel. |
| An error while importing `schema.sql` | Check that you are connected to MySQL Server 8.0.16 or later, as `root`: `SELECT VERSION();` |
| Pages without icons or fonts | Check the internet connection. |
| A page does not change after editing CSS or JS | Change the version number in the links ([BACKEND_PROGRESS.md](BACKEND_PROGRESS.md)). |

### Project structure

```text
madarpos/
├── index.html, login.html, change-password.html
├── html/        the other screens
├── css/  js/    plain CSS and JavaScript, no build step
├── assets/      images; product photos are uploaded to images/Products/uploads
├── api/         the PHP API; config.local.php and storage/ stay out of git
├── database/    schema.sql, seed.sql, updates/, go-live-cleanup.sql
└── docs/        database, backup, and go-live documents (Arabic)
```

Built with PHP (PDO), MySQL 8, and vanilla JavaScript, with [Lucide](https://lucide.dev/) icons, [Chart.js](https://www.chartjs.org/), [SheetJS](https://sheetjs.com/), and the IBM Plex Sans Arabic and Readex Pro fonts, all loaded from CDNs.
