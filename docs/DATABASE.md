# قاعدة بيانات مدار تك

قاعدة البيانات `madar_pos` على MySQL Server 8 (الإصدار 8.0.16 أو أحدث). الترميز `utf8mb4` والترتيب `utf8mb4_0900_ai_ci`.

- البنية: [database/schema.sql](../database/schema.sql). يبدأ الملف بحذف القاعدة وإعادة إنشائها، فلا يُشغَّل أبداً على بيانات حقيقية.
- البيانات الأولية: [database/seed.sql](../database/seed.sql). تُستورد مرة واحدة بعد schema.sql.

## مخطط العلاقات (ERD)

```mermaid
erDiagram
    roles ||--o{ role_permissions : has
    permissions ||--o{ role_permissions : granted_in
    roles ||--o{ users : assigned_to

    customers ||--o{ invoices : billed_to
    users ||--o{ invoices : creates
    invoices ||--|{ invoice_lines : contains
    products ||--o{ invoice_lines : sold_as
    subscription_plans ||--o{ invoice_lines : sold_as
    invoices ||--o{ payments : paid_by
    payment_methods ||--o{ payments : via

    customers ||--o{ subscriptions : holds
    subscription_plans ||--o{ subscriptions : of_plan
    invoice_lines ||--o| subscriptions : creates
    subscriptions ||--o| subscriptions : renewal_of
    subscriptions ||--|{ subscription_cards : prints

    product_categories ||--o{ products : groups
    products ||--|| product_stock : stock_of
    products ||--o{ inventory_movements : moves

    suppliers ||--o{ purchases : supplies
    purchases ||--|{ purchase_lines : contains
    products ||--o{ purchase_lines : bought_as
    purchase_lines ||--o| inventory_movements : stock_in

    invoice_lines ||--o{ inventory_movements : "sale / sale_cancellation"

    inventory_operations ||--|{ inventory_operation_lines : contains
    products ||--o{ inventory_operation_lines : consumed
    inventory_operation_lines ||--o| inventory_movements : stock_out

    stock_counts ||--|{ stock_count_lines : contains
    products ||--o{ stock_count_lines : counted
    stock_count_lines ||--o| inventory_movements : adjusts

    expense_categories ||--o{ expenses : groups
    payment_methods ||--o{ expenses : paid_by
    users ||--o{ expenses : records

    users ||--o{ audit_logs : performs
    users ||--o{ settings : updates

    customers {
        bigint id PK
        varchar full_name
        varchar phone UK "05XXXXXXXX"
        int member_no UK
        date joined_on
    }
    invoices {
        bigint id PK
        varchar invoice_no UK
        char request_key UK
        enum invoice_type "cafe | subscription"
        bigint customer_id FK
        enum status "draft | awaiting_payment | paid | cancelled"
        decimal subtotal_amount
        decimal discount_amount
        varchar discount_reason
        bigint discount_by FK
        decimal total_amount "computed"
        bigint cancelled_by FK
        varchar cancel_reason
    }
    invoice_lines {
        bigint id PK
        bigint invoice_id FK
        enum line_type "product | subscription_plan"
        bigint product_id FK
        bigint plan_id FK
        decimal quantity
        decimal unit_price
        decimal line_total "computed"
    }
    products {
        bigint id PK
        varchar sku UK
        varchar name
        decimal selling_price
        varchar image_path
        decimal reorder_level "default 10"
        bool is_sellable
        bool deduct_on_sale
    }
    subscriptions {
        bigint id PK
        bigint customer_id FK
        bigint plan_id FK
        bigint invoice_line_id FK
        smallint card_count
        date starts_on
        date ends_on
        enum status "valid | voided"
    }
    subscription_cards {
        bigint id PK
        bigint subscription_id FK
        varchar card_number UK
        varchar holder_name
        varchar internet_username
        varchar internet_password "plain text"
        enum status "valid | voided"
    }
    payments {
        bigint id PK
        bigint invoice_id FK
        bigint payment_method_id FK
        decimal amount
        enum status "pending | confirmed | rejected"
    }
    inventory_movements {
        bigint id PK
        bigint product_id FK
        enum movement_type
        decimal quantity_delta
    }
```

## الجداول

### المستخدمون والصلاحيات

| الجدول | الوصف |
|---|---|
| `roles` | الأدوار الخمسة: `admin` و`cafe_cashier` و`subscriptions_clerk` و`stock` و`finance`. فيه `code` للبرمجة و`label` للاسم العربي. |
| `permissions` | الصلاحيات مثل `pos.sell` و`discounts.apply` و`invoices.cancel`. يتحقق منها PHP، لا قاعدة البيانات. |
| `role_permissions` | يربط كل دور بصلاحياته. |
| `users` | لكل مستخدم دور واحد (`role_id`). كلمة المرور في `password_hash` مشفّرة بـ `password_hash()`. `must_change_password` يجبر المستخدم على تغيير كلمة المرور المؤقتة. المستخدم يُعطَّل ولا يُحذف. |
| `settings` | بيانات المنشأة وملاحظة الإيصال بصيغة مفتاح وقيمة. المفتاحان `invoice.last_cafe_no` و`invoice.last_subscription_no` عدّادا أرقام فواتير الكافيه (`C-`) والاشتراكات (`S-`)، ومثلهما `purchase.last_no` لفواتير الشراء (`P-`). يزيدها الخادم مع كل فاتورة، فلا تعدّلها يدوياً. |
| `audit_logs` | سجل من فعل ماذا ومتى، مثل تغيير الإعدادات وإلغاء الفواتير وتسجيل الدخول. |

### العملاء

| الجدول | الوصف |
|---|---|
| `customers` | الاسم والجوال إجباريان، والجوال فريد. يُخزَّن الجوال دائماً بصيغة `05XXXXXXXX`، ويحوّل الـ trigger الصيغ الدولية `+970` و`+972` و`00970` و`00972` إليها. `member_no` هو رقم العضوية الظاهر في ملف العميل وعلى البطاقة، ويُعطى عند أول اشتراك. |

### المنتجات والمخزون

| الجدول | الوصف |
|---|---|
| `product_categories` | التصنيفات، ولكل تصنيف `code` يطابق مفاتيح js/catalog.js. |
| `products` | `sku` فريد ويساوي معرّف المنتج في الكتالوج، وبه يعرف استيراد Excel هل المنتج جديد أم موجود. `image_path` مسار من جذر المشروع. `reorder_level` هو الحد الأدنى للتنبيه، وقيمته الافتراضية 10. `is_sellable` و`deduct_on_sale` يحددان نوع المنتج (انظر القرار 9). |
| `product_stock` | الكمية الحالية لكل منتج. لا تتغير إلا عبر `inventory_movements`، ولا تقبل قيمة أقل من صفر. |
| `inventory_movements` | كل دخول أو خروج من المخزون. أنواعها: `purchase` و`sale` و`sale_cancellation` و`internal_consumption` و`damaged` و`stock_count` و`purchase_cancellation`. كل حركة مرتبطة بسطر واحد من مصدرها، ولا تُعدَّل ولا تُحذف. |
| `inventory_operations` و`inventory_operation_lines` | خروج من المخزون بلا بيع: استهلاك داخلي (بن، سكر، أكواب) أو تالف. تُخصم الكميات عند الترحيل (`posted`). |
| `stock_counts` و`stock_count_lines` | الجرد. يضبط الكمية على ما عُدّ فعلاً، ويُستخدم أيضاً لتصحيح الأخطاء بالزيادة أو النقص. |

### المشتريات والموردون

| الجدول | الوصف |
|---|---|
| `suppliers` | الموردون، ومعهم ما يورّدونه وملاحظات. المورد الذي له مشتريات يُعطَّل (`is_active`) ولا يُحذف. |
| `purchases` و`purchase_lines` | فاتورة الشراء من المورد. عند الاستلام (`received`) تُضاف الكميات للمخزون. `payment_status` إما `paid` أو `due` (آجلة)، وتتحول الآجلة إلى مدفوعة لاحقاً مع التاريخ (`paid_on`) ووسيلة الدفع. الإلغاء (`cancelled`) بسبب إجباري، ويُنقص الكميات من المخزون بحركة `purchase_cancellation`، ويُرفض إن لم تكفِ الكمية. `request_key` يمنع تسجيل الفاتورة مرتين. |

### الفواتير والمدفوعات

| الجدول | الوصف |
|---|---|
| `invoices` | فاتورة كافيه أو فاتورة اشتراك (`invoice_type`). العميل إجباري. تخزّن المجموع قبل الخصم، ومبلغ الخصم وسببه ومن أعطاه، أما الإجمالي فعمود محسوب. فيها أيضاً بيانات الإلغاء. `request_key` مفتاح يصنعه المتصفح لكل عملية بيع، وفرادته تمنع تسجيل الفاتورة مرتين. لا تُحذف الفواتير. |
| `invoice_lines` | سطر منتج أو سطر خطة اشتراك. في سطر الخطة تكون الكمية هي عدد البطاقات. `line_total` محسوب. |
| `payment_methods` | الوسائل الأربع: نقداً، بال باي، جوال باي، بنك فلسطين، ومعها رقم الحساب واسم صاحبه والشعار. كل وسيلة غير الكاش تحتاج رقم حساب قبل تفعيلها. |
| `payments` | دفعة واحدة مؤكدة لكل فاتورة، ومبلغها يساوي الإجمالي بالضبط. حالة `pending` تخدم التحويل الذي ينتظر التأكيد. |

### الاشتراكات

| الجدول | الوصف |
|---|---|
| `subscription_plans` | يومي (يوم واحد، 17 ₪)، أسبوعي (7 أيام، 120 ₪)، شهري (30 يوماً، 400 ₪). السعر يُعدَّل من الإعدادات. |
| `subscriptions` | يُنشأ بعد دفع فاتورة الاشتراك، ويطابق سطر الخطة في العميل والخطة وعدد البطاقات. `ends_on = starts_on + أيام الخطة - 1`. الحالة (نشط، قريب الانتهاء، منتهٍ) تُحسب من التواريخ، و`status` يدل فقط على أن الاشتراك لاغٍ (`voided`). |
| `subscription_cards` | بطاقة لكل واحدة من بطاقات الاشتراك (`card_count`)، ولكل بطاقة `internet_username` و`internet_password` خاصة بها، مع عدد مرات الطباعة. `card_number` بصيغة `MDR-0475-03`: رقم عضوية العميل ثم تسلسل بطاقته. `holder_name` اسم صاحب البطاقة، اختياري، ويُطبع بدلاً من اسم العميل. |

### المصروفات

| الجدول | الوصف |
|---|---|
| `expense_categories` | التصنيفات السبعة من شاشة المصروفات. |
| `expenses` | العنوان، المبلغ، التاريخ، وسيلة الدفع، هل يتكرر شهرياً، وملاحظات. لا تؤثر على المخزون. المصروف الخاطئ يُلغى بسبب (`cancelled_at`) ولا يُحذف. |

## القرارات المعتمدة

1. **الأدوار والصلاحيات:**

   | الدور | ما يستطيع فعله |
   |---|---|
   | مدير النظام | كل شيء. |
   | كاشير الكافيه | الكاشير وفواتيره، والمخزون عرض فقط. |
   | موظف الاشتراكات | الاشتراكات والعملاء وفواتيره وطباعة البطاقات. |
   | مسؤول المخزون | المخزون والمشتريات والموردون، وتقريراهما مع التصدير. |
   | المالية | المصروفات وكل الفواتير والمدفوعات والتقارير، ودفع المشتريات الآجلة. المخزون والمشتريات عرض فقط. |

   التحقق من الصلاحيات في PHP، أما قاعدة البيانات فتحمي سلامة البيانات فقط.
2. **نوع الفاتورة:** فاتورة الكافيه منفصلة عن فاتورة الاشتراك. يمنع trigger خلط الأنواع: الكافيه للمنتجات فقط، والاشتراك للخطط فقط.
3. **العميل إجباري** في كل فاتورة، والجوال فريد للبحث السريع، ويُخزَّن بصيغة `05XXXXXXXX`.
4. **وسائل الدفع:** كاش، بال باي، جوال باي، بنك فلسطين. الدفع كامل دائماً: الدفعة تساوي الإجمالي بالضبط، فلا دفع جزئي ولا دين.
5. **الخصم:** مبلغ بالشيكل يُكتب يدوياً على الفاتورة. يُخزَّن المجموع قبل الخصم، والخصم، وسببه (إجباري إذا وُجد خصم)، ومن أعطاه. يمنع CHECK خصماً سالباً أو أكبر من المجموع. الخصم يُكتب والفاتورة مسودة فقط. صلاحية `discounts.apply` للمدير وموظف الاشتراكات وكاشير الكافيه.
6. **الخطط:** يومي 17، أسبوعي 120، شهري 400. لا خطط طلاب، ولا إلغاء ولا استرجاع للاشتراك.
7. **بطاقة الاشتراك:** `internet_username` و`internet_password` نص عادي وليست hash، لأنها تُطبع للعميل.
8. **المنتجات:** صورة (مسار الملف)، و`sku` فريد، والحد الأدنى للمخزون 10 افتراضياً.
9. **المخزون:** ثلاثة أنواع من المنتجات:

   | النوع | `is_sellable` | `deduct_on_sale` | كيف يُخصم |
   |---|---|---|---|
   | منتج جاهز (شيبس، شوكولاتة، إندومي) | ✓ | ✓ | حبة مع كل بيع، عند دفع الفاتورة |
   | مشروب (شاي، قهوة، نسكافيه) | ✓ | ✗ | لا مخزون له |
   | مادة مشروبات (بن، شاي، نسكافيه، سكر، أكواب كرتونية) | ✗ | ✗ | حركة "استهلاك داخلي" |

   شاشة المخزون تعرض الأنواع الثلاثة. المشروب يظهر بعبارة "بلا مخزون" لتعديل سعره وصورته، ولا يدخل في التنبيهات ولا الحركات.
10. **إلغاء فاتورة خاطئة:** للمدير فقط، مع السبب ومن ألغاها ومتى. عند إلغاء فاتورة مدفوعة تحدث ثلاثة أشياء تلقائياً:
    - ترجع الكميات للمخزون بحركة `sale_cancellation`.
    - يصبح الاشتراك المرتبط بها وكل بطاقاته لاغية (`voided`)، مع السبب ومن ألغاها.
    - يبقى سجل الدفعة كما هو، وتستثني التقارير الفواتير الملغاة.
11. **لا فروع ولا ورديات.**

## خطوات التشغيل كما تفرضها قاعدة البيانات

**بيع في الكافيه:**
1. `INSERT invoices` بنوع `cafe` وحالة `draft`.
2. `INSERT invoice_lines`، فيتحدّث المجموع تلقائياً.
3. إن وُجد خصم: `UPDATE invoices` بالخصم وسببه ومن أعطاه.
4. `UPDATE invoices SET status = 'awaiting_payment'`.
5. `INSERT payments` بحالة `confirmed` ومبلغ يساوي الإجمالي. تصبح الفاتورة مدفوعة، وتُخصم المنتجات الجاهزة من المخزون.

إذا كانت الدفعة تحويلاً ينتظر التأكيد، تُسجَّل في الخطوة 5 بحالة `pending`، ثم تُحدَّث إلى `confirmed` عند وصول المبلغ.

**بيع اشتراك:**
1. ننشئ الفاتورة كما في الكافيه، لكن بنوع `subscription` وسطر خطة كميته عدد البطاقات.
2. بعد الدفع: `INSERT subscriptions`.
3. `INSERT subscription_cards` لكل بطاقة، مع اسم المستخدم وكلمة المرور الخاصين بها.

**إلغاء:** `UPDATE invoices SET status = 'cancelled', cancelled_at, cancelled_by, cancel_reason`. الباقي يحدث تلقائياً.

**أمور يرفضها الـ triggers والقيود:**
- بيع كمية أكبر من المخزون.
- خصم أكبر من المجموع.
- حذف بنود حتى يصبح المجموع أقل من الخصم. يجب تخفيض الخصم أولاً.
- تعديل فاتورة مدفوعة إلا بإلغائها.
- حذف الفواتير أو المدفوعات أو حركات المخزون.
