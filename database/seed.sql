USE madar_pos;
SET NAMES utf8mb4;

INSERT IGNORE INTO roles (name, description) VALUES
  ('administrator', 'إدارة المستخدمين والصلاحيات والإعدادات'),
  ('cashier', 'تنفيذ عمليات الكاشير والفواتير وتأكيد الدفع'),
  ('inventory_manager', 'إدارة المنتجات والمشتريات والجرد وحركات المخزون'),
  ('finance', 'متابعة المدفوعات والمصروفات والتقارير المالية');

INSERT IGNORE INTO permissions (code, description) VALUES
  ('users.manage', 'إدارة المستخدمين'),
  ('roles.manage', 'إدارة الأدوار والصلاحيات'),
  ('payment_methods.manage', 'إدارة وسائل الدفع وبيانات عرضها'),
  ('customers.read', 'عرض العملاء'),
  ('customers.manage', 'إضافة العملاء وتعديل بياناتهم'),
  ('catalog.read', 'عرض المنتجات والخدمات وخطط الاشتراك'),
  ('catalog.manage', 'إدارة المنتجات والخدمات وخطط الاشتراك وأسعارها'),
  ('subscriptions.read', 'عرض الاشتراكات'),
  ('subscriptions.manage', 'إصدار الاشتراكات وتجديدها وإلغاؤها'),
  ('invoices.create', 'إنشاء الفواتير'),
  ('invoices.read', 'عرض الفواتير'),
  ('invoices.reprint', 'إعادة طباعة الإيصالات'),
  ('payments.confirm', 'تأكيد استلام المدفوعات'),
  ('payments.read', 'عرض سجل المدفوعات'),
  ('inventory.products.manage', 'إدارة المنتجات وتصنيفاتها'),
  ('suppliers.manage', 'إدارة الموردين'),
  ('purchases.manage', 'إدارة المشتريات واستلام البضائع'),
  ('purchases.read', 'عرض المشتريات وتكاليفها'),
  ('inventory.operations.manage', 'تسجيل الاستهلاك الداخلي والتالف والمرتجعات'),
  ('inventory.count.manage', 'تنفيذ الجرد وتسوية الكميات'),
  ('inventory.returns.manage', 'تسجيل مرتجعات العملاء والموردين'),
  ('inventory.read', 'عرض المخزون وحركاته والتنبيهات'),
  ('expenses.manage', 'تسجيل المصروفات وتصنيفاتها'),
  ('reports.sales', 'عرض تقارير المبيعات'),
  ('reports.revenue', 'عرض تقارير الإيرادات'),
  ('reports.subscriptions', 'عرض تقارير الاشتراكات'),
  ('reports.payments', 'عرض تقارير المدفوعات'),
  ('reports.purchases', 'عرض تقارير المشتريات'),
  ('reports.expenses', 'عرض تقارير المصروفات'),
  ('reports.inventory', 'عرض تقارير المخزون'),
  ('reports.employee_operations', 'عرض تقارير عمليات الموظفين'),
  ('reports.export', 'تصدير التقارير');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles AS r
CROSS JOIN permissions AS p
WHERE r.name = 'administrator';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles AS r
JOIN permissions AS p
  ON p.code IN (
    'customers.read',
    'customers.manage',
    'catalog.read',
    'subscriptions.read',
    'subscriptions.manage',
    'invoices.create',
    'invoices.read',
    'invoices.reprint',
    'payments.confirm',
    'payments.read',
    'inventory.read'
  )
WHERE r.name = 'cashier';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles AS r
JOIN permissions AS p
  ON p.code IN (
    'catalog.read',
    'inventory.products.manage',
    'suppliers.manage',
    'purchases.manage',
    'purchases.read',
    'inventory.operations.manage',
    'inventory.count.manage',
    'inventory.returns.manage',
    'inventory.read',
    'reports.inventory'
  )
WHERE r.name = 'inventory_manager';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles AS r
JOIN permissions AS p
  ON p.code IN (
    'invoices.read',
    'payments.read',
    'purchases.read',
    'inventory.read',
    'expenses.manage',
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
WHERE r.name = 'finance';

INSERT IGNORE INTO payment_methods (
  code, display_name, account_label, account_identifier, qr_payload, is_active
) VALUES
  ('PALPAY', 'بال باي', NULL, NULL, NULL, FALSE),
  ('JAWWAL_PAY', 'جوال باي', NULL, NULL, NULL, FALSE),
  ('BANK_OF_PALESTINE', 'بنك فلسطين', NULL, NULL, NULL, FALSE);
