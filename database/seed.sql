-- =====================================================================
-- Madar Tech POS: starting data. Import after schema.sql, once.
--
-- Users: admin has a temporary password and must change it at first
-- sign-in (must_change_password = TRUE). The four demo users (one per
-- role) are for testing only: deactivate or delete them before going live.
-- Passwords are hashed with PHP password_hash() (bcrypt, $2y$).
-- =====================================================================

USE madar_pos;
SET NAMES utf8mb4;

-- ---------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------

INSERT INTO roles (code, label, description) VALUES
  ('admin', 'مدير النظام', 'كل الشاشات والإعدادات والمستخدمين وإلغاء الفواتير'),
  ('cafe_cashier', 'كاشير الكافيه', 'الكاشير وفواتير الكافيه، والمخزون عرض فقط'),
  ('subscriptions_clerk', 'موظف الاشتراكات', 'الاشتراكات والعملاء وفواتير الاشتراكات وطباعة البطاقات'),
  ('stock', 'مسؤول المخزون', 'المخزون والمشتريات والموردون'),
  ('finance', 'المالية', 'المصروفات وكل الفواتير والمدفوعات والتقارير');

-- ---------------------------------------------------------------------
-- Permissions (checked in PHP)
-- ---------------------------------------------------------------------

INSERT INTO permissions (code, description) VALUES
  -- System
  ('users.manage', 'إدارة المستخدمين'),
  ('roles.manage', 'إدارة الأدوار والصلاحيات'),
  ('settings.manage', 'إعدادات المنشأة والإيصال وأسعار الخطط'),
  ('payment_methods.manage', 'إدارة وسائل الدفع وحساباتها'),
  ('audit.read', 'عرض سجل العمليات'),
  ('backup.manage', 'النسخ الاحتياطي والاستعادة'),
  -- Customers
  ('customers.read', 'عرض العملاء والبحث بالجوال'),
  ('customers.create', 'إضافة عميل جديد'),
  ('customers.manage', 'تعديل بيانات العملاء'),
  -- Catalog
  ('catalog.read', 'عرض المنتجات وخطط الاشتراك وأسعارها'),
  ('products.manage', 'إضافة المنتجات والتصنيفات وتعديلها'),
  -- Cashier and invoices
  ('pos.sell', 'البيع من شاشة الكاشير (فاتورة كافيه)'),
  ('invoices.cafe.read', 'عرض فواتير الكافيه'),
  ('invoices.subscription.read', 'عرض فواتير الاشتراكات'),
  ('invoices.reprint', 'إعادة طباعة الإيصالات'),
  ('invoices.cancel', 'إلغاء فاتورة خاطئة'),
  ('discounts.apply', 'إعطاء خصم على الفاتورة'),
  ('payments.confirm', 'تسجيل الدفع وتأكيد استلامه'),
  ('payments.read', 'عرض سجل المدفوعات'),
  -- Subscriptions
  ('subscriptions.read', 'عرض الاشتراكات'),
  ('subscriptions.manage', 'بيع الاشتراكات وتجديدها'),
  ('cards.print', 'طباعة بطاقات الاشتراك'),
  -- Inventory and purchases
  ('inventory.read', 'عرض المخزون وحركاته والتنبيهات'),
  ('inventory.operations.manage', 'تسجيل الاستهلاك الداخلي والتالف'),
  ('inventory.count.manage', 'الجرد وتسوية الكميات'),
  ('suppliers.manage', 'إدارة الموردين'),
  ('purchases.manage', 'تسجيل المشتريات واستلامها'),
  ('purchases.read', 'عرض المشتريات وتكاليفها'),
  ('purchases.pay', 'تسجيل دفع فاتورة الشراء الآجلة'),
  ('purchases.cancel', 'إلغاء فاتورة شراء خاطئة'),
  -- Expenses
  ('expenses.read', 'عرض المصروفات'),
  ('expenses.manage', 'تسجيل المصروفات'),
  -- Reports
  ('reports.sales', 'تقارير المبيعات'),
  ('reports.revenue', 'تقارير الإيرادات'),
  ('reports.subscriptions', 'تقارير الاشتراكات'),
  ('reports.payments', 'تقارير المدفوعات'),
  ('reports.purchases', 'تقارير المشتريات'),
  ('reports.expenses', 'تقارير المصروفات'),
  ('reports.inventory', 'تقارير المخزون'),
  ('reports.employee_operations', 'تقارير عمليات الموظفين'),
  ('reports.export', 'تصدير التقارير');

-- Admin: everything.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles AS r
CROSS JOIN permissions AS p
WHERE r.code = 'admin';

-- Cafe cashier: the cashier and its invoices; stock read-only.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles AS r
JOIN permissions AS p ON p.code IN (
  'pos.sell',
  'invoices.cafe.read',
  'invoices.reprint',
  'discounts.apply',
  'payments.confirm',
  'customers.read',
  'customers.create',
  'catalog.read',
  'inventory.read'
)
WHERE r.code = 'cafe_cashier';

-- Subscriptions clerk: subscriptions, customers, their invoices, cards.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles AS r
JOIN permissions AS p ON p.code IN (
  'subscriptions.read',
  'subscriptions.manage',
  'cards.print',
  'customers.read',
  'customers.create',
  'customers.manage',
  'invoices.subscription.read',
  'invoices.reprint',
  'discounts.apply',
  'payments.confirm',
  'catalog.read'
)
WHERE r.code = 'subscriptions_clerk';

-- Stock: inventory, purchases, suppliers.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles AS r
JOIN permissions AS p ON p.code IN (
  'catalog.read',
  'products.manage',
  'inventory.read',
  'inventory.operations.manage',
  'inventory.count.manage',
  'suppliers.manage',
  'purchases.manage',
  'purchases.read',
  'reports.inventory',
  'reports.purchases',
  'reports.export'
)
WHERE r.code = 'stock';

-- Finance: expenses, all invoices and payments, all reports, paying what is
-- owed to suppliers; stock and purchases read-only.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles AS r
JOIN permissions AS p ON p.code IN (
  'expenses.read',
  'expenses.manage',
  'invoices.cafe.read',
  'invoices.subscription.read',
  'invoices.reprint',
  'payments.read',
  'payments.confirm',
  'customers.read',
  'purchases.read',
  'purchases.pay',
  'inventory.read',
  'reports.sales',
  'reports.revenue',
  'reports.subscriptions',
  'reports.payments',
  'reports.purchases',
  'reports.expenses',
  'reports.inventory',
  'reports.employee_operations',
  'reports.export'
)
WHERE r.code = 'finance';

-- ---------------------------------------------------------------------
-- Users
--   admin        temporary password, must change at first sign-in
--   demo users   one per role, same demo password, testing only
-- ---------------------------------------------------------------------

INSERT INTO users (role_id, username, full_name, password_hash, must_change_password)
SELECT id, 'admin', 'مدير النظام',
       '$2y$12$YZrop8oTaKPvl46u2avBCeCRuAERApapQAUxkBCCHO8Xvt9yDuC5S', TRUE
FROM roles WHERE code = 'admin';

INSERT INTO users (role_id, username, full_name, password_hash, must_change_password)
SELECT r.id, u.username, u.full_name,
       '$2y$12$oQLcicRisO2l6ecaED5yA.nAaSazXDaLzpYZPyYJpKIlzcV9Xgelq', FALSE
FROM roles AS r
JOIN (
  SELECT 'cafe_cashier' AS role_code, 'cashier' AS username, 'كاشير الكافيه (تجريبي)' AS full_name
  UNION ALL SELECT 'subscriptions_clerk', 'subscriptions', 'موظف الاشتراكات (تجريبي)'
  UNION ALL SELECT 'stock', 'stock', 'مسؤول المخزون (تجريبي)'
  UNION ALL SELECT 'finance', 'finance', 'المالية (تجريبي)'
) AS u ON u.role_code = r.code;

-- ---------------------------------------------------------------------
-- Settings (defaults from the settings screen)
-- ---------------------------------------------------------------------

INSERT INTO settings (setting_key, setting_value) VALUES
  ('business.name', 'مدار تك'),
  ('business.tagline', 'مساحة عمل وكافيه'),
  ('business.phone', '0599000000'),
  ('business.address', 'غزة، شارع الثلاثيني'),
  ('receipt.note', 'شكراً لزيارتكم');

-- ---------------------------------------------------------------------
-- Payment methods. The account numbers are the sample values of the
-- settings screen: replace them with the real accounts.
-- ---------------------------------------------------------------------

INSERT INTO payment_methods (
  code, display_name, account_identifier, account_holder, logo_path, sort_order, is_active
) VALUES
  ('CASH', 'نقداً', NULL, NULL, NULL, 1, TRUE),
  ('PALPAY', 'بال باي', '0599000000', 'مدار تك',
    'assets/images/Payment/PALPAY.jpg', 2, TRUE),
  ('JAWWAL_PAY', 'جوال باي', '0599000000', 'مدار تك',
    'assets/images/Payment/jawwalPay.png', 3, TRUE),
  ('BANK_OF_PALESTINE', 'بنك فلسطين', 'PS92 PALS 0000 0000 0000 0000 000', 'شركة مدار تك',
    'assets/images/Payment/bank-palestine.jpg', 4, TRUE);

-- ---------------------------------------------------------------------
-- Subscription plans (no student plans)
-- ---------------------------------------------------------------------

INSERT INTO subscription_plans (code, name, duration_days, price, sort_order) VALUES
  ('sub-day', 'اشتراك يومي', 1, 17.00, 1),
  ('sub-week', 'اشتراك أسبوعي', 7, 120.00, 2),
  ('sub-month', 'اشتراك شهري', 30, 400.00, 3);

-- ---------------------------------------------------------------------
-- Product categories and products: the first list; afterwards they are
-- managed from the inventory screen. Stock starts at 0: record a purchase
-- or a stock count before selling ready-made items.
-- ---------------------------------------------------------------------

INSERT INTO product_categories (code, name, sort_order) VALUES
  ('drinks', 'المشروبات الساخنة', 1),
  ('chips', 'الشيبس', 2),
  ('sweets', 'الشوكولاتة والحلويات', 3),
  ('snacks', 'الإندومي', 4),
  ('drink_supplies', 'مواد المشروبات', 5);

-- Drinks: sold on the cashier, no stock deducted on sale.
INSERT INTO products (
  category_id, sku, name, search_alias, selling_price, image_path,
  is_sellable, deduct_on_sale
)
SELECT c.id, p.sku, p.name, p.alias, p.price, p.image, TRUE, FALSE
FROM product_categories AS c
JOIN (
  SELECT 'tea' AS sku, 'شاي' AS name, NULL AS alias, 5.00 AS price,
         'assets/images/Products/tea.jpeg' AS image
  UNION ALL SELECT 'coffee', 'قهوة', NULL, 10.00, 'assets/images/Products/Coffee.jpeg'
  UNION ALL SELECT 'nescafe', 'نسكافيه', NULL, 10.00, 'assets/images/Products/Nescafe.jpeg'
) AS p
WHERE c.code = 'drinks';

-- Ready-made items: one piece leaves the stock with every sale.
INSERT INTO products (
  category_id, sku, name, search_alias, selling_price, image_path,
  is_sellable, deduct_on_sale
)
SELECT c.id, p.sku, p.name, p.alias, p.price, p.image, TRUE, TRUE
FROM product_categories AS c
JOIN (
  SELECT 'chips' AS category, 'chips-ketchup' AS sku, 'دوريتوس جبنة' AS name,
         'doritos' AS alias, 10.00 AS price,
         'assets/images/Products/doritos 1.jpeg' AS image
  UNION ALL SELECT 'chips', 'chips-cheese', 'شيبسي', NULL, 10.00,
         'assets/images/Products/doritos 2.jpeg'
  UNION ALL SELECT 'chips', 'chips-salt', 'شيبسي ملح', NULL, 10.00,
         'assets/images/Products/doritos 3.jpeg'
  UNION ALL SELECT 'chips', 'pringles-onion', 'برنجلز بكريمة البصل', NULL, 12.00,
         'assets/images/Products/Pringles 2.jpeg'
  UNION ALL SELECT 'chips', 'pringles-paprika', 'برنجلز بابركا', NULL, 13.00,
         'assets/images/Products/Pringles 1.jpeg'

  UNION ALL SELECT 'sweets', 'milka-plain', 'Milka سادة', 'ميلكا', 7.00,
         'assets/images/Products/milka 1.jpeg'
  UNION ALL SELECT 'sweets', 'milka-hazelnut', 'Milka بالبندق', 'ميلكا', 7.00,
         'assets/images/Products/milka 2.jpeg'
  UNION ALL SELECT 'sweets', 'milka-oreo', 'Milka بالأوريو', 'ميلكا اوريو', 7.00,
         'assets/images/Products/milka 3.jpeg'
  UNION ALL SELECT 'sweets', 'milka-strawberry', 'Milka بالفراولة', 'ميلكا', 7.00,
         'assets/images/Products/milka 4.jpeg'
  UNION ALL SELECT 'sweets', 'm-and-m-chocolate', 'M&M بالشوكولاتة', 'ام اند ام', 4.00,
         'assets/images/Products/m&m 1.jpeg'
  UNION ALL SELECT 'sweets', 'm-and-m-pistachio', 'M&M بالفستق', 'ام اند ام', 3.00,
         'assets/images/Products/m&m 2.jpeg'
  UNION ALL SELECT 'sweets', 'lavia', 'Lavia', 'لافيا', 2.00,
         'assets/images/Products/laviva.jpeg'
  UNION ALL SELECT 'sweets', 'cadbury-bubbly', 'Cadbury Bubbly', 'كادبوري', 7.00,
         'assets/images/Products/Cadbury Bubbly.jpeg'
  UNION ALL SELECT 'sweets', 'cadbury-milk', 'Cadbury Milk', 'كادبوري', 7.00,
         'assets/images/Products/Cadbury Milk.jpeg'
  UNION ALL SELECT 'sweets', 'kinder', 'Kinder', 'كندر كيندر', 4.00,
         'assets/images/Products/Kinder.jpeg'

  UNION ALL SELECT 'snacks', 'noodles-chicken', 'إندومي كاري دجاج', NULL, 2.00,
         'assets/images/Products/Noodles 1.jpeg'
  UNION ALL SELECT 'snacks', 'noodles-vegetables', 'إندومي خضار', NULL, 2.00,
         'assets/images/Products/Noodles 2.jpeg'
  UNION ALL SELECT 'snacks', 'noodles-mi-goreng', 'إندومي أبيض', NULL, 2.00,
         'assets/images/Products/Noodles 3.jpeg'
  UNION ALL SELECT 'snacks', 'noodles-hot', 'إندومي حار كوري', NULL, 2.00,
         'assets/images/Products/Noodles 4.jpeg'
) AS p ON p.category = c.code;

-- Drink supplies: not for sale, leave the stock as internal consumption.
INSERT INTO products (
  category_id, sku, name, unit_name, selling_price, is_sellable, deduct_on_sale
)
SELECT c.id, p.sku, p.name, p.unit, NULL, FALSE, FALSE
FROM product_categories AS c
JOIN (
  SELECT 'supply-coffee' AS sku, 'بن' AS name, 'كغ' AS unit
  UNION ALL SELECT 'supply-tea', 'شاي', 'علبة'
  UNION ALL SELECT 'supply-nescafe', 'نسكافيه', 'علبة'
  UNION ALL SELECT 'supply-sugar', 'سكر', 'كغ'
  UNION ALL SELECT 'supply-cups', 'أكواب كرتونية', 'حبة'
) AS p
WHERE c.code = 'drink_supplies';

-- ---------------------------------------------------------------------
-- Expense categories (from the expenses screen)
-- ---------------------------------------------------------------------

INSERT INTO expense_categories (code, name, icon) VALUES
  ('rent', 'إيجار', 'house'),
  ('utilities', 'كهرباء ومياه', 'zap'),
  ('internet', 'إنترنت واتصالات', 'wifi'),
  ('salaries', 'رواتب', 'users'),
  ('maintenance', 'صيانة', 'wrench'),
  ('supplies', 'نظافة وضيافة', 'sparkles'),
  ('other', 'أخرى', 'receipt');
